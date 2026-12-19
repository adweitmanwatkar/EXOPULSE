"""Light-curve preprocessing, transit-candidate detection and CNN input shaping.

Everything here is deterministic and uses only NumPy/Pandas. The same
preprocessing functions run during training, prediction and the analysis lab.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from scipy.signal import find_peaks

CNN_LENGTH = 512
MIN_OBSERVATIONS = 30
_MAD_TO_SIGMA = 1.4826


class PreprocessingError(ValueError):
    """Raised when input data cannot be processed into a usable light curve."""


@dataclass
class PreparedCurve:
    time: np.ndarray
    original: np.ndarray
    processed: np.ndarray
    detrend_window: int
    noise_sigma: float


def _as_float_array(values: Any, name: str) -> np.ndarray:
    try:
        arr = np.asarray(values, dtype=float)
    except (TypeError, ValueError) as exc:
        raise PreprocessingError(f"{name} must contain numeric values") from exc
    if arr.ndim != 1:
        raise PreprocessingError(f"{name} must be a one-dimensional array")
    return arr


def clean_series(time: Any, flux: Any) -> tuple[np.ndarray, np.ndarray, int]:
    """Drop non-finite rows, sort by time, de-duplicate timestamps and normalise."""
    t = _as_float_array(time, "time")
    f = _as_float_array(flux, "flux")
    if t.size != f.size:
        raise PreprocessingError("time and flux must have the same length")
    mask = np.isfinite(t) & np.isfinite(f)
    dropped = int(t.size - mask.sum())
    t, f = t[mask], f[mask]
    if t.size < MIN_OBSERVATIONS:
        raise PreprocessingError(
            f"Need at least {MIN_OBSERVATIONS} valid observations; got {t.size}."
        )
    order = np.argsort(t, kind="mergesort")
    t, f = t[order], f[order]
    # Collapse duplicate timestamps to their median flux.
    frame = pd.DataFrame({"t": t, "f": f}).groupby("t", as_index=False)["f"].median()
    t = frame["t"].to_numpy(dtype=float)
    f = frame["f"].to_numpy(dtype=float)
    if not np.all(np.isfinite(f)) or np.nanmedian(f) == 0:
        raise PreprocessingError("Flux has an invalid median value (zero or undefined).")
    positive = f[f > 0]
    if positive.size and np.nanmedian(np.abs(f)) > 5:
        f = f / np.nanmedian(positive)
    else:
        f = f / np.nanmedian(f)
    return t, f, dropped


def rolling_detrend(time: np.ndarray, flux: np.ndarray) -> tuple[np.ndarray, int]:
    """Remove slow stellar variability with a centred rolling median."""
    n = flux.size
    window = int(max(31, min(401, (n // 8) * 2 + 1)))
    if window >= n:
        window = max(5, (n // 2) * 2 - 1)
    if window % 2 == 0:
        window -= 1
    window = max(3, min(window, n if n % 2 == 1 else n - 1))
    series = pd.Series(flux)
    baseline = series.rolling(window=window, center=True, min_periods=1).median()
    # Second pass removes any remaining slope without chasing short transits.
    baseline = baseline.rolling(window=window, center=True, min_periods=1).median()
    processed = flux / baseline.to_numpy(dtype=float)
    median = float(np.nanmedian(processed))
    processed = processed / median if median else processed
    return processed.astype(float), window


def robust_sigma(values: np.ndarray) -> float:
    if values.size == 0:
        return 0.0
    med = float(np.nanmedian(values))
    mad = float(np.nanmedian(np.abs(values - med)))
    sigma = _MAD_TO_SIGMA * mad
    if sigma <= 0:
        sigma = float(np.nanstd(values - med))
    return float(sigma)


def prepare_curve(time: Any, flux: Any) -> PreparedCurve:
    """Full preprocessing: clean, normalise, detrend and estimate noise."""
    t, f, _ = clean_series(time, flux)
    processed, window = rolling_detrend(t, f)
    sigma = robust_sigma(processed - float(np.nanmedian(processed)))
    return PreparedCurve(
        time=t,
        original=f,
        processed=processed,
        detrend_window=window,
        noise_sigma=sigma,
    )


def to_cnn_input(processed: np.ndarray, length: int = CNN_LENGTH) -> np.ndarray:
    """Resample a processed curve to a fixed length and shape it as (length, 1).

    Bins are averaged; empty bins are linearly interpolated. Values are clipped
    to +/-5% around the local median to limit outlier influence.
    """
    curve = np.asarray(processed, dtype=float)
    if curve.size < 2:
        raise PreprocessingError("At least two processed points are required.")
    finite = curve[np.isfinite(curve)]
    if finite.size == 0:
        raise PreprocessingError("Processed curve has no finite values.")
    filled = pd.Series(curve).interpolate(limit_direction="both").to_numpy(dtype=float)
    median = float(np.nanmedian(filled))
    centered = np.clip(filled - median, -0.05, 0.05)
    edges = np.linspace(0, centered.size, length + 1)
    resampled = np.empty(length, dtype=float)
    for i in range(length):
        lo = int(np.floor(edges[i]))
        hi = max(lo + 1, int(np.floor(edges[i + 1])))
        hi = min(hi, centered.size)
        resampled[i] = float(np.mean(centered[lo:hi]))
    resampled = np.nan_to_num(resampled, nan=0.0)
    # Scale to roughly unit variance using a robust estimate so tiny and deep
    # signals both occupy a useful range for the network.
    scale = robust_sigma(resampled)
    if scale > 1e-9:
        resampled = np.clip(resampled / scale, -8.0, 8.0)
    return resampled.reshape(length, 1).astype(np.float32)


def detect_candidates(prepared: PreparedCurve, max_candidates: int = 8) -> list[dict[str, Any]]:
    """Find transit-like dips in the processed light curve.

    This is a classical signal-detection helper, not an AI prediction and not a
    confirmation. Dips are grouped contiguous samples below a robust threshold.
    """
    t = prepared.time
    p = prepared.processed
    n = p.size
    if n < MIN_OBSERVATIONS:
        return []
    median = float(np.nanmedian(p))
    delta = median - p  # positive for dips
    sigma = max(prepared.noise_sigma, 1e-6)
    cadence = float(np.median(np.diff(t)))
    gap_limit = max(cadence * 3.5, (t[-1] - t[0]) * 0.004, 1e-6)

    peaks, properties = find_peaks(delta, height=1.8 * sigma, distance=3, prominence=1.4 * sigma)
    seed_indices = list(peaks)
    if not seed_indices:
        return []

    threshold = float(np.min(properties["peak_heights"])) * 0.55
    below = delta > max(threshold, 1.5 * sigma)
    groups: list[tuple[int, int]] = []
    i = 0
    while i < n:
        if not below[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and (below[j + 1] or (j + 2 < n and below[j + 2] and t[j + 2] - t[j] < gap_limit * 2)):
            j += 1
        if j - i + 1 >= 2 or delta[i:j + 1].max() > 4.0 * sigma:
            groups.append((i, j))
        i = j + 1

    # Also allow a single deep seed that did not get grouped.
    covered = {k for g in groups for k in range(g[0], g[1] + 1)}
    for seed in seed_indices:
        if seed not in covered and delta[seed] > 4.5 * sigma:
            groups.append((seed, seed))

    candidates: list[dict[str, Any]] = []
    for start, end in groups:
        segment = delta[start : end + 1]
        peak_local = int(np.argmax(segment))
        mid = start + peak_local
        depth = float(max(segment[peak_local], 1e-9))
        n_points = end - start + 1
        duration = float(max(t[end] - t[start], cadence))
        snr = float(depth / sigma * np.sqrt(n_points))
        score = float(depth / sigma)
        candidates.append(
            {
                "start_index": int(start),
                "end_index": int(end),
                "mid_index": int(mid),
                "start_time": float(t[start]),
                "mid_time": float(t[mid]),
                "end_time": float(t[end]),
                "depth": depth,
                "depth_ppm": float(depth * 1e6),
                "duration_days": duration,
                "snr": snr,
                "score": score,
                "n_points": int(n_points),
            }
        )

    candidates.sort(key=lambda c: c["score"], reverse=True)
    candidates = candidates[:max_candidates]
    candidates.sort(key=lambda c: c["start_index"])
    for index, candidate in enumerate(candidates):
        candidate["id"] = index
    return candidates


def downsample_prepared(prepared: PreparedCurve, max_points: int = 4000) -> tuple[PreparedCurve, int]:
    """Uniformly reduce very long curves for browser display and candidate scanning."""
    n = prepared.time.size
    if n <= max_points:
        return prepared, 1
    stride = int(np.ceil(n / max_points))
    time = prepared.time[::stride]
    original = prepared.original[::stride]
    processed = prepared.processed[::stride]
    sigma = robust_sigma(processed - float(np.nanmedian(processed)))
    return (
        PreparedCurve(
            time=time,
            original=original,
            processed=processed,
            detrend_window=prepared.detrend_window,
            noise_sigma=sigma,
        ),
        stride,
    )


def prepare_analysis(time: Any, flux: Any, max_points: int = 4000) -> dict[str, Any]:
    """Shared entry point for the analysis endpoints."""
    prepared = prepare_curve(time, flux)
    prepared, stride = downsample_prepared(prepared, max_points)
    candidates = detect_candidates(prepared)
    t = prepared.time
    diffs = np.diff(t)
    cadence = float(np.median(diffs)) if diffs.size else None
    span = float(t[-1] - t[0]) if t.size > 1 else 0.0
    deepest = max((c["depth_ppm"] for c in candidates), default=None)
    return {
        "prepared": prepared,
        "candidates": candidates,
        "downsample_stride": stride,
        "stats": {
            "n_observations": int(t.size),
            "time_span_days": span,
            "cadence_days": cadence,
            "noise_ppm": float(prepared.noise_sigma * 1e6),
            "deepest_depth_ppm": deepest,
            "detrend_window": int(prepared.detrend_window),
            "sigma_threshold": 1.8,
            "n_candidates": len(candidates),
        },
    }


def parse_csv_bytes(raw: bytes, max_rows: int = 200_000) -> tuple[np.ndarray, np.ndarray, str | None]:
    """Read a CSV upload with flexible astronomical column names."""
    import io

    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1", errors="replace")
    if not text.strip():
        raise PreprocessingError("The uploaded file is empty.")
    try:
        frame = pd.read_csv(io.StringIO(text), comment="#")
    except Exception as exc:  # pandas raises several parser error classes
        raise PreprocessingError(f"Could not parse CSV: {exc}") from exc
    if frame.empty:
        raise PreprocessingError("The CSV has no data rows.")
    if len(frame) > max_rows:
        raise PreprocessingError(
            f"The CSV has {len(frame):,} rows; the limit is {max_rows:,}. Downsample it first."
        )
    normalised = {str(col).strip().lower(): col for col in frame.columns}

    time_aliases = [
        "time", "time_days", "t", "bjd", "bkjd", "btjd", "jd", "hjd",
        "timecorr", "time_corr", "time_bkjd", "time_btjd", "mjd", "epoch",
    ]
    flux_aliases = [
        "flux", "flux_norm", "normalized_flux", "normalised_flux", "brightness",
        "pdcsap_flux", "pdcsap_flux_e_1", "sap_flux", "sap_flux_e_1", "det_flux",
        "relative_flux", "brightness_norm", "lightcurve", "value", "y",
    ]
    time_col = next((normalised[a] for a in time_aliases if a in normalised), None)
    flux_col = next((normalised[a] for a in flux_aliases if a in normalised), None)
    if time_col is None or flux_col is None:
        # Fall back to the first two numeric columns.
        numeric = list(frame.select_dtypes(include=[np.number]).columns)
        if len(numeric) >= 2 and time_col is None and flux_col is None:
            time_col, flux_col = numeric[0], numeric[1]
        elif time_col is None:
            time_col = frame.columns[0]
        elif flux_col is None:
            flux_col = frame.columns[1]
    try:
        t = pd.to_numeric(frame[time_col], errors="coerce").to_numpy(dtype=float)
        f = pd.to_numeric(frame[flux_col], errors="coerce").to_numpy(dtype=float)
    except Exception as exc:
        raise PreprocessingError(f"Could not read time/flux columns: {exc}") from exc
    return t, f, f"{time_col} / {flux_col}"
