"""Environment-driven configuration for the EXOPULSE API."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")


def _path(env_name: str, default: Path) -> Path:
    raw = os.getenv(env_name)
    if not raw:
        return default
    candidate = Path(raw)
    return candidate if candidate.is_absolute() else (BACKEND_DIR / candidate).resolve()


def _int(env_name: str, default: int) -> int:
    try:
        return int(os.getenv(env_name, str(default)))
    except ValueError:
        return default


DATA_DIR = _path("EXOPULSE_DATA_DIR", BACKEND_DIR / "data")
MODELS_DIR = _path("EXOPULSE_MODELS_DIR", BACKEND_DIR / "models")
REPORTS_DIR = _path("EXOPULSE_REPORTS_DIR", BACKEND_DIR / "reports")

MODEL_PATH = _path("EXOPULSE_MODEL_PATH", MODELS_DIR / "exopulse_hybrid_cnn.keras")
MODEL_METADATA_PATH = _path("EXOPULSE_MODEL_METADATA_PATH", MODELS_DIR / "model_metadata.json")
TRAINING_HISTORY_PATH = _path(
    "EXOPULSE_TRAINING_HISTORY_PATH", REPORTS_DIR / "training_history.json"
)
TRAINING_PROGRESS_PATH = _path(
    "EXOPULSE_TRAINING_PROGRESS_PATH", REPORTS_DIR / "training_progress.json"
)
EVALUATION_REPORT_PATH = _path("EXOPULSE_EVALUATION_REPORT_PATH", REPORTS_DIR / "evaluation.json")
FEATURE_IMPORTANCE_PATH = _path("EXOPULSE_FEATURE_IMPORTANCE_PATH", REPORTS_DIR / "feature_importance.json")

# Where the selected, labelled and processed dataset lives.
RAW_DATA_DIR = DATA_DIR / "raw"
PROCESSED_DATA_DIR = DATA_DIR / "processed"
METADATA_DIR = DATA_DIR / "metadata"
SPLITS_DIR = DATA_DIR / "splits"
DATASET_PATH = PROCESSED_DATA_DIR / "dataset.npz"
SPLITS_PATH = SPLITS_DIR / "splits.json"
DATASET_METADATA_PATH = METADATA_DIR / "dataset_metadata.json"

# Backwards-compatible alias: evaluation metrics are the legacy metrics file.
METRICS_PATH = EVALUATION_REPORT_PATH
DB_PATH = _path("EXOPULSE_DB_PATH", DATA_DIR / "exopulse.db")

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "EXOPULSE_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

NASA_TAP_URL = os.getenv(
    "NASA_TAP_URL", "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
)
NASA_TIMEOUT_SECONDS = _int("NASA_TIMEOUT_SECONDS", 20)
NASA_CONNECT_TIMEOUT_SECONDS = _int("NASA_CONNECT_TIMEOUT_SECONDS", 6)
NASA_RETRIES = _int("NASA_RETRIES", 2)
NASA_CACHE_TTL_SECONDS = _int("NASA_CACHE_TTL_SECONDS", 600)
MAX_UPLOAD_ROWS = _int("EXOPULSE_MAX_UPLOAD_ROWS", 200_000)
