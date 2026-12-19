"""Train and evaluate the EXOPULSE hybrid CNN on labelled Kepler light curves.

Usage (from backend/):
    python -m app.ml.train --data data/processed/dataset.npz --epochs 30

The NPZ file comes from `python -m app.ml.dataset`. A long-format CSV with
columns target_id, time, flux, label is also accepted and is processed with the
same preprocessing and feature extraction as inference.

Evaluation protocol:
  * Splits are grouped by target_id (KIC star). The same star never appears in
    training, validation and test sets at the same time.
  * The model is fitted on the training split, early stopping and learning-rate
    scheduling use the validation split. The test split is evaluated once at the
    end and is never used to choose weights, threshold or temperature.
  * The decision threshold is chosen on validation F1. Temperature scaling is
    fitted on validation log-loss. Both are applied to the test split.
  * All reported test metrics, curves, calibration, permutation feature
    importance and misclassified targets are written to the reports/ folder.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..config import (
    DATASET_PATH,
    EVALUATION_REPORT_PATH,
    FEATURE_IMPORTANCE_PATH,
    MODEL_METADATA_PATH,
    MODEL_PATH,
    SPLITS_PATH,
    TRAINING_HISTORY_PATH,
    TRAINING_PROGRESS_PATH,
)
from .features import FEATURE_INFO, FEATURE_NAMES, extract_features, fold_lightcurve
from .model import (
    CNN_LENGTH,
    MODEL_NAME,
    MODEL_VERSION,
    architecture_description,
    build_hybrid_model,
    set_global_seed,
)
from .predict import calibrate_probabilities, model_probabilities
from .preprocessing import prepare_curve

PREPROCESSING_VERSION = "exopulse-2.0"


# --------------------------------------------------------------------------- #
# Dataset loading
# --------------------------------------------------------------------------- #
def _load_npz(path: Path, length: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    data = np.load(path, allow_pickle=False)
    for key in ("X_curve", "X_feat", "y", "groups"):
        if key not in data:
            raise ValueError(f"NPZ is missing key '{key}'.")
    X_curve = np.asarray(data["X_curve"], dtype=np.float32)
    X_feat = np.asarray(data["X_feat"], dtype=np.float32)
    if X_curve.ndim != 3 or X_curve.shape[1] != length or X_curve.shape[2] != 1:
        raise ValueError(f"X_curve must have shape (n, {length}, 1); got {X_curve.shape}.")
    if X_feat.ndim != 2:
        raise ValueError(f"X_feat must be two-dimensional; got shape {X_feat.shape}.")
    if not (X_curve.shape[0] == X_feat.shape[0]):
        raise ValueError("X_curve and X_feat must have the same number of samples.")
    y = np.asarray(data["y"]).astype(np.int32).reshape(-1)
    groups = np.asarray(data["groups"]).astype(str).reshape(-1)
    if not (X_curve.shape[0] == y.size == groups.size):
        raise ValueError("X_curve, X_feat, y and groups must contain the same number of samples.")
    if not set(np.unique(y)).issubset({0, 1}):
        raise ValueError("y must contain only 0 and 1 labels.")
    names = [str(v) for v in data["feature_names"]] if "feature_names" in data else list(FEATURE_NAMES)
    if names != FEATURE_NAMES:
        if set(names) != set(FEATURE_NAMES):
            raise ValueError("NPZ feature_names do not match the feature extractor in app.ml.features.")
        order = [names.index(name) for name in FEATURE_NAMES]
        X_feat = X_feat[:, order]
    X_feat = np.nan_to_num(X_feat, nan=0.0, posinf=0.0, neginf=0.0)
    return X_curve, X_feat, y, groups, list(FEATURE_NAMES)


def _load_long_csv(path: Path, length: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    frame = pd.read_csv(path)
    columns = {str(c).strip().lower(): c for c in frame.columns}
    required = ["target_id", "time", "flux", "label"]
    missing = [c for c in required if c not in columns]
    if missing:
        raise ValueError(f"CSV is missing required columns: {', '.join(missing)}.")
    frame = frame.rename(columns={columns[c]: c for c in required})
    frame = frame.dropna(subset=["target_id", "label"])
    curves: list[np.ndarray] = []
    features: list[np.ndarray] = []
    labels: list[int] = []
    groups: list[str] = []
    skipped = 0
    for target_id, group in frame.groupby("target_id", sort=False):
        label_values = pd.to_numeric(group["label"], errors="coerce").dropna()
        if label_values.empty:
            skipped += 1
            continue
        label = int(label_values.iloc[0])
        if label not in (0, 1):
            skipped += 1
            continue
        try:
            prepared = prepare_curve(group["time"].to_numpy(), group["flux"].to_numpy())
            result = extract_features(prepared)
            curve = fold_lightcurve(prepared, result.period_days, result.t0, result.duration_days, length)
        except Exception:  # noqa: BLE001 - unusable target is counted
            skipped += 1
            continue
        curves.append(curve)
        features.append(result.vector)
        labels.append(label)
        groups.append(str(target_id))
    if skipped:
        print(f"[train] skipped {skipped} unusable targets", file=sys.stderr)
    if not curves:
        raise ValueError("No usable labelled light curves were found.")
    return (
        np.stack(curves).astype(np.float32),
        np.stack(features).astype(np.float32),
        np.asarray(labels, dtype=np.int32),
        np.asarray(groups),
        list(FEATURE_NAMES),
    )


def load_dataset(path: Path, length: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    if path.suffix.lower() == ".npz":
        return _load_npz(path, length)
    return _load_long_csv(path, length)


# --------------------------------------------------------------------------- #
# Splits
# --------------------------------------------------------------------------- #
def _split_indices(
    groups: np.ndarray, y: np.ndarray, splits_path: Path | None, seed: int
) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
    """Use saved target-level splits if they match the dataset; else make new ones."""
    from .dataset import make_splits

    group_list = groups.tolist()
    split_payload: dict[str, Any] | None = None
    source = "computed"
    if splits_path is not None and splits_path.is_file():
        candidate = json.loads(splits_path.read_text(encoding="utf-8"))
        train_set = set(candidate.get("train", []))
        val_set = set(candidate.get("validation", []))
        test_set = set(candidate.get("test", []))
        covered = train_set | val_set | test_set
        if (
            covered
            and len(train_set) + len(val_set) + len(test_set) == len(covered)
            and covered & set(group_list) == set(group_list)
        ):
            split_payload = candidate
            source = str(splits_path)
    if split_payload is None:
        split_payload = make_splits(group_list, y, seed=seed)
        if splits_path is not None:
            splits_path.parent.mkdir(parents=True, exist_ok=True)
            splits_path.write_text(json.dumps(split_payload, indent=2), encoding="utf-8")

    index_of = {target: i for i, target in enumerate(group_list)}
    indices = {
        name: np.asarray([index_of[t] for t in split_payload[name] if t in index_of], dtype=int)
        for name in ("train", "validation", "test")
    }
    for name, idx in indices.items():
        if idx.size == 0:
            raise ValueError(f"The {name} split is empty.")
    # Hard leakage guard.
    for a, b in (("train", "validation"), ("train", "test"), ("validation", "test")):
        shared = set(groups[indices[a]].tolist()) & set(groups[indices[b]].tolist())
        if shared:
            raise ValueError(f"Target leakage between {a} and {b}: {sorted(shared)[:5]}")
    return indices, split_payload


# --------------------------------------------------------------------------- #
# Metrics
# --------------------------------------------------------------------------- #
def _safe_auc(function, y_true: np.ndarray, scores: np.ndarray) -> float | None:
    try:
        return float(function(y_true, scores))
    except ValueError:
        return None


def _downsample(values: np.ndarray, max_points: int = 110) -> list[float]:
    values = np.asarray(values, dtype=float).reshape(-1)
    if values.size <= max_points:
        return [round(float(v), 6) for v in values]
    idx = np.linspace(0, values.size - 1, max_points).astype(int)
    return [round(float(values[i]), 6) for i in idx]


def binary_metrics(y_true: np.ndarray, probabilities: np.ndarray, threshold: float) -> dict[str, Any]:
    from sklearn.metrics import (
        accuracy_score,
        average_precision_score,
        balanced_accuracy_score,
        confusion_matrix,
        f1_score,
        precision_score,
        recall_score,
        roc_auc_score,
    )

    y_true = np.asarray(y_true).astype(int)
    probabilities = np.asarray(probabilities, dtype=float)
    predictions = (probabilities >= threshold).astype(int)
    matrix = confusion_matrix(y_true, predictions, labels=[0, 1])
    tn, fp = int(matrix[0, 0]), int(matrix[0, 1])
    fn, tp = int(matrix[1, 0]), int(matrix[1, 1])
    specificity = tn / (tn + fp) if (tn + fp) else 0.0
    return {
        "threshold": float(threshold),
        "accuracy": float(accuracy_score(y_true, predictions)),
        "balanced_accuracy": float(balanced_accuracy_score(y_true, predictions)) if len(np.unique(y_true)) > 1 else 0.0,
        "precision": float(precision_score(y_true, predictions, zero_division=0)),
        "recall": float(recall_score(y_true, predictions, zero_division=0)),
        "specificity": float(specificity),
        "f1": float(f1_score(y_true, predictions, zero_division=0)),
        "roc_auc": _safe_auc(roc_auc_score, y_true, probabilities),
        "pr_auc": _safe_auc(average_precision_score, y_true, probabilities),
        "confusion_matrix": [[tn, fp], [fn, tp]],
        "n": int(y_true.size),
        "class_counts": {
            "false_positive": int(np.sum(y_true == 0)),
            "planet_candidate": int(np.sum(y_true == 1)),
        },
    }


def _curves(y_true: np.ndarray, probabilities: np.ndarray) -> dict[str, Any]:
    from sklearn.metrics import precision_recall_curve, roc_curve

    result: dict[str, Any] = {}
    try:
        fpr, tpr, thresholds = roc_curve(y_true, probabilities)
        result["roc"] = {
            "fpr": _downsample(fpr),
            "tpr": _downsample(tpr),
            "thresholds": _downsample(thresholds),
        }
    except ValueError:
        result["roc"] = None
    try:
        precision, recall, thresholds = precision_recall_curve(y_true, probabilities)
        order = np.argsort(recall)
        result["pr"] = {
            "recall": _downsample(recall[order]),
            "precision": _downsample(precision[order]),
            "thresholds": _downsample(np.append(thresholds, 1.0)[order]),
        }
    except ValueError:
        result["pr"] = None
    return result


def _calibration(y_true: np.ndarray, probabilities: np.ndarray, n_bins: int = 10) -> dict[str, Any]:
    from sklearn.calibration import calibration_curve
    from sklearn.metrics import brier_score_loss

    try:
        prob_true, prob_pred = calibration_curve(y_true, probabilities, n_bins=n_bins, strategy="uniform")
    except Exception:  # noqa: BLE001 - too few samples per class
        return {"bins": [], "ece": None, "mce": None, "brier": None}
    counts, _ = np.histogram(probabilities, bins=np.linspace(0.0, 1.0, n_bins + 1))
    # Map each returned point to the bin that contains its mean prediction.
    ece = 0.0
    mce = 0.0
    nonzero = counts[counts > 0]
    for p_true, p_pred in zip(prob_true, prob_pred):
        bin_index = min(int(np.digitize(p_pred, np.linspace(0.0, 1.0, n_bins + 1)) - 1), n_bins - 1)
        weight = counts[bin_index] / max(len(y_true), 1)
        gap = abs(float(p_true) - float(p_pred))
        ece += weight * gap
        mce = max(mce, gap)
    return {
        "bins": [
            {"mean_predicted": round(float(p), 5), "fraction_positive": round(float(t), 5)}
            for p, t in zip(prob_pred, prob_true)
        ],
        "ece": round(float(ece), 5),
        "mce": round(float(mce), 5),
        "brier": round(float(brier_score_loss(y_true, probabilities)), 5),
    }


def _threshold_sweep(y_true: np.ndarray, probabilities: np.ndarray) -> list[dict[str, float]]:
    rows: list[dict[str, float]] = []
    for threshold in np.round(np.arange(0.05, 0.951, 0.05), 2):
        metrics = binary_metrics(y_true, probabilities, float(threshold))
        rows.append(
            {
                "threshold": float(threshold),
                "accuracy": round(metrics["accuracy"], 4),
                "precision": round(metrics["precision"], 4),
                "recall": round(metrics["recall"], 4),
                "f1": round(metrics["f1"], 4),
            }
        )
    return rows


def fit_temperature(probabilities: np.ndarray, y_true: np.ndarray) -> float:
    """Fit a single temperature T on validation log-loss (Guo et al., 2017)."""
    from scipy.optimize import minimize_scalar

    probabilities = np.asarray(probabilities, dtype=float)
    y_true = np.asarray(y_true, dtype=float)
    if len(np.unique(y_true)) < 2:
        return 1.0
    clipped = np.clip(probabilities, 1e-6, 1.0 - 1e-6)
    logits = np.log(clipped / (1.0 - clipped))

    def nll(log_temperature: float) -> float:
        temperature = float(np.exp(log_temperature))
        scaled = logits / temperature
        probs = 1.0 / (1.0 + np.exp(-scaled))
        probs = np.clip(probs, 1e-7, 1.0 - 1e-7)
        return float(-np.mean(y_true * np.log(probs) + (1.0 - y_true) * np.log(1.0 - probs)))

    result = minimize_scalar(nll, bounds=(np.log(0.1), np.log(10.0)), method="bounded")
    return float(np.exp(result.x)) if np.isfinite(result.x) else 1.0


def optimize_threshold(probabilities: np.ndarray, y_true: np.ndarray) -> tuple[float, float]:
    """Pick the validation threshold that maximises F1. Falls back to 0.5."""
    from sklearn.metrics import f1_score

    if len(np.unique(y_true)) < 2:
        return 0.5, 0.0
    best_threshold, best_f1 = 0.5, -1.0
    for threshold in np.round(np.arange(0.05, 0.951, 0.01), 3):
        score = float(f1_score(y_true, (probabilities >= threshold).astype(int), zero_division=0))
        if score > best_f1 + 1e-12:
            best_threshold, best_f1 = float(threshold), score
    return best_threshold, best_f1


def permutation_feature_importance(
    model: Any,
    X_curve: np.ndarray,
    X_feat: np.ndarray,
    y: np.ndarray,
    names: list[str],
    seed: int = 42,
    repeats: int = 10,
) -> dict[str, Any]:
    """Model-agnostic permutation importance on the held-out test split."""
    from sklearn.metrics import accuracy_score, roc_auc_score

    base = model_probabilities(model, X_curve, X_feat)
    try:
        if len(np.unique(y)) < 2:
            raise ValueError
        base_score = float(roc_auc_score(y, base))
        metric = "roc_auc"
    except ValueError:
        base_score = float(accuracy_score(y, (base >= 0.5).astype(int)))
        metric = "accuracy"

    def score(probs: np.ndarray) -> float:
        if metric == "roc_auc":
            return float(roc_auc_score(y, probs))
        return float(accuracy_score(y, (probs >= 0.5).astype(int)))

    rng = np.random.default_rng(seed)
    items: list[dict[str, Any]] = []
    for j, name in enumerate(names):
        drops: list[float] = []
        for _ in range(repeats):
            permuted = X_feat.copy()
            permuted[:, j] = permuted[rng.permutation(len(y)), j]
            probs = model_probabilities(model, X_curve, permuted)
            drops.append(base_score - score(probs))
        info = FEATURE_INFO.get(name, {})
        items.append(
            {
                "name": name,
                "label": info.get("label", name),
                "importance_mean": round(float(np.mean(drops)), 5),
                "importance_std": round(float(np.std(drops, ddof=1)) if len(drops) > 1 else 0.0, 5),
            }
        )
    items.sort(key=lambda item: -item["importance_mean"])
    for rank, item in enumerate(items, start=1):
        item["rank"] = rank
    return {
        "method": "permutation importance on the held-out test split",
        "metric": metric,
        "baseline_score": round(base_score, 5),
        "repeats": repeats,
        "seed": seed,
        "note": (
            "Importance is the mean drop in test score when one feature is shuffled. "
            "With a small test set it is noisy and describes this dataset, not a physical law."
        ),
        "features": items,
    }


# --------------------------------------------------------------------------- #
# Training
# --------------------------------------------------------------------------- #
class _ProgressLogger:
    """Keras callback written as a factory to avoid importing Keras at module load."""

    @staticmethod
    def make(path: Path, total_epochs: int):
        from tensorflow import keras

        class ProgressLogger(keras.callbacks.Callback):
            def __init__(self) -> None:
                super().__init__()
                self.entries: list[dict[str, Any]] = []

            def on_epoch_end(self, epoch: int, logs: dict[str, Any] | None = None) -> None:
                entry: dict[str, Any] = {"epoch": int(epoch) + 1, "total_epochs": int(total_epochs)}
                for key, value in (logs or {}).items():
                    try:
                        entry[key] = float(value)
                    except (TypeError, ValueError):
                        continue
                try:
                    entry["learning_rate"] = float(self.model.optimizer.learning_rate)
                except Exception:  # noqa: BLE001
                    pass
                self.entries.append(entry)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(
                    json.dumps(
                        {
                            "status": "training",
                            "epoch": entry["epoch"],
                            "total_epochs": int(total_epochs),
                            "history": self.entries,
                        },
                        indent=2,
                    ),
                    encoding="utf-8",
                )
                metrics_text = " ".join(
                    f"{k}={entry[k]:.4f}"
                    for k in ("loss", "accuracy", "val_loss", "val_accuracy")
                    if k in entry
                )
                print(f"[train] epoch {entry['epoch']}/{total_epochs} {metrics_text}", flush=True)

        return ProgressLogger()


def train(
    data_path: Path = DATASET_PATH,
    epochs: int = 30,
    batch_size: int = 16,
    output: Path = MODEL_PATH,
    metadata_path: Path = MODEL_METADATA_PATH,
    history_path: Path = TRAINING_HISTORY_PATH,
    evaluation_path: Path = EVALUATION_REPORT_PATH,
    feature_importance_path: Path = FEATURE_IMPORTANCE_PATH,
    progress_path: Path = TRAINING_PROGRESS_PATH,
    splits_path: Path | None = SPLITS_PATH,
    seed: int = 42,
    learning_rate: float = 1e-3,
    patience: int = 10,
    length: int = CNN_LENGTH,
    verbose: int = 2,
) -> dict[str, Any]:
    """Load data, fit the hybrid model, evaluate on the held-out split and save artifacts."""
    from sklearn.utils.class_weight import compute_class_weight

    started = time.time()
    set_global_seed(seed)
    X_curve, X_feat, y, groups, feature_names = load_dataset(Path(data_path), length)
    n_targets = int(len(np.unique(groups)))
    class_counts = {
        "planet_candidate": int(np.sum(y == 1)),
        "false_positive": int(np.sum(y == 0)),
    }
    print(
        f"[train] {X_curve.shape[0]} samples from {n_targets} targets; class counts: {class_counts}",
        flush=True,
    )
    if len(np.unique(y)) < 2:
        raise ValueError("Training data must contain both classes (0 and 1).")
    if n_targets < 10:
        raise ValueError("Need at least 10 distinct targets for a target-grouped split.")

    indices, split_payload = _split_indices(groups, y, splits_path, seed)
    train_idx, val_idx, test_idx = indices["train"], indices["validation"], indices["test"]
    if len(np.unique(y[train_idx])) < 2:
        raise ValueError("The training split has only one class; add more targets per class.")

    # Standardise engineered features using training statistics only.
    feature_mean = np.nanmean(X_feat[train_idx], axis=0).astype(np.float32)
    feature_scale = np.nanstd(X_feat[train_idx], axis=0).astype(np.float32)
    feature_scale = np.where(feature_scale < 1e-9, 1.0, feature_scale).astype(np.float32)
    Xf_scaled = np.clip((X_feat - feature_mean) / feature_scale, -12.0, 12.0).astype(np.float32)

    classes = np.array([0, 1])
    weights = compute_class_weight(class_weight="balanced", classes=classes, y=y[train_idx])
    class_weight = {int(cls): float(weight) for cls, weight in zip(classes, weights)}
    print(f"[train] class weights: {class_weight}", flush=True)

    model = build_hybrid_model(n_features=X_feat.shape[1], length=length, learning_rate=learning_rate)
    progress_callback = _ProgressLogger.make(progress_path, epochs)
    from tensorflow import keras

    callbacks = [
        keras.callbacks.EarlyStopping(
            monitor="val_loss", patience=patience, restore_best_weights=True, verbose=1
        ),
        keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss", factor=0.5, patience=max(2, patience // 3), min_lr=1e-5, verbose=1
        ),
        progress_callback,
    ]

    fit_started = time.time()
    model.fit(
        {"light_curve": X_curve[train_idx], "features": Xf_scaled[train_idx]},
        y[train_idx],
        validation_data=(
            {"light_curve": X_curve[val_idx], "features": Xf_scaled[val_idx]},
            y[val_idx],
        ),
        epochs=epochs,
        batch_size=batch_size,
        class_weight=class_weight,
        callbacks=callbacks,
        shuffle=True,
        verbose=verbose,
    )
    fit_seconds = time.time() - fit_started
    epoch_entries = list(progress_callback.entries)
    epochs_run = len(epoch_entries)
    learning_rates = [entry.get("learning_rate") for entry in epoch_entries]
    best_epoch = None
    if epoch_entries:
        best_epoch = int(min(epoch_entries, key=lambda e: e.get("val_loss", float("inf")))["epoch"])

    # Validation probabilities -> temperature scaling + decision threshold.
    val_raw = model_probabilities(model, X_curve[val_idx], Xf_scaled[val_idx])
    train_raw = model_probabilities(model, X_curve[train_idx], Xf_scaled[train_idx])
    temperature = fit_temperature(val_raw, y[val_idx])
    val_calibrated = calibrate_probabilities(val_raw, temperature)
    threshold, val_f1_at_threshold = optimize_threshold(val_calibrated, y[val_idx])
    print(
        f"[train] validation: temperature={temperature:.4f}, threshold={threshold:.2f} "
        f"(validation F1 {val_f1_at_threshold:.4f})",
        flush=True,
    )

    # Held-out test evaluation (single pass, never used for model selection).
    test_raw = model_probabilities(model, X_curve[test_idx], Xf_scaled[test_idx])
    test_calibrated = calibrate_probabilities(test_raw, temperature)
    test_metrics = binary_metrics(y[test_idx], test_calibrated, threshold)
    test_metrics_default = binary_metrics(y[test_idx], test_calibrated, 0.5)
    test_metrics.update(_curves(y[test_idx], test_calibrated))
    test_metrics["calibration"] = _calibration(y[test_idx], test_calibrated)
    test_metrics["threshold_sweep"] = _threshold_sweep(y[test_idx], test_calibrated)
    predictions = (test_calibrated >= threshold).astype(int)
    false_positives = [
        {
            "target_id": str(groups[test_idx[i]]),
            "y_true": int(y[test_idx[i]]),
            "probability": round(float(test_calibrated[i]), 5),
        }
        for i in range(len(test_idx))
        if predictions[i] == 1 and y[test_idx[i]] == 0
    ]
    false_negatives = [
        {
            "target_id": str(groups[test_idx[i]]),
            "y_true": int(y[test_idx[i]]),
            "probability": round(float(test_calibrated[i]), 5),
        }
        for i in range(len(test_idx))
        if predictions[i] == 0 and y[test_idx[i]] == 1
    ]
    test_metrics["error_analysis"] = {
        "false_positives": sorted(false_positives, key=lambda item: -item["probability"]),
        "false_negatives": sorted(false_negatives, key=lambda item: item["probability"]),
        "n_false_positives": len(false_positives),
        "n_false_negatives": len(false_negatives),
    }
    test_metrics["at_default_threshold"] = test_metrics_default

    validation_metrics = binary_metrics(y[val_idx], val_calibrated, threshold)
    train_metrics = binary_metrics(y[train_idx], calibrate_probabilities(train_raw, temperature), threshold)

    importance = permutation_feature_importance(
        model, X_curve[test_idx], Xf_scaled[test_idx], y[test_idx], feature_names, seed=seed
    )

    trained_at = datetime.now(timezone.utc).isoformat()
    history_payload = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "trained_at": trained_at,
        "epochs_requested": int(epochs),
        "epochs_run": int(epochs_run),
        "best_epoch": best_epoch,
        "monitor": {"early_stopping": "val_loss", "restore_best_weights": True, "patience": patience},
        "batch_size": int(batch_size),
        "learning_rate_initial": float(learning_rate),
        "optimizer": "Adam",
        "loss": "binary_crossentropy",
        "class_weight": class_weight,
        "history": {
            key: [entry.get(key) for entry in epoch_entries]
            for key in (
                "loss",
                "accuracy",
                "precision",
                "recall",
                "roc_auc",
                "val_loss",
                "val_accuracy",
                "val_precision",
                "val_recall",
                "val_roc_auc",
            )
            if any(key in entry for entry in epoch_entries)
        },
        "learning_rate": learning_rates,
        "train_seconds": round(float(fit_seconds), 2),
    }

    evaluation_payload: dict[str, Any] = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "trained_at": trained_at,
        "data_file": str(data_path),
        "preprocessing_version": PREPROCESSING_VERSION,
        "dataset": {
            "n_samples": int(X_curve.shape[0]),
            "n_targets": n_targets,
            "class_counts": class_counts,
            "imbalance_ratio": round(
                max(class_counts.values()) / max(1, min(class_counts.values())), 4
            ),
            "class_weights_used": class_weight,
        },
        "splits": {
            "grouped_by": "target_id",
            "n_train": int(len(train_idx)),
            "n_validation": int(len(val_idx)),
            "n_test": int(len(test_idx)),
            "n_train_targets": int(len(np.unique(groups[train_idx]))),
            "n_validation_targets": int(len(np.unique(groups[val_idx]))),
            "n_test_targets": int(len(np.unique(groups[test_idx]))),
            "train_class_counts": {
                "false_positive": int(np.sum(y[train_idx] == 0)),
                "planet_candidate": int(np.sum(y[train_idx] == 1)),
            },
            "validation_class_counts": {
                "false_positive": int(np.sum(y[val_idx] == 0)),
                "planet_candidate": int(np.sum(y[val_idx] == 1)),
            },
            "test_class_counts": test_metrics["class_counts"],
            "test_targets": sorted(groups[test_idx].tolist()),
        },
        "decision": {
            "threshold_default": 0.5,
            "threshold_optimized": threshold,
            "threshold_used": threshold,
            "chosen_on": "validation F1",
            "validation_f1_at_threshold": round(float(val_f1_at_threshold), 5),
            "temperature": temperature,
            "calibration_method": "temperature scaling fitted on validation log-loss",
        },
        "train_metrics": train_metrics,
        "validation_metrics": validation_metrics,
        "test_metrics": test_metrics,
        "feature_importance": importance["features"],
        "feature_importance_meta": {k: v for k, v in importance.items() if k != "features"},
        "artifacts": {
            "model": str(output),
            "metadata": str(metadata_path),
            "training_history": str(history_path),
            "feature_importance": str(feature_importance_path),
        },
        "history_summary": {
            "epochs_run": int(epochs_run),
            "best_epoch": best_epoch,
            "final_loss": epoch_entries[-1].get("loss") if epoch_entries else None,
            "final_val_loss": epoch_entries[-1].get("val_loss") if epoch_entries else None,
        },
        # Legacy top-level keys kept for older clients.
        "accuracy": test_metrics["accuracy"],
        "precision": test_metrics["precision"],
        "recall": test_metrics["recall"],
        "f1": test_metrics["f1"],
        "roc_auc": test_metrics["roc_auc"],
        "confusion_matrix": test_metrics["confusion_matrix"],
        "n_test": test_metrics["n"],
        "n_train": int(len(train_idx)),
        "n_validation": int(len(val_idx)),
        "n_samples": int(X_curve.shape[0]),
        "n_targets": n_targets,
        "train_seconds": round(float(fit_seconds), 2),
        "total_seconds": round(time.time() - started, 2),
        "group_split": "target_id",
    }

    metadata_payload: dict[str, Any] = {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "trained_at": trained_at,
        "artifact": output.name,
        "framework": "TensorFlow / Keras",
        "architecture_summary": architecture_description(len(feature_names)),
        "input_shapes": {"light_curve": [length, 1], "features": [len(feature_names)]},
        "output": "sigmoid P(planet candidate); positive class = CONFIRMED planet",
        "preprocessing_version": PREPROCESSING_VERSION,
        "preprocessing": {
            "clean": "drop non-finite values, sort by time, merge duplicate timestamps by median, normalise by median flux",
            "detrend": "two-pass centred rolling median baseline, odd window 31-401 samples",
            "bls": "astropy BoxLeastSquares on up to 1800 detrended points, periods 0.4-30 d, durations 0.04-0.2 d, objective snr",
            "cnn_input": "phase-fold at the BLS period and transit epoch, 512 uniform phase bins, out-of-transit median removed, scaled by robust sigma, clipped to +/-8; positive = brightness deficit",
            "feature_input": "20 engineered features, standardised with training-split mean and standard deviation, clipped to +/-12",
        },
        "feature_names": feature_names,
        "feature_definitions": FEATURE_INFO,
        "feature_mean": [float(v) for v in feature_mean],
        "feature_scale": [float(v) for v in feature_scale],
        "threshold": float(threshold),
        "threshold_default": 0.5,
        "threshold_selection": "validation F1",
        "temperature": float(temperature),
        "loss": "binary_crossentropy",
        "optimizer": "Adam",
        "learning_rate_initial": float(learning_rate),
        "class_weight": class_weight,
        "seed": int(seed),
        "epochs_requested": int(epochs),
        "epochs_run": int(epochs_run),
        "best_epoch": best_epoch,
        "dataset": {
            "source": "NASA Exoplanet Archive cumulative KOI table + NASA MAST Kepler light curves",
            "n_samples": int(X_curve.shape[0]),
            "n_targets": n_targets,
            "class_counts": class_counts,
            "label_mapping": {"CONFIRMED": 1, "FALSE POSITIVE": 0, "CANDIDATE": "excluded"},
            "splits": {
                "grouped_by": "target_id",
                "n_train_targets": int(len(np.unique(groups[train_idx]))),
                "n_validation_targets": int(len(np.unique(groups[val_idx]))),
                "n_test_targets": int(len(np.unique(groups[test_idx]))),
            },
        },
        "test_metrics_summary": {
            key: test_metrics[key]
            for key in (
                "accuracy",
                "balanced_accuracy",
                "precision",
                "recall",
                "f1",
                "roc_auc",
                "pr_auc",
                "confusion_matrix",
                "n",
                "class_counts",
            )
        },
        "validation_metrics_summary": {
            key: validation_metrics[key]
            for key in ("accuracy", "precision", "recall", "f1", "roc_auc", "confusion_matrix", "n")
        },
        "reports": {
            "evaluation": str(evaluation_path),
            "training_history": str(history_path),
            "feature_importance": str(feature_importance_path),
        },
        "limitations": [
            "Target-level sample from Kepler long-cadence data is modest; metrics have wide uncertainty.",
            "False positives are dominated by eclipsing binaries flagged in the KOI table.",
            "The model classifies transit-like signals; it does not confirm planets.",
            "Threshold and temperature come from a small validation split.",
        ],
    }

    for path in (output, metadata_path, history_path, evaluation_path, feature_importance_path, progress_path):
        path.parent.mkdir(parents=True, exist_ok=True)
    model.save(output)
    metadata_path.write_text(json.dumps(metadata_payload, indent=2), encoding="utf-8")
    history_path.write_text(json.dumps(history_payload, indent=2), encoding="utf-8")
    evaluation_path.write_text(json.dumps(evaluation_payload, indent=2), encoding="utf-8")
    feature_importance_path.write_text(json.dumps(importance, indent=2), encoding="utf-8")
    progress_path.write_text(
        json.dumps(
            {
                "status": "completed",
                "epoch": epochs_run,
                "total_epochs": int(epochs),
                "best_epoch": best_epoch,
                "history": epoch_entries,
                "trained_at": trained_at,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    print(f"[train] saved model to {output}", flush=True)
    print(f"[train] saved metadata to {metadata_path}", flush=True)
    print(f"[train] saved evaluation report to {evaluation_path}", flush=True)
    auc = test_metrics["roc_auc"]
    prauc = test_metrics["pr_auc"]
    summary_line = (
        "[train] held-out test metrics: "
        + ", ".join(
            f"{key}={test_metrics[key]:.4f}"
            for key in ("accuracy", "precision", "recall", "f1")
        )
        + (f", roc_auc={auc:.4f}" if auc is not None else ", roc_auc=n/a")
        + (f", pr_auc={prauc:.4f}" if prauc is not None else ", pr_auc=n/a")
        + f" (n_test={test_metrics['n']}, threshold={threshold:.2f})"
    )
    print(summary_line, flush=True)
    return evaluation_payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the EXOPULSE hybrid CNN classifier.")
    parser.add_argument("--data", type=Path, default=DATASET_PATH, help="Processed NPZ or labelled CSV.")
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--learning-rate", type=float, default=1e-3)
    parser.add_argument("--patience", type=int, default=10)
    parser.add_argument("--splits", type=Path, default=SPLITS_PATH)
    parser.add_argument("--output", type=Path, default=MODEL_PATH)
    parser.add_argument("--metadata", type=Path, default=MODEL_METADATA_PATH)
    parser.add_argument("--history", type=Path, default=TRAINING_HISTORY_PATH)
    parser.add_argument("--evaluation", type=Path, default=EVALUATION_REPORT_PATH)
    parser.add_argument("--feature-importance", type=Path, default=FEATURE_IMPORTANCE_PATH)
    parser.add_argument("--progress", type=Path, default=TRAINING_PROGRESS_PATH)
    parser.add_argument("--verbose", type=int, default=2)
    args = parser.parse_args()
    try:
        train(
            data_path=args.data,
            epochs=args.epochs,
            batch_size=args.batch_size,
            output=args.output,
            metadata_path=args.metadata,
            history_path=args.history,
            evaluation_path=args.evaluation,
            feature_importance_path=args.feature_importance,
            progress_path=args.progress,
            splits_path=args.splits,
            seed=args.seed,
            learning_rate=args.learning_rate,
            patience=args.patience,
            verbose=args.verbose,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[train] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
