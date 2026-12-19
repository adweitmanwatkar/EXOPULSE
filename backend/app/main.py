"""EXOPULSE FastAPI application entry point."""

from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import __version__
from .config import CORS_ORIGINS
from .routes import analysis, datasets, ml, predictions
from .schemas import HealthResponse
from .services import store

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(
    title="EXOPULSE API",
    description=(
        "AI-powered exoplanet discovery and analysis platform. "
        "Light-curve analysis, live NASA archive queries and a 1D CNN pipeline."
    ),
    version=__version__,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(analysis.router)
app.include_router(predictions.router)
app.include_router(datasets.router)
app.include_router(ml.router)


@app.on_event("startup")
def _startup() -> None:
    store.init_db()


@app.get("/api/health", response_model=HealthResponse, tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "EXOPULSE API", "version": __version__}


@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {
        "name": "EXOPULSE API",
        "version": __version__,
        "docs": "/docs",
        "health": "/api/health",
    }


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)
