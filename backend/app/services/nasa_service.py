"""Live access to the NASA Exoplanet Archive TAP service.

Design rules:
  * Every live request has a connect timeout, a read timeout and retries with
    exponential backoff. TAP queries are sent as POST form data, because the
    archive gateway sometimes rejects long GET query strings.
  * Successful responses are cached in memory for NASA_CACHE_TTL_SECONDS and
    carry `cache="hit"` or `cache="miss"` so clients can tell them apart.
  * If the archive cannot be reached, callers receive curated rows flagged with
    `source="curated-fallback"`, `live=False` and `cache="fallback"`. A failure is
    never presented as live NASA data and never replaced with generated rows.
"""

from __future__ import annotations

import concurrent.futures
import logging
import threading
import time
from typing import Any, Callable
from urllib.parse import urlencode

import requests

from ..config import (
    NASA_CACHE_TTL_SECONDS,
    NASA_CONNECT_TIMEOUT_SECONDS,
    NASA_RETRIES,
    NASA_TAP_URL,
    NASA_TIMEOUT_SECONDS,
)
from .fallback_data import SOURCE as FALLBACK_SOURCE, fallback_planets

logger = logging.getLogger("exopulse.nasa")

ARCHIVE_NAME = "NASA Exoplanet Archive"
ARCHIVE_TABLE = "pscomppars"
_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = threading.Lock()
_session = requests.Session()

FIELDS = [
    "pl_name",
    "hostname",
    "discoverymethod",
    "pl_orbper",
    "pl_rade",
    "disc_year",
    "disc_facility",
    "sy_dist",
    "pl_eqt",
    "st_teff",
    "pl_bmasse",
    "pl_orbsmax",
]

SORT_SQL = {
    "newest": "disc_year desc nulls last, pl_name asc",
    "oldest": "disc_year asc nulls last, pl_name asc",
    "name": "pl_name asc",
    "radius_desc": "pl_rade desc nulls last, pl_name asc",
    "radius_asc": "pl_rade asc nulls last, pl_name asc",
    "period_asc": "pl_orbper asc nulls last, pl_name asc",
    "distance_asc": "sy_dist asc nulls last, pl_name asc",
}


class ArchiveUnavailable(RuntimeError):
    """Raised when the NASA TAP service does not return a usable table."""


def _cache_get(key: str) -> Any | None:
    with _cache_lock:
        entry = _cache.get(key)
        if entry and entry[0] > time.monotonic():
            return entry[1]
        if entry:
            _cache.pop(key, None)
    return None


def _cache_set(key: str, value: Any) -> None:
    with _cache_lock:
        _cache[key] = (time.monotonic() + NASA_CACHE_TTL_SECONDS, value)


def _escape(value: str) -> str:
    return value.replace("'", "''")


def _query(adql: str, retries: int | None = None) -> list[dict[str, Any]]:
    """Run one ADQL query with timeout and retry. Raises ArchiveUnavailable."""
    attempts = max(1, (NASA_RETRIES if retries is None else retries) + 1)
    last_error = "unknown error"
    for attempt in range(attempts):
        started = time.perf_counter()
        try:
            response = _session.post(
                NASA_TAP_URL,
                data={"query": adql, "format": "json"},
                timeout=(NASA_CONNECT_TIMEOUT_SECONDS, NASA_TIMEOUT_SECONDS),
                headers={"User-Agent": "EXOPULSE/1.0 (research observatory UI)"},
            )
            response.raise_for_status()
            text = response.text.lstrip()
            if not text.startswith("["):
                raise ValueError("NASA TAP returned a non-JSON response")
            rows = response.json()
            if not isinstance(rows, list):
                raise ValueError("NASA TAP returned an unexpected payload")
            logger.info(
                "NASA TAP query ok: %d rows in %.2fs (attempt %d)",
                len(rows),
                time.perf_counter() - started,
                attempt + 1,
            )
            return rows
        except requests.RequestException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            last_error = f"request failed (HTTP {status})" if status else f"request failed ({type(exc).__name__})"
            logger.warning("NASA TAP attempt %d/%d failed: %s", attempt + 1, attempts, exc)
        except ValueError as exc:
            last_error = str(exc)
            logger.warning("NASA TAP attempt %d/%d returned bad data: %s", attempt + 1, attempts, exc)
        if attempt < attempts - 1:
            time.sleep(0.6 * (2 ** attempt))
    raise ArchiveUnavailable(f"NASA TAP request failed after {attempts} attempts: {last_error}")


def _cached(key: str, loader: Callable[[], Any]) -> tuple[Any, str]:
    """Return (value, cache_status) where cache_status is 'hit' or 'miss'."""
    hit = _cache_get(key)
    if hit is not None:
        return hit, "hit"
    value = loader()
    _cache_set(key, value)
    return value, "miss"


def _with_cache(payload: dict[str, Any], cache_status: str) -> dict[str, Any]:
    result = dict(payload)
    result["cache"] = cache_status
    return result


def _to_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _to_int(value: Any) -> int | None:
    number = _to_float(value)
    return int(number) if number is not None else None


def _map_planet(row: dict[str, Any], source: str = "nasa-exoplanet-archive") -> dict[str, Any]:
    name = str(row.get("pl_name") or "Unnamed world")
    return {
        "id": name.lower().replace(" ", "-"),
        "name": name,
        "host": row.get("hostname"),
        "method": row.get("discoverymethod"),
        "period_days": _to_float(row.get("pl_orbper")),
        "radius_earth": _to_float(row.get("pl_rade")),
        "discovery_year": _to_int(row.get("disc_year")),
        "facility": row.get("disc_facility"),
        "distance_pc": _to_float(row.get("sy_dist")),
        "equilibrium_temp_k": _to_float(row.get("pl_eqt")),
        "stellar_temp_k": _to_float(row.get("st_teff")),
        "mass_earth": _to_float(row.get("pl_bmasse")),
        "semi_major_axis_au": _to_float(row.get("pl_orbsmax")),
        "source": source,
    }


def _build_filters(search: str, method: str, year: int | None) -> list[str]:
    clauses = ["pl_name is not null"]
    query = search.strip()
    if query:
        safe = _escape(query.lower())
        clauses.append(
            f"(lower(pl_name) like '%{safe}%' or lower(hostname) like '%{safe}%')"
        )
    if method.strip():
        clauses.append(f"discoverymethod = '{_escape(method.strip())}'")
    if year:
        try:
            clauses.append(f"disc_year = {int(year)}")
        except (TypeError, ValueError):
            pass
    return clauses


def _fallback_page(
    search: str,
    method: str,
    year: int | None,
    sort: str,
    limit: int,
    offset: int,
    warning: str,
) -> dict[str, Any]:
    rows = [_map_planet(item, FALLBACK_SOURCE) for item in fallback_planets()]
    if search.strip():
        needle = search.strip().lower()
        rows = [
            r
            for r in rows
            if needle in (r["name"] or "").lower() or needle in (r["host"] or "").lower()
        ]
    if method.strip():
        rows = [r for r in rows if r["method"] == method]
    if year:
        rows = [r for r in rows if r["discovery_year"] == year]

    reverse = sort in {"newest", "radius_desc"}
    if sort == "name":
        rows.sort(key=lambda r: r["name"] or "")
    elif sort == "oldest":
        rows.sort(key=lambda r: (r["discovery_year"] is None, r["discovery_year"] or 0))
    elif sort == "radius_asc":
        rows.sort(key=lambda r: (r["radius_earth"] is None, r["radius_earth"] or 0))
    elif sort == "period_asc":
        rows.sort(key=lambda r: (r["period_days"] is None, r["period_days"] or 0))
    elif sort == "distance_asc":
        rows.sort(key=lambda r: (r["distance_pc"] is None, r["distance_pc"] or 0))
    else:
        rows.sort(
            key=lambda r: (r["discovery_year"] or 0, r["name"] or ""), reverse=reverse
        )
    total = len(rows)
    return {
        "items": rows[offset : offset + limit],
        "total": total,
        "limit": limit,
        "offset": offset,
        "live": False,
        "source": FALLBACK_SOURCE,
        "archive": ARCHIVE_NAME,
        "cache": "fallback",
        "warning": warning,
    }


def search_exoplanets(
    search: str = "",
    method: str = "",
    year: int | None = None,
    sort: str = "newest",
    limit: int = 25,
    offset: int = 0,
) -> dict[str, Any]:
    """Return a filtered, sorted page of confirmed planets from NASA's archive."""
    limit = max(1, min(limit, 50))
    offset = max(0, min(offset, 500))
    sort_key = sort if sort in SORT_SQL else "newest"
    clauses = _build_filters(search, method, year)
    where_sql = " and ".join(clauses)
    order_sql = SORT_SQL[sort_key]
    top_n = offset + limit
    cache_key = f"search:{search}:{method}:{year}:{sort_key}:{top_n}:{limit}"

    def load() -> dict[str, Any]:
        fields_sql = ", ".join(FIELDS)
        count_sql = f"select count(*) as n from {ARCHIVE_TABLE} where {where_sql}"
        rows_sql = (
            f"select top {top_n} {fields_sql} from {ARCHIVE_TABLE} "
            f"where {where_sql} order by {order_sql}"
        )
        # Count and page fetch are independent; run them together to halve latency.
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            count_future = pool.submit(_query, count_sql)
            rows_future = pool.submit(_query, rows_sql)
            count_rows = count_future.result()
            rows = rows_future.result()
        total = int(count_rows[0].get("n", 0)) if count_rows else 0
        page_rows = rows[offset : offset + limit]
        return {
            "items": [_map_planet(row) for row in page_rows],
            "total": total,
            "limit": limit,
            "offset": offset,
            "live": True,
            "source": "nasa-exoplanet-archive",
            "archive": ARCHIVE_NAME,
            "warning": None,
        }

    try:
        payload, cache_status = _cached(cache_key, load)
        return _with_cache(payload, cache_status)
    except ArchiveUnavailable as exc:
        logger.warning("NASA archive unavailable, using curated fallback: %s", exc)
        warning = (
            "The NASA Exoplanet Archive is unreachable right now. "
            "Showing a small curated fallback list, not live archive data."
        )
        return _fallback_page(search, method, year, sort_key, limit, offset, warning)


def get_methods() -> dict[str, Any]:
    cache_key = "methods"

    def load() -> dict[str, Any]:
        rows = _query(
            "select discoverymethod, count(*) as n from pscomppars "
            "where discoverymethod is not null group by discoverymethod "
            "order by n desc"
        )
        items = [
            {"method": row.get("discoverymethod"), "count": int(row.get("n", 0))}
            for row in rows
        ]
        return {"items": items, "live": True, "warning": None}

    try:
        payload, cache_status = _cached(cache_key, load)
        return _with_cache(payload, cache_status)
    except ArchiveUnavailable as exc:
        logger.warning("NASA methods unavailable, using fallback methods: %s", exc)
        counts: dict[str, int] = {}
        for planet in fallback_planets():
            method = planet.get("method") or "Unknown"
            counts[method] = counts.get(method, 0) + 1
        items = [
            {"method": key, "count": value}
            for key, value in sorted(counts.items(), key=lambda kv: -kv[1])
        ]
        return {
            "items": items,
            "live": False,
            "cache": "fallback",
            "warning": "NASA archive unreachable; method counts come from the curated fallback list.",
        }


def get_archive_summary() -> dict[str, Any]:
    """Return live archive totals, falling back to labelled estimates on failure."""
    cache_key = "summary"

    def load() -> dict[str, Any]:
        total_rows = _query("select count(*) as n from pscomppars where pl_name is not null")
        method_rows = _query(
            "select discoverymethod, count(*) as n from pscomppars "
            "where discoverymethod is not null group by discoverymethod"
        )
        total = int(total_rows[0].get("n", 0)) if total_rows else 0
        methods = sorted(method_rows, key=lambda r: -int(r.get("n", 0)))
        return {
            "total_planets": total,
            "total_methods": len(methods),
            "top_methods": [
                {"method": r.get("discoverymethod"), "count": int(r.get("n", 0))}
                for r in methods[:6]
            ],
            "live": True,
            "source": "nasa-exoplanet-archive",
            "archive": ARCHIVE_NAME,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "warning": None,
        }

    try:
        payload, cache_status = _cached(cache_key, load)
        return _with_cache(payload, cache_status)
    except ArchiveUnavailable as exc:
        logger.warning("NASA summary unavailable, using fallback estimate: %s", exc)
        fallback = fallback_planets()
        counts: dict[str, int] = {}
        for planet in fallback:
            key = planet.get("method") or "Unknown"
            counts[key] = counts.get(key, 0) + 1
        top = sorted(counts.items(), key=lambda kv: -kv[1])[:6]
        return {
            "total_planets": len(fallback),
            "total_methods": len(counts),
            "top_methods": [{"method": k, "count": v} for k, v in top],
            "live": False,
            "source": FALLBACK_SOURCE,
            "cache": "fallback",
            "archive": ARCHIVE_NAME,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "warning": "NASA archive unreachable; totals describe the curated fallback list only.",
        }
