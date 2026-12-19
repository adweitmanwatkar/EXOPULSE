"""Reproducible Kepler dataset pipeline: labels, light curves, features, splits.

Usage (from backend/):
    python -m app.ml.dataset --per-class 50 --quarters 3 --seed 42

Steps:
  1. Query the NASA Exoplanet Archive cumulative KOI table for target-level
     labels. CONFIRMED -> 1 (planet), FALSE POSITIVE -> 0 (false positive,
     mostly eclipsing binaries). CANDIDATE and ambiguous hosts are excluded.
  2. Download real Kepler long-cadence light curves (PDCSAP flux) from the
     MAST archive for a deterministic, balanced sample of KIC targets.
  3. Clean, normalise and detrend, extract scientific features and fold each
     curve at its detected BLS period into a fixed-length sequence.
  4. Save raw, processed, metadata and target-grouped splits under data/.

No synthetic data is used anywhere in this pipeline.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import re
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests

from ..config import DATA_DIR, NASA_TAP_URL, NASA_TIMEOUT_SECONDS
from .features import FEATURE_INFO, FEATURE_NAMES, extract_features, fold_lightcurve
from .preprocessing import clean_series, prepare_curve, robust_sigma

ARCHIVE_TABLE = "cumulative"
MAST_KEPLER_URL = "https://archive.stsci.edu/missions/kepler/lightcurves"
SELECT_COLUMNS = [
    "kepid",
    "kepoi_name",
    "kepler_name",
    "koi_disposition",
    "koi_period",
    "koi_time0bk",
    "koi_depth",
    "koi_duration",
    "koi_model_snr",
    "koi_impact",
    "koi_srad",
    "koi_steff",
    "koi_slogg",
]
LABEL_MAP = {"CONFIRMED": 1, "FALSE POSITIVE": 0}
_selection_note = (
    "Targets were selected from the NASA Exoplanet Archive cumulative KOI table. "
    "Hosts with mixed dispositions (for example both a confirmed planet and a false "
    "positive) or CANDIDATE entries were excluded. Selection kept KOIs with "
    "0.5 <= koi_period <= 15 days, koi_model_snr >= 15 and koi_depth >= 100 ppm, "
    "then sampled deterministically with a fixed seed. CONFIRMED = 1, "
    "FALSE POSITIVE = 0. Labels describe the target star at catalogue level, "
    "not individual transit events."
)


def _tap(query: str, retries: int = 3) -> list[dict[str, Any]]:
    last: Exception | None = None
    for attempt in range(retries):
        try:
            # POST avoids URL filters that reject long GET queries.
            response = requests.post(
                NASA_TAP_URL,
                data={"query": query, "format": "json"},
                timeout=max(NASA_TIMEOUT_SECONDS, 40),
                headers={"User-Agent": "EXOPULSE/1.0 (scientific dataset pipeline)"},
            )
            response.raise_for_status()
            text = response.text.lstrip()
            if not text.startswith("["):
                raise RuntimeError("NASA TAP returned a non-JSON response")
            rows = response.json()
            if not isinstance(rows, list):
                raise RuntimeError("NASA TAP returned an unexpected payload")
            return rows
        except Exception as exc:  # noqa: BLE001 - retried below
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"NASA TAP query failed after {retries} attempts: {last}")


def fetch_koi_table() -> pd.DataFrame:
    """Retrieve labelled KOIs and reduce them to unambiguous per-star targets."""
    fields = ", ".join(SELECT_COLUMNS)
    # Two small, single-disposition queries keep the TAP service happy; a single
    # large query with several null filters is rejected by its gateway.
    rows: list[dict[str, Any]] = []
    for disposition in ("CONFIRMED", "FALSE POSITIVE"):
        rows.extend(
            _tap(
                f"select top 10000 {fields} from {ARCHIVE_TABLE} "
                f"where koi_disposition='{disposition}' order by kepid"
            )
        )
        time.sleep(1.0)
    frame = pd.DataFrame(rows)
    frame = frame[
        frame["koi_disposition"].isin(["CONFIRMED", "FALSE POSITIVE"])
        & frame[["koi_period", "koi_depth", "koi_model_snr"]].notna().all(axis=1)
    ]
    for column in ("kepid", "koi_period", "koi_time0bk", "koi_depth", "koi_duration", "koi_model_snr"):
        if column in frame.columns:
            frame[column] = pd.to_numeric(frame[column], errors="coerce")
    frame = frame.dropna(subset=["kepid", "koi_period", "koi_depth", "koi_model_snr"])
    frame["kepid"] = frame["kepid"].astype(int)

    # One star can host several KOIs. Keep stars whose KOIs all share one label,
    # and keep the strongest catalogue signal for that star.
    dispositions = frame.groupby("kepid")["koi_disposition"].nunique()
    unambiguous = set(dispositions[dispositions == 1].index)
    frame = frame[frame["kepid"].isin(unambiguous)].copy()
    frame = frame.sort_values(["kepid", "koi_model_snr"], ascending=[True, False])
    targets = frame.drop_duplicates("kepid", keep="first").reset_index(drop=True)
    targets["label"] = targets["koi_disposition"].map(LABEL_MAP).astype(int)
    return targets


def select_targets(
    targets: pd.DataFrame, per_class: int, seed: int
) -> pd.DataFrame:
    """Choose a balanced, deterministic sample of detectable transit signals."""
    mask = (
        targets["koi_period"].between(0.5, 15.0)
        & (targets["koi_model_snr"] >= 15.0)
        & (targets["koi_depth"] >= 100.0)
        & targets["koi_time0bk"].notna()
        & targets["koi_duration"].notna()
    )
    pool = targets[mask].copy()
    chosen: list[pd.DataFrame] = []
    for label in (1, 0):
        subset = pool[pool["label"] == label].sort_values("kepid")
        if len(subset) == 0:
            raise RuntimeError(f"No catalogue targets available for label {label}")
        n = min(per_class, len(subset))
        # Deterministic seeded sampling from the sorted target list.
        rng = np.random.default_rng(seed + (0 if label == 1 else 1))
        indices = np.sort(rng.choice(len(subset), size=n, replace=False))
        chosen.append(subset.iloc[indices])
    sample = pd.concat(chosen, ignore_index=True)
    return sample.sample(frac=1.0, random_state=seed).reset_index(drop=True)


def _kic_dir(kepid: int) -> str:
    # MAST layout: lightcurves/<first 4 digits of the 9-digit KIC>/<9-digit KIC>/
    kic = f"{int(kepid):09d}"
    return f"{kic[:4]}/{kic}"


def list_kepler_files(kepid: int) -> list[str]:
    url = f"{MAST_KEPLER_URL}/{_kic_dir(kepid)}/"
    response = requests.get(url, timeout=30)
    if response.status_code != 200:
        return []
    files = sorted(set(re.findall(r'href="(kplr[^"]+_llc\.fits)"', response.text)))
    return files


def download_kepler_lightcurve(
    target_row: dict[str, Any],
    quarters: int,
    raw_dir: Path,
    session: requests.Session | None = None,
) -> dict[str, Any]:
    """Download and concatenate real Kepler PDCSAP light curves for one KIC target."""
    from astropy.io import fits

    kepid = int(target_row["kepid"])
    target_dir = raw_dir / "fits" / f"{kepid:09d}"
    target_dir.mkdir(parents=True, exist_ok=True)
    csv_path = raw_dir / "lightcurves" / f"KIC{kepid:09d}.csv.gz"
    if csv_path.is_file():
        frame = pd.read_csv(csv_path)
        return {"kepid": kepid, "csv": str(csv_path), "n_points": int(len(frame)), "files": "cached"}

    sess = session or requests.Session()
    files = list_kepler_files(kepid)
    if not files:
        raise RuntimeError("no Kepler long-cadence FITS files listed on MAST")
    # Use the first N quarters; they are consecutive and share the same season.
    selected = files[:quarters]
    times: list[np.ndarray] = []
    fluxes: list[np.ndarray] = []
    quality_flags: list[np.ndarray] = []
    used: list[str] = []
    for name in selected:
        local = target_dir / name
        if local.is_file():
            content = local.read_bytes()
        else:
            response = sess.get(f"{MAST_KEPLER_URL}/{_kic_dir(kepid)}/{name}", timeout=90)
            if response.status_code != 200 or len(response.content) < 10_000:
                continue
            content = response.content
            local.write_bytes(content)
        try:
            with fits.open(io.BytesIO(content), memmap=False) as hdul:
                table = hdul[1].data
                time_arr = np.asarray(table["TIME"], dtype=float).reshape(-1)
                flux_arr = None
                for column in ("PDCSAP_FLUX", "SAP_FLUX"):
                    if column in table.columns.names:
                        flux_arr = np.asarray(table[column], dtype=float).reshape(-1)
                        break
                quality = (
                    np.asarray(table["SAP_QUALITY"], dtype=float).reshape(-1)
                    if "SAP_QUALITY" in table.columns.names
                    else np.zeros_like(time_arr)
                )
        except Exception as exc:  # noqa: BLE001 - corrupt file is skipped
            print(f"[dataset] KIC {kepid}: could not read {name}: {exc}", file=sys.stderr)
            continue
        if flux_arr is None:
            continue
        mask = np.isfinite(time_arr) & np.isfinite(flux_arr) & (quality == 0)
        if mask.sum() < 50:
            continue
        times.append(time_arr[mask])
        fluxes.append(flux_arr[mask])
        quality_flags.append(quality[mask])
        used.append(name)

    if not times:
        raise RuntimeError("no usable Kepler light-curve samples were downloaded")
    time_all = np.concatenate(times)
    flux_all = np.concatenate(fluxes)
    order = np.argsort(time_all, kind="mergesort")
    time_all, flux_all = time_all[order], flux_all[order]
    frame = pd.DataFrame({"time": time_all, "flux": flux_all})
    frame = frame.groupby("time", as_index=False)["flux"].median()
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(csv_path, index=False, compression="gzip")
    return {
        "kepid": kepid,
        "csv": str(csv_path),
        "n_points": int(len(frame)),
        "files": ";".join(used),
        "span_days": float(frame["time"].max() - frame["time"].min()),
    }


def _download_one(row: dict[str, Any], quarters: int, raw_dir: Path) -> dict[str, Any]:
    session = requests.Session()
    errors: list[str] = []
    for attempt in range(2):
        try:
            result = download_kepler_lightcurve(row, quarters, raw_dir, session)
            return {
                "kepid": int(row["kepid"]),
                "ok": True,
                "n_points": result["n_points"],
                "csv": result["csv"],
                "files": result["files"],
                "span_days": result.get("span_days"),
            }
        except Exception as exc:  # noqa: BLE001 - reported per target
            errors.append(str(exc))
            time.sleep(1.0)
    return {"kepid": int(row["kepid"]), "ok": False, "error": "; ".join(errors)}


def download_all(
    targets: pd.DataFrame, raw_dir: Path, quarters: int, workers: int
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    records = targets.to_dict(orient="records")
    lock = threading.Lock()
    done = 0

    def task(row: dict[str, Any]) -> None:
        nonlocal done
        result = _download_one(row, quarters, raw_dir)
        with lock:
            results.append(result)
            done += 1
            status = "ok" if result["ok"] else f"FAILED ({result.get('error')})"
            print(
                f"[dataset] download {done}/{len(records)} KIC {result['kepid']}: {status}",
                flush=True,
            )

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        list(pool.map(task, records))
    return results


def _process_target_row(args: tuple[dict[str, Any], str]) -> dict[str, Any]:
    """Worker: preprocess one downloaded light curve, extract features and fold it."""
    row, raw_dir_str = args
    raw_dir = Path(raw_dir_str)
    kepid = int(row["kepid"])
    csv_path = raw_dir / "lightcurves" / f"KIC{kepid:09d}.csv.gz"
    if not csv_path.is_file():
        return {"ok": False, "skip": {"kepid": kepid, "reason": "no downloaded light curve"}}
    try:
        frame = pd.read_csv(csv_path)
        time_values = frame["time"].to_numpy(dtype=float)
        flux_values = frame["flux"].to_numpy(dtype=float)
        prepared = prepare_curve(time_values, flux_values)
        result = extract_features(prepared)
        if not (np.isfinite(result.period_days) and result.period_days > 0.05 and result.bls_snr > 5.0):
            return {
                "ok": False,
                "skip": {
                    "kepid": kepid,
                    "reason": "no significant periodic dip recovered by BLS",
                    "bls_snr": float(result.bls_snr),
                },
            }
        curve = fold_lightcurve(prepared, result.period_days, result.t0, result.duration_days)
        meta = {
            "target_id": f"KIC{kepid:09d}",
            "kepid": kepid,
            "label": int(row["label"]),
            "disposition": row["koi_disposition"],
            "kepoi_name": row.get("kepoi_name"),
            "kepler_name": row.get("kepler_name") or None,
            "koi_period_days": float(row["koi_period"]),
            "koi_depth_ppm": float(row["koi_depth"]),
            "koi_model_snr": float(row["koi_model_snr"]),
            "bls_period_days": float(result.period_days),
            "bls_snr": float(result.bls_snr),
            "n_transit_events": int(result.n_events),
            "n_raw_points": int(len(frame)),
            "n_clean_points": int(prepared.time.size),
            "detrend_window": int(prepared.detrend_window),
            "noise_ppm": float(prepared.noise_sigma * 1e6),
        }
        return {
            "ok": True,
            "curve": curve,
            "features": result.vector,
            "label": int(row["label"]),
            "group": f"KIC{kepid:09d}",
            "meta": meta,
        }
    except Exception as exc:  # noqa: BLE001 - reported in metadata
        return {"ok": False, "skip": {"kepid": kepid, "reason": f"preprocessing error: {exc}"}}


def build_processed_dataset(
    targets: pd.DataFrame, raw_dir: Path, processed_dir: Path, workers: int = 6
) -> dict[str, Any]:
    """Preprocess downloaded curves, extract features and fold at the BLS period."""
    curves: list[np.ndarray] = []
    features: list[np.ndarray] = []
    labels: list[int] = []
    groups: list[str] = []
    meta_rows: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    records = targets.to_dict(orient="records")
    tasks = [(row, str(raw_dir)) for row in records]
    done = 0
    if workers > 1 and len(tasks) > 1:
        with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as pool:
            iterator = pool.map(_process_target_row, tasks)
            for outcome in iterator:
                done += 1
                if outcome["ok"]:
                    curves.append(outcome["curve"])
                    features.append(outcome["features"])
                    labels.append(outcome["label"])
                    groups.append(outcome["group"])
                    meta_rows.append(outcome["meta"])
                else:
                    skipped.append(outcome["skip"])
                if done % 10 == 0 or done == len(tasks):
                    print(f"[dataset] features {done}/{len(tasks)}", flush=True)
    else:
        for task in tasks:
            outcome = _process_target_row(task)
            if outcome["ok"]:
                curves.append(outcome["curve"])
                features.append(outcome["features"])
                labels.append(outcome["label"])
                groups.append(outcome["group"])
                meta_rows.append(outcome["meta"])
            else:
                skipped.append(outcome["skip"])

    if not curves:
        raise RuntimeError("No targets produced usable features. Check download logs.")
    processed_dir.mkdir(parents=True, exist_ok=True)
    X_curve = np.stack(curves).astype(np.float32)
    X_feat = np.stack(features).astype(np.float32)
    y = np.asarray(labels, dtype=np.int32)
    np.savez_compressed(
        processed_dir / "dataset.npz",
        X_curve=X_curve,
        X_feat=X_feat,
        y=y,
        groups=np.asarray(groups),
        feature_names=np.asarray(FEATURE_NAMES),
    )
    pd.DataFrame(meta_rows).to_csv(processed_dir / "targets.csv", index=False)
    return {
        "n_targets": len(groups),
        "n_curve_samples": int(X_curve.shape[0]),
        "curve_shape": list(X_curve.shape[1:]),
        "feature_shape": list(X_feat.shape[1:]),
        "feature_names": FEATURE_NAMES,
        "class_counts": {
            "planet_candidate": int(np.sum(y == 1)),
            "false_positive": int(np.sum(y == 0)),
        },
        "skipped": skipped,
        "targets": meta_rows,
    }


def make_splits(groups: list[str] | np.ndarray, y: np.ndarray, seed: int = 42) -> dict[str, list[str]]:
    """Create target-level train/validation/test splits with no shared stars."""
    from sklearn.model_selection import GroupShuffleSplit

    groups_arr = np.asarray(groups).astype(str)
    y_arr = np.asarray(y)
    first = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=seed)
    train_val_idx, test_idx = next(first.split(np.zeros(len(y_arr)), y_arr, groups_arr))
    second = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=seed + 1)
    fit_rel_idx, val_rel_idx = next(
        second.split(np.zeros(len(train_val_idx)), y_arr[train_val_idx], groups_arr[train_val_idx])
    )
    fit_idx = train_val_idx[fit_rel_idx]
    val_idx = train_val_idx[val_rel_idx]
    splits = {
        "train": sorted(set(groups_arr[fit_idx].tolist())),
        "validation": sorted(set(groups_arr[val_idx].tolist())),
        "test": sorted(set(groups_arr[test_idx].tolist())),
        "seed": seed,
        "group_column": "target_id",
    }
    overlap = (
        set(splits["train"]) & set(splits["test"])
        | set(splits["train"]) & set(splits["validation"])
        | set(splits["validation"]) & set(splits["test"])
    )
    if overlap:
        raise RuntimeError(f"Target leakage detected between splits: {sorted(overlap)}")
    return splits


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the EXOPULSE Kepler training dataset.")
    parser.add_argument("--per-class", type=int, default=50, help="Targets per class.")
    parser.add_argument("--quarters", type=int, default=3, help="Kepler quarters per target.")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent downloads.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--skip-download", action="store_true", help="Reuse downloaded curves.")
    args = parser.parse_args()

    data_dir: Path = args.data_dir
    raw_dir = data_dir / "raw"
    processed_dir = data_dir / "processed"
    metadata_dir = data_dir / "metadata"
    splits_dir = data_dir / "splits"
    for directory in (raw_dir, processed_dir, metadata_dir, splits_dir):
        directory.mkdir(parents=True, exist_ok=True)
    started = time.time()

    print("[dataset] querying NASA Exoplanet Archive cumulative KOI table...", flush=True)
    targets = fetch_koi_table()
    labels_path = raw_dir / "koi_labels.csv"
    targets.to_csv(labels_path, index=False)
    print(f"[dataset] {len(targets)} unambiguous KOI host stars available", flush=True)

    sample = select_targets(targets, args.per_class, args.seed)
    sample.to_csv(raw_dir / "selected_targets.csv", index=False)
    print(
        f"[dataset] selected {len(sample)} targets "
        f"({int((sample['label'] == 1).sum())} confirmed, {int((sample['label'] == 0).sum())} false positive)",
        flush=True,
    )

    if not args.skip_download:
        download_started = time.time()
        results = download_all(sample, raw_dir, args.quarters, args.workers)
        ok_ids = {item["kepid"] for item in results if item["ok"]}
        sample = sample[sample["kepid"].isin(ok_ids)].reset_index(drop=True)
        (metadata_dir / "download_report.json").write_text(
            json.dumps(
                {"results": results, "seconds": round(time.time() - download_started, 1)},
                indent=2,
            ),
            encoding="utf-8",
        )
        print(
            f"[dataset] downloads finished in {round(time.time() - download_started, 1)} s; "
            f"{len(sample)} usable",
            flush=True,
        )

    print("[dataset] extracting features and folding light curves...", flush=True)
    # Rows keep sample order after parallel processing, so class balance is preserved.
    build_started = time.time()
    summary = build_processed_dataset(sample, raw_dir, processed_dir, workers=args.workers)

    # Splits: target-level only.
    groups = [row["target_id"] for row in summary["targets"]]
    y = np.asarray([row["label"] for row in summary["targets"]], dtype=int)
    splits = make_splits(groups, y, seed=args.seed)
    (splits_dir / "splits.json").write_text(json.dumps(splits, indent=2), encoding="utf-8")
    for name in ("train", "validation", "test"):
        (splits_dir / f"{name}_targets.txt").write_text("\n".join(splits[name]) + "\n", encoding="utf-8")

    metadata = {
        "name": "EXOPULSE Kepler KOI light-curve dataset",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_catalog": "NASA Exoplanet Archive, cumulative KOI table",
        "source_table": ARCHIVE_TABLE,
        "tap_url": NASA_TAP_URL,
        "light_curve_source": "NASA MAST Kepler long-cadence FITS (PDCSAP_FLUX)",
        "mast_url": MAST_KEPLER_URL,
        "label_mapping": LABEL_MAP,
        "label_level": "target star (all windows from one target share its label and split)",
        "selection": _selection_note,
        "selection_filters": {
            "per_class_requested": args.per_class,
            "quarters_per_target": args.quarters,
            "seed": args.seed,
        },
        "preprocessing": {
            "clean": "drop non-finite rows, sort by time, median of duplicate timestamps, median-normalise",
            "detrend": "two-pass centred rolling median with odd window between 31 and 401 samples",
            "bls": "astropy BoxLeastSquares on up to 1800 detrended samples, periods 0.4-30 d, durations 0.04-0.2 d",
            "cnn_input": "phase-fold at BLS period and transit time, 512 bins, out-of-transit median removed, scaled by robust sigma, clipped to +/-8",
            "feature_vector": FEATURE_NAMES,
        },
        "feature_definitions": FEATURE_INFO,
        "summary": {
            "n_targets": summary["n_targets"],
            "n_curve_samples": summary["n_curve_samples"],
            "curve_shape": summary["curve_shape"],
            "feature_shape": summary["feature_shape"],
            "class_counts": summary["class_counts"],
            "n_skipped": len(summary["skipped"]),
            "seconds_feature_build": round(time.time() - build_started, 1),
        },
        "skipped": summary["skipped"],
        "splits": {
            "n_train_targets": len(splits["train"]),
            "n_validation_targets": len(splits["validation"]),
            "n_test_targets": len(splits["test"]),
            "grouped_by": "target_id",
        },
    }
    (metadata_dir / "dataset_metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(
        f"[dataset] processed {summary['n_targets']} targets; skipped {len(summary['skipped'])}; "
        f"classes {summary['class_counts']}",
        flush=True,
    )
    print(f"[dataset] total time {round(time.time() - started, 1)} s", flush=True)


if __name__ == "__main__":
    main()
