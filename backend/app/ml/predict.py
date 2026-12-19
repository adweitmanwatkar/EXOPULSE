"""Model status, live inference and the explicit DEMO MODE fallback.

A live prediction only comes from a trained hybrid CNN artifact and its saved
metadata (feature scaler, threshold and calibration temperature). If no trained
artifact can be loaded, the response is clearly flagged as demo mode and the
score is a fixed illustrative value, never a silent substitute.
"""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from ..config import EVALUATION_REPORT_PATH, MODEL_METADATA_PATH, MODEL_PATH
from .explain import explain_prediction
from .features import FEATURE_INFO, FEATURE_NAMES, FeatureResult, extract_features, fold_lightcurve
from .model import CNN_LENGTH, MODEL_NAME, MODEL_VERSION, architecture_description
from .preprocessing import PreprocessingError, PreparedCurve, prepare_curve

DISCLAIMER = (
    "An AI classification is a statistical signal, not a scientific discovery. "
    "A model score separates patterns seen in labelled training data. "
    "Follow-up observations and independent verification are required."
)
DEMO_NOTICE = (
    "DEMO MODE: no trained model artifact is loaded. Scores on this screen are "
    "fixed illustrative sample values and are not predictions made from your data. "
    "Feature extraction and preprocessing still run on your curve."
)
DEMO_METRICS: dict[str, Any] = {
    "accuracy": 0.93,
    "precision": 0.91,
    "recall": 0.90,
    "f1": 0.90,
    "roc_auc": 0.96,
    "confusion_matrix": [[198, 20], [22, 200]],
}
DEFAULT_THRESHOLD = 0.5
TRAINING_REQUIREMENTS = [
    "Build the labelled Kepler dataset: python -m app.ml.dataset --per-class 35 --quarters 3",
    "Train the hybrid model: python -m app.ml.train --data data/processed/dataset.npz --epochs 30",
    "Labels: CONFIRMED planet = 1, FALSE POSITIVE (mostly eclipsing binaries) = 0; CANDIDATE entries are excluded.",
    "Splits are grouped by target star (KIC ID), so no star appears in more than one split.",
]

_model_lock = threading.Lock()
_cached_model: Any | None = None
_cached_model_mtime: float | None = None
_cached_meta: dict[str, Any] | None = None
_cached_meta_mtime: float | None = None


def _load_metadata() -> dict[str, Any] | None:
    global _cached_meta, _cached_meta_mtime
    path = MODEL_METADATA_PATH
    if not path.is_file():
        return None
    mtime = path.stat().st_mtime
    with _model_lock:
        if _cached_meta is not None and _cached_meta_mtime == mtime:
            return _cached_meta
        try:
            meta = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if not isinstance(meta, dict):
            return None
        _cached_meta = meta
        _cached_meta_mtime = mtime
        return meta


def _load_model() -> Any | None:
    """Load and cache the Keras artifact if TensorFlow can read it."""
    global _cached_model, _cached_model_mtime
    path = MODEL_PATH
    if not path.is_file():
        return None
    mtime = path.stat().st_mtime
    with _model_lock:
        if _cached_model is not None and _cached_model_mtime == mtime:
            return _cached_model
        try:
            from tensorflow import keras

            model = keras.models.load_model(path)
        except Exception:
            _cached_model = None
            _cached_model_mtime = None
            return None
        _cached_model = model
        _cached_model_mtime = mtime
        return model


def _load_artifacts() -> tuple[Any | None, dict[str, Any] | None]:
    model = _load_model()
    metadata = _load_metadata()
    if model is None or metadata is None:
        return None, metadata
    if "feature_names" not in metadata or "feature_mean" not in metadata:
        return None, metadata
    return model, metadata


def _read_json(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if isinstance(payload, dict) else None


def get_model_status(load_model: bool = True) -> dict[str, Any]:
    """Report the true state of the model artifact. Never claims live if not.

    load_model=False gives a fast file-level check for summary dashboards; it
    does not import TensorFlow. Prediction and the status endpoint verify the
    real load.
    """
    model_path = MODEL_PATH
    exists = model_path.is_file()
    metadata = _load_metadata()
    model = _load_model() if (load_model and exists and metadata is not None) else None
    trained = (model is not None and metadata is not None) if load_model else (exists and metadata is not None)
    evaluation = _read_json(EVALUATION_REPORT_PATH) if trained else None
    feature_names = metadata.get("feature_names", FEATURE_NAMES) if metadata else list(FEATURE_NAMES)

    if trained and load_model:
        notice = (
            f"A trained hybrid model ({MODEL_NAME} v{metadata.get('model_version', MODEL_VERSION)}) "
            "is loaded. Predictions are computed live from your light curve. Metrics come from "
            "its held-out, target-grouped test split."
        )
    elif trained:
        notice = (
            f"A trained hybrid model artifact ({MODEL_NAME} v{metadata.get('model_version', MODEL_VERSION)}) "
            "is present on disk. It loads on the first prediction or status request."
        )
    elif exists:
        notice = (
            "A model file exists but could not be loaded together with its metadata. "
            "DEMO MODE is active; no predictions are made from your data."
        )
    else:
        notice = DEMO_NOTICE

    return {
        "trained": trained,
        "mode": "live" if trained else "demo",
        "name": metadata.get("model_name", MODEL_NAME) if metadata else MODEL_NAME,
        "model_version": metadata.get("model_version", MODEL_VERSION) if metadata else MODEL_VERSION,
        "artifact": str(model_path),
        "artifact_exists": exists,
        "metadata_exists": metadata is not None,
        "architecture": architecture_description(len(feature_names)),
        "input_shape": [CNN_LENGTH, 1],
        "feature_shape": [len(feature_names)],
        "feature_names": feature_names,
        "threshold": float(metadata.get("threshold", DEFAULT_THRESHOLD)) if metadata else DEFAULT_THRESHOLD,
        "temperature": float(metadata.get("temperature", 1.0)) if metadata else 1.0,
        "metrics": evaluation,
        "demo_metrics": DEMO_METRICS,
        "notice": notice,
        "training_requirements": TRAINING_REQUIREMENTS,
        "demo_disclaimer": "Demo metrics are illustrative placeholders, not a trained model result.",
    }


def get_metrics_report() -> dict[str, Any] | None:
    return _read_json(EVALUATION_REPORT_PATH)


def get_model_info() -> dict[str, Any]:
    metadata = _load_metadata()
    if metadata is None:
        return {
            "available": False,
            "name": MODEL_NAME,
            "model_version": MODEL_VERSION,
            "notice": DEMO_NOTICE,
            "training_requirements": TRAINING_REQUIREMENTS,
        }
    info = dict(metadata)
    info["available"] = True
    info["artifact"] = str(MODEL_PATH)
    info["artifact_exists"] = MODEL_PATH.is_file()
    return info


def _input_summary(prepared: PreparedCurve) -> dict[str, Any]:
    diffs = np.diff(prepared.time)
    return {
        "n_points": int(prepared.time.size),
        "cadence_days": float(np.median(diffs)) if diffs.size else None,
        "time_span_days": float(prepared.time[-1] - prepared.time[0]) if prepared.time.size > 1 else 0.0,
        "noise_ppm": float(prepared.noise_sigma * 1e6),
        "detrend_window": int(prepared.detrend_window),
    }


def prepare_features(time: list[float] | np.ndarray, flux: list[float] | np.ndarray) -> dict[str, Any]:
    """Run exactly the same preprocessing as training and return model inputs."""
    try:
        prepared = prepare_curve(time, flux)
    except PreprocessingError as exc:
        raise ValueError(str(exc)) from exc
    feature_result: FeatureResult = extract_features(prepared)
    curve = fold_lightcurve(
        prepared,
        feature_result.period_days,
        feature_result.t0,
        feature_result.duration_days,
        CNN_LENGTH,
    )
    return {
        "prepared": prepared,
        "features": feature_result,
        "curve": curve,
        "input_summary": _input_summary(prepared),
    }


def _feature_vector_for_metadata(feature_result: FeatureResult, metadata: dict[str, Any]) -> np.ndarray:
    names: list[str] = list(metadata.get("feature_names", FEATURE_NAMES))
    values = feature_result.values
    return np.asarray([float(values.get(name, 0.0)) for name in names], dtype=np.float32)


def _scale_features(vector: np.ndarray, metadata: dict[str, Any]) -> np.ndarray:
    mean = np.asarray(metadata.get("feature_mean", []), dtype=np.float32)
    scale = np.asarray(metadata.get("feature_scale", []), dtype=np.float32)
    if mean.size != vector.size or scale.size != vector.size:
        raise ValueError("Model metadata feature scaler does not match the feature vector.")
    scale = np.where(np.abs(scale) < 1e-9, 1.0, scale)
    scaled = (vector - mean) / scale
    return np.clip(scaled, -12.0, 12.0).astype(np.float32)


def model_probabilities(model: Any, curves: np.ndarray, features: np.ndarray, batch_size: int = 64) -> np.ndarray:
    """Direct forward pass in batches (faster and more stable than model.predict)."""
    import tensorflow as tf

    curves = np.asarray(curves, dtype=np.float32)
    features = np.asarray(features, dtype=np.float32)
    outputs: list[np.ndarray] = []
    for start in range(0, curves.shape[0], batch_size):
        batch = model(
            {
                "light_curve": tf.constant(curves[start : start + batch_size]),
                "features": tf.constant(features[start : start + batch_size]),
            },
            training=False,
        )
        outputs.append(np.asarray(batch, dtype=float).reshape(-1))
    return np.concatenate(outputs) if outputs else np.zeros(0, dtype=float)


def calibrate_probabilities(probabilities: np.ndarray, temperature: float) -> np.ndarray:
    """Apply temperature scaling to raw sigmoid outputs (temperature >= 0)."""
    p = np.clip(np.asarray(probabilities, dtype=float), 1e-6, 1.0 - 1e-6)
    temperature = float(temperature) if temperature and temperature > 0 else 1.0
    if abs(temperature - 1.0) < 1e-9:
        return p
    logits = np.log(p / (1.0 - p)) / temperature
    return 1.0 / (1.0 + np.exp(-logits))


def _bls_summary(feature_result: FeatureResult) -> dict[str, Any]:
    return {
        "period_days": round(float(feature_result.period_days), 6),
        "t0_days": round(float(feature_result.t0), 6),
        "duration_hours": round(float(feature_result.duration_days) * 24.0, 4),
        "bls_snr": round(float(feature_result.bls_snr), 3),
        "n_transit_events": int(feature_result.n_events),
    }


def _feature_payload(feature_result: FeatureResult) -> dict[str, float]:
    return {
        name: round(float(feature_result.values[name]), 6)
        for name in FEATURE_NAMES
    }


def predict(
    time: list[float],
    flux: list[float],
    label: str = "Submitted light curve",
    explain: bool = False,
) -> dict[str, Any]:
    """Classify a light curve. Live only when a trained artifact is loaded."""
    now = datetime.now(timezone.utc).isoformat()
    prepared_bundle = prepare_features(time, flux)
    prepared: PreparedCurve = prepared_bundle["prepared"]
    feature_result: FeatureResult = prepared_bundle["features"]
    curve: np.ndarray = prepared_bundle["curve"]
    summary = prepared_bundle["input_summary"]
    bls_summary = _bls_summary(feature_result)
    features = _feature_payload(feature_result)

    model, metadata = _load_artifacts()
    if model is not None and metadata is not None:
        vector = _feature_vector_for_metadata(feature_result, metadata)
        scaled = _scale_features(vector, metadata)
        temperature = float(metadata.get("temperature", 1.0))
        threshold = float(metadata.get("threshold", DEFAULT_THRESHOLD))

        # Uncertainty indicator: sensitivity to small perturbations in the
        # standardised feature space (10 deterministic draws, sigma = 0.05).
        rng = np.random.default_rng(20240617)
        n_draws = 10
        noise = rng.normal(0.0, 0.05, size=(n_draws, scaled.size)).astype(np.float32)
        batch_curve = np.repeat(curve[None, ...], n_draws + 1, axis=0)
        batch_feat = np.vstack([scaled[None, :], scaled[None, :] + noise])
        raw = model_probabilities(model, batch_curve, batch_feat)
        raw_probability = float(np.clip(raw[0], 1e-6, 1.0 - 1e-6))
        sensitivity_std = float(np.std(raw[1:], ddof=1)) if raw.size > 2 else 0.0
        probability = float(calibrate_probabilities(np.asarray([raw_probability]), temperature)[0])
        is_candidate = probability >= threshold
        entropy = float(
            -(probability * np.log(max(probability, 1e-9)) + (1.0 - probability) * np.log(max(1.0 - probability, 1e-9)))
            / np.log(2.0)
        )
        z_scores = np.abs(scaled)
        out_of_range = [
            list(metadata.get("feature_names", FEATURE_NAMES))[i]
            for i in np.where(z_scores > 4.0)[0]
        ]

        explanation = None
        if explain:
            explanation = explain_prediction(model, curve, scaled, vector)

        evaluation = _read_json(EVALUATION_REPORT_PATH)
        model_version = metadata.get("model_version", MODEL_VERSION)
        result: dict[str, Any] = {
            "mode": "live",
            "demo": False,
            "is_planet_candidate": bool(is_candidate),
            "label": "Planet candidate" if is_candidate else "False positive",
            "probability_candidate": probability,
            "probability_raw": raw_probability,
            "probability_false_positive": 1.0 - probability,
            "confidence": float(max(probability, 1.0 - probability)),
            "uncertainty": sensitivity_std,
            "uncertainty_method": (
                "Sensitivity indicator: standard deviation of model output over 10 draws of "
                "Gaussian noise (sigma 0.05) in standardised feature space. Not a confidence interval."
            ),
            "entropy": entropy,
            "out_of_range_features": out_of_range,
            "threshold": threshold,
            "temperature": temperature,
            "model_name": metadata.get("model_name", MODEL_NAME),
            "model_version": model_version,
            "input_summary": summary,
            "source_note": (
                f"Live inference from {metadata.get('model_name', MODEL_NAME)} v{model_version} "
                f"on {summary['n_points']:,} cleaned observations. Probability is temperature-calibrated "
                f"(T = {temperature:.3g}) and compared with threshold {threshold:.3f}."
            ),
            "disclaimer": DISCLAIMER,
            "metrics": evaluation,
            "metrics_source": "live" if evaluation else None,
            "bls": bls_summary,
            "features": features,
            "feature_names": list(metadata.get("feature_names", FEATURE_NAMES)),
            "explanation": explanation,
            "created_at": now,
        }
        return result

    # Demo mode. The value is fixed and illustrative; it is NOT computed from the
    # submitted light curve by a model. Preprocessing and features are real.
    demo_probability = 0.87
    return {
        "mode": "demo",
        "demo": True,
        "is_planet_candidate": True,
        "label": "Planet candidate (illustrative sample)",
        "probability_candidate": demo_probability,
        "probability_raw": demo_probability,
        "probability_false_positive": round(1.0 - demo_probability, 4),
        "confidence": demo_probability,
        "uncertainty": None,
        "uncertainty_method": None,
        "entropy": None,
        "out_of_range_features": [],
        "threshold": DEFAULT_THRESHOLD,
        "temperature": 1.0,
        "model_name": f"{MODEL_NAME} (not loaded)",
        "model_version": None,
        "input_summary": summary,
        "source_note": (
            "DEMO MODE: this score is a fixed illustrative sample (87% candidate). "
            "No trained model artifact was used and this is not a prediction from your data. "
            "The extracted features and BLS measurements in this response are real computations."
        ),
        "disclaimer": DISCLAIMER,
        "metrics": DEMO_METRICS,
        "metrics_source": "illustrative",
        "bls": bls_summary,
        "features": features,
        "feature_names": list(FEATURE_NAMES),
        "explanation": None,
        "created_at": now,
    }
