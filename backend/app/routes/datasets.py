"""Dataset endpoints: exoplanet archive, methods, Kepler fetch and overview."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query

from ..ml.predict import get_model_status
from ..schemas import (
    DatasetInfo,
    KeplerFetchRequest,
    KeplerFetchResponse,
    MethodsResponse,
    OverviewResponse,
    PlanetPage,
)
from ..services import kepler_service, nasa_service, store

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


@router.get("/exoplanets", response_model=PlanetPage)
def exoplanets(
    search: str = Query(default="", max_length=100),
    method: str = Query(default="", max_length=80),
    year: int | None = Query(default=None, ge=1989, le=2100),
    sort: Literal[
        "newest", "oldest", "name", "radius_desc", "radius_asc", "period_asc", "distance_asc"
    ] = "newest",
    limit: int = Query(default=25, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=500),
) -> dict[str, Any]:
    """Search confirmed exoplanets from the NASA Exoplanet Archive (live, cached)."""
    return nasa_service.search_exoplanets(
        search=search, method=method, year=year, sort=sort, limit=limit, offset=offset
    )


@router.get("/exoplanets/methods", response_model=MethodsResponse)
def methods() -> dict[str, Any]:
    return nasa_service.get_methods()


@router.post("/kepler/fetch", response_model=KeplerFetchResponse)
def fetch_kepler(request: KeplerFetchRequest) -> dict[str, Any]:
    """Download a real Kepler or TESS light curve from MAST. No synthetic fallback."""
    try:
        return kepler_service.fetch_lightcurve(
            target=request.target, mission=request.mission, max_points=request.max_points
        )
    except kepler_service.KeplerUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/overview", response_model=OverviewResponse)
def overview() -> dict[str, Any]:
    """Aggregate verified values for Mission Control, plus clear demo labels."""
    archive = nasa_service.get_archive_summary()
    # Fast file-level check: the overview must not wait for TensorFlow to import.
    model = get_model_status(load_model=False)
    analysis = store.analysis_totals()
    ml_analysis = store.ml_totals()

    datasets = [
        DatasetInfo(
            key="nasa-exoplanet-archive",
            name="NASA Exoplanet Archive",
            kind="Confirmed exoplanets (PSCompPars)",
            status="live" if archive["live"] else "fallback",
            detail=(
                f"{archive['total_planets']:,} confirmed planets indexed."
                if archive["live"]
                else "Archive unreachable. Showing the curated fallback list only."
            ),
            endpoint="/api/datasets/exoplanets",
        ),
        DatasetInfo(
            key="mast-kepler",
            name="NASA MAST · Kepler / TESS",
            kind="Light curves via Lightkurve",
            status="available",
            detail="On-demand real light-curve downloads. Each request talks to MAST; no silent fallback.",
            endpoint="/api/datasets/kepler/fetch",
        ),
        DatasetInfo(
            key="csv-upload",
            name="Analyst CSV uploads",
            kind="Time + brightness light curves",
            status="available",
            detail="Parsed, normalised and detrended on the server. Stored only as summary history.",
            endpoint="/api/analysis/upload",
        ),
        DatasetInfo(
            key="synthetic-sample",
            name="Illustrative sample",
            kind="Synthetic light curve (demo)",
            status="demo",
            detail="Deterministic synthetic signal for showing the lab. Clearly flagged as demo.",
            endpoint="/api/analysis/sample",
        ),
        DatasetInfo(
            key="cnn-training-set",
            name="Labelled CNN training set",
            kind="Planet candidate vs false positive",
            status="not-connected" if not model["trained"] else "live",
            detail=(
                "No labelled training set is bundled. Train on your own labelled CSV/NPZ to enable live inference."
                if not model["trained"]
                else "Labelled data connected. Model is trained and serving live predictions."
            ),
            endpoint="/api/predictions/model",
        ),
    ]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "archive": archive,
        "model": model,
        "analysis": analysis,
        "ml": ml_analysis,
        "datasets": datasets,
    }
