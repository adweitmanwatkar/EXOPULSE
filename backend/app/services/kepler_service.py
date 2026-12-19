"""Fetch real Kepler/TESS light curves from NASA's MAST archive via Lightkurve."""

from __future__ import annotations

import logging
from typing import Any

import numpy as np

logger = logging.getLogger("exopulse.kepler")


class KeplerUnavailable(RuntimeError):
    """Raised when a real light curve cannot be fetched from MAST."""


def fetch_lightcurve(target: str, mission: str = "Kepler", max_points: int = 3000) -> dict[str, Any]:
    """Download the first matching light curve and return cleaned time/flux arrays.

    This performs a real network request to MAST. Failures are raised as
    KeplerUnavailable; callers must not substitute synthetic data silently.
    """
    target = target.strip()
    if not target:
        raise KeplerUnavailable("Enter a target name or Kepler ID.")
    if mission not in {"Kepler", "TESS"}:
        raise KeplerUnavailable("Mission must be Kepler or TESS.")
    try:
        import lightkurve as lk
    except Exception as exc:  # pragma: no cover - depends on local install
        raise KeplerUnavailable(f"Lightkurve is not available: {exc}") from exc

    try:
        search = lk.search_lightcurve(target, mission=mission)
    except Exception as exc:
        raise KeplerUnavailable(f"MAST search failed for '{target}': {exc}") from exc
    if search is None or len(search) == 0:
        raise KeplerUnavailable(
            f"No {mission} light curves found for '{target}'. Try a bright, well-observed target such as Kepler-90 or KIC 8462852."
        )

    try:
        product = search[0]
        lc = product.download()
    except Exception as exc:
        raise KeplerUnavailable(f"MAST download failed: {exc}") from exc
    if lc is None:
        raise KeplerUnavailable("MAST returned no light-curve product.")

    try:
        lc = lc.remove_nans().normalize()
        time = np.asarray(lc.time.value, dtype=float)
        flux = np.asarray(lc.flux.value, dtype=float)
    except Exception as exc:
        raise KeplerUnavailable(f"Could not read the downloaded light curve: {exc}") from exc

    mask = np.isfinite(time) & np.isfinite(flux)
    time, flux = time[mask], flux[mask]
    if time.size < 30:
        raise KeplerUnavailable("The downloaded light curve has too few valid points.")
    order = np.argsort(time, kind="mergesort")
    time, flux = time[order], flux[order]

    original_count = int(time.size)
    if time.size > max_points:
        stride = int(np.ceil(time.size / max_points))
        time, flux = time[::stride], flux[::stride]

    label = getattr(product, "target_name", None) or target
    mission_label = getattr(product, "mission", None) or mission
    return {
        "target": str(label).strip(),
        "mission": str(mission_label).strip(),
        "source": "mast-lightkurve",
        "time": [float(v) for v in time],
        "flux": [float(v) for v in flux],
        "time_unit": "days (mission time system)",
        "flux_unit": "normalized",
        "n_observations": int(time.size),
        "message": (
            f"Downloaded a real {mission} light curve for {label} from MAST "
            f"({original_count:,} valid points, showing {time.size:,} after uniform downsampling)."
        ),
    }
