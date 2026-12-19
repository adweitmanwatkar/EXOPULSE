"""Research ML endpoints (/api/ml): predict, analyze, upload, status, metrics, history, model info."""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from ..config import (
    DATASET_METADATA_PATH,
    EVALUATION_REPORT_PATH,
    FEATURE_IMPORTANCE_PATH,
    MAX_UPLOAD_ROWS,
    TRAINING_HISTORY_PATH,
    TRAINING_PROGRESS_PATH,
)
from ..ml import graph as graph_module
from ..ml import predict as predictor
from ..ml.preprocessing import PreprocessingError, parse_csv_bytes, prepare_analysis
from ..schemas import (
    MLHistoryItem,
    MLHistoryResponse,
    MLPredictRequest,
    ModelStatus,
)
from ..services import store

router = APIRouter(prefix="/api/ml", tags=["machine learning"])


def _read_json(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if isinstance(payload, dict) else None


def _save_history(result: dict[str, Any], *, name: str, source: str, started: float) -> dict[str, Any]:
    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
    result_id = uuid.uuid4().hex[:12]
    bls = result.get("bls") or {}
    result["id"] = result_id
    result["duration_ms"] = duration_ms
    try:
        store.save_ml_analysis(
            {
                "id": result_id,
                "created_at": result["created_at"],
                "name": name[:160],
                "source": source[:40],
                "mode": result["mode"],
                "model_version": result.get("model_version"),
                "label": result["label"],
                "probability_candidate": result["probability_candidate"],
                "is_planet_candidate": result["is_planet_candidate"],
                "threshold": result.get("threshold"),
                "uncertainty": result.get("uncertainty"),
                "bls_period_days": bls.get("period_days"),
                "bls_snr": bls.get("bls_snr"),
                "n_points": (result.get("input_summary") or {}).get("n_points"),
                "duration_ms": duration_ms,
            }
        )
    except Exception:  # noqa: BLE001 - history failure must not hide a prediction
        pass
    return result


def _classical_summary(time_values: list[float], flux_values: list[float]) -> dict[str, Any] | None:
    """Classical dip scan on the same curve. Not AI and not a discovery."""
    try:
        analysis = prepare_analysis(time_values, flux_values, max_points=4000)
    except Exception:  # noqa: BLE001
        return None
    return {
        "stats": analysis["stats"],
        "candidates": analysis["candidates"],
        "note": (
            "Classical threshold-based dip detection. It is not an AI prediction and not a "
            "planet confirmation; it is shown next to the model output for comparison."
        ),
    }


def _run_prediction(
    time_values: list[float],
    flux_values: list[float],
    *,
    label: str,
    source: str,
    explain: bool,
    include_classical: bool,
) -> dict[str, Any]:
    if len(time_values) != len(flux_values):
        raise HTTPException(status_code=422, detail="time and flux must have the same length.")
    if len(time_values) == 0:
        raise HTTPException(status_code=422, detail="time and flux must not be empty.")
    if len(time_values) > MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail="Light curve exceeds the configured row limit.")
    started = time.perf_counter()
    try:
        result = predictor.predict(time_values, flux_values, label=label, explain=explain)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if include_classical:
        result["classical"] = _classical_summary(time_values, flux_values)
    return _save_history(result, name=label, source=source, started=started)


@router.get("/status", response_model=ModelStatus)
def ml_status() -> dict[str, Any]:
    """True artifact state. Returns DEMO MODE explicitly when no model is loaded."""
    return predictor.get_model_status()


@router.get("/model-info")
def ml_model_info() -> dict[str, Any]:
    """Model metadata: features, scaler, threshold, temperature, dataset and splits."""
    return predictor.get_model_info()


@router.get("/metrics")
def ml_metrics() -> dict[str, Any]:
    """Held-out evaluation report, or an explicit unavailable response."""
    report = _read_json(EVALUATION_REPORT_PATH)
    if report is None:
        return {
            "available": False,
            "notice": (
                "No evaluation report exists. Train the model with "
                "`python -m app.ml.train --data data/processed/dataset.npz` to generate one."
            ),
            "demo_metrics": predictor.DEMO_METRICS,
            "demo_notice": "Demo metrics are illustrative placeholders, not a trained model result.",
        }
    feature_importance = _read_json(FEATURE_IMPORTANCE_PATH)
    return {
        "available": True,
        **report,
        "feature_importance_detail": feature_importance,
    }


@router.get("/history", response_model=MLHistoryResponse)
def ml_history(limit: int = Query(default=20, ge=1, le=100)) -> dict[str, Any]:
    """Recent ML predictions stored in SQLite. Demo and live runs are labelled."""
    items, total = store.recent_ml_analyses(limit=limit)
    return {"items": [MLHistoryItem(**item) for item in items], "total": total}


@router.get("/training-progress")
def ml_training_progress() -> dict[str, Any]:
    """Epoch-by-epoch progress written during training, plus the completed history."""
    history = _read_json(TRAINING_HISTORY_PATH)
    progress = _read_json(TRAINING_PROGRESS_PATH)
    if history is None and progress is None:
        return {
            "available": False,
            "notice": "No training history yet. Run `python -m app.ml.train` to create it.",
        }
    return {
        "available": True,
        "training": history,
        "progress": progress,
        "status": (progress or {}).get("status", "unknown"),
    }


@router.get("/dataset")
def ml_dataset() -> dict[str, Any]:
    """Dataset metadata produced by the Kepler downloader/preprocessor."""
    metadata = _read_json(DATASET_METADATA_PATH)
    if metadata is None:
        return {
            "available": False,
            "notice": (
                "No processed dataset found. Run "
                "`python -m app.ml.dataset --per-class 35 --quarters 3` in backend/."
            ),
        }
    label_mapping = {
        "CONFIRMED": 1,
        "FALSE POSITIVE": 0,
        "CANDIDATE": "excluded from labels",
        **metadata.get("label_mapping", {}),
    }
    return {"available": True, **metadata, "label_mapping": label_mapping}


@router.get("/graph")
def ml_graph(k: int = Query(default=5, ge=1, le=12)) -> dict[str, Any]:
    """Candidate similarity graph with connected components and communities."""
    try:
        return graph_module.build_graph(k=k)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/predict")
def ml_predict(request: MLPredictRequest) -> dict[str, Any]:
    """Classify one light curve (JSON arrays). Saves the run to ML history."""
    return _run_prediction(
        request.time,
        request.flux,
        label=request.label,
        source=request.source,
        explain=request.explain,
        include_classical=False,
    )


@router.post("/analyze")
def ml_analyze(request: MLPredictRequest) -> dict[str, Any]:
    """Classification plus Integrated Gradients explanation and classical dip summary."""
    return _run_prediction(
        request.time,
        request.flux,
        label=request.label,
        source=request.source,
        explain=True,
        include_classical=True,
    )


@router.post("/upload")
async def ml_upload(file: UploadFile = File(...)) -> dict[str, Any]:
    """Upload a CSV light curve, run the exact training preprocessing, classify and explain."""
    filename = file.filename or "upload.csv"
    if not filename.lower().endswith((".csv", ".txt", ".tsv")):
        raise HTTPException(status_code=415, detail="Upload a .csv file with time and flux columns.")
    raw = await file.read()
    if len(raw) > 40 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is larger than 40 MB.")
    started = time.perf_counter()
    try:
        time_values, flux_values, _ = parse_csv_bytes(raw, MAX_UPLOAD_ROWS)
    except PreprocessingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    display_name = filename.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    try:
        result = predictor.predict(time_values, flux_values, label=display_name, explain=True)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    result["classical"] = _classical_summary(time_values, flux_values)
    result["filename"] = display_name
    return _save_history(result, name=display_name, source="csv-upload", started=started)
