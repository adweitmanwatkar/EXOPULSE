"""Legacy AI detection endpoints kept for the existing UI.

These delegate to the same hybrid-model predictor as /api/ml. When no trained
artifact is loaded they return clearly labelled DEMO MODE output.
"""

from __future__ import annotations

import time
import uuid

from fastapi import APIRouter, File, HTTPException, UploadFile

from ..config import MAX_UPLOAD_ROWS
from ..ml import predict as predictor
from ..ml.preprocessing import PreprocessingError, parse_csv_bytes
from ..schemas import ModelStatus, PredictionRequest, PredictionResult
from ..services import store

router = APIRouter(prefix="/api/predictions", tags=["predictions"])


def _record(result: dict, *, name: str, source: str, started: float) -> dict:
    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
    result_id = uuid.uuid4().hex[:12]
    bls = result.get("bls") or {}
    result["id"] = result_id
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
    except Exception:  # noqa: BLE001
        pass
    return result


@router.get("/model", response_model=ModelStatus)
def model_status() -> dict:
    """Report whether a trained artifact exists. Never claims live if it is not."""
    return predictor.get_model_status()


@router.post("/analyze", response_model=PredictionResult)
def analyze(request: PredictionRequest) -> dict:
    """Classify a light curve. Returns clearly labelled illustrative output in demo mode."""
    if len(request.time) != len(request.flux):
        raise HTTPException(status_code=422, detail="time and flux must have the same length.")
    started = time.perf_counter()
    try:
        result = predictor.predict(
            request.time, request.flux, label=request.label, explain=request.explain
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _record(result, name=request.label, source="api", started=started)


@router.post("/analyze-file", response_model=PredictionResult)
async def analyze_file(file: UploadFile = File(...)) -> dict:
    """Classify a light curve from an uploaded CSV using the same pipeline as training."""
    filename = file.filename or "upload.csv"
    if not filename.lower().endswith((".csv", ".txt", ".tsv")):
        raise HTTPException(status_code=415, detail="Upload a .csv file with time and flux columns.")
    raw = await file.read()
    if len(raw) > 40 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is larger than 40 MB.")
    started = time.perf_counter()
    try:
        time_values, flux_values, _ = parse_csv_bytes(raw, MAX_UPLOAD_ROWS)
        result = predictor.predict(time_values, flux_values, label=filename, explain=True)
    except (PreprocessingError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _record(result, name=filename, source="csv-upload", started=started)
