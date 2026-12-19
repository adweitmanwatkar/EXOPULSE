"""SQLite storage for analysis history and aggregate dashboard counters."""

from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager
from typing import Any, Iterator

from ..config import DATA_DIR, DB_PATH

_init_lock = threading.Lock()
_initialised = False


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    global _initialised
    with _init_lock:
        if _initialised:
            return
        with _connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    name TEXT NOT NULL,
                    source TEXT NOT NULL,
                    is_demo INTEGER NOT NULL DEFAULT 0,
                    n_observations INTEGER NOT NULL,
                    n_candidates INTEGER NOT NULL,
                    deepest_depth_ppm REAL,
                    ai_mode TEXT,
                    ai_label TEXT,
                    ai_confidence REAL,
                    duration_ms REAL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_analyses_created ON analyses (created_at DESC)"
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS ml_analyses (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    name TEXT NOT NULL,
                    source TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    model_version TEXT,
                    label TEXT,
                    probability_candidate REAL,
                    is_planet_candidate INTEGER,
                    threshold REAL,
                    uncertainty REAL,
                    bls_period_days REAL,
                    bls_snr REAL,
                    n_points INTEGER,
                    duration_ms REAL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_ml_analyses_created ON ml_analyses (created_at DESC)"
            )
        _initialised = True


def save_analysis(record: dict[str, Any]) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO analyses
                (id, created_at, name, source, is_demo, n_observations, n_candidates,
                 deepest_depth_ppm, ai_mode, ai_label, ai_confidence, duration_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record["id"],
                record["created_at"],
                record["name"],
                record["source"],
                1 if record.get("is_demo") else 0,
                int(record["n_observations"]),
                int(record["n_candidates"]),
                record.get("deepest_depth_ppm"),
                record.get("ai_mode"),
                record.get("ai_label"),
                record.get("ai_confidence"),
                record.get("duration_ms"),
            ),
        )


def _row_to_item(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "name": row["name"],
        "source": row["source"],
        "is_demo": bool(row["is_demo"]),
        "n_observations": row["n_observations"],
        "n_candidates": row["n_candidates"],
        "deepest_depth_ppm": row["deepest_depth_ppm"],
        "ai_mode": row["ai_mode"],
        "ai_label": row["ai_label"],
        "ai_confidence": row["ai_confidence"],
        "duration_ms": row["duration_ms"],
    }


def recent_analyses(limit: int = 10) -> tuple[list[dict[str, Any]], int]:
    init_db()
    limit = max(1, min(limit, 50))
    with _connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS n FROM analyses").fetchone()["n"]
        rows = conn.execute(
            "SELECT * FROM analyses ORDER BY created_at DESC, rowid DESC LIMIT ?", (limit,)
        ).fetchall()
    return [_row_to_item(row) for row in rows], int(total)


def save_ml_analysis(record: dict[str, Any]) -> None:
    """Store one ML prediction summary so the research dashboard can list it."""
    init_db()
    with _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO ml_analyses
                (id, created_at, name, source, mode, model_version, label,
                 probability_candidate, is_planet_candidate, threshold, uncertainty,
                 bls_period_days, bls_snr, n_points, duration_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record["id"],
                record["created_at"],
                record["name"],
                record["source"],
                record["mode"],
                record.get("model_version"),
                record.get("label"),
                record.get("probability_candidate"),
                None
                if record.get("is_planet_candidate") is None
                else (1 if record.get("is_planet_candidate") else 0),
                record.get("threshold"),
                record.get("uncertainty"),
                record.get("bls_period_days"),
                record.get("bls_snr"),
                record.get("n_points"),
                record.get("duration_ms"),
            ),
        )


def _ml_row_to_item(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "name": row["name"],
        "source": row["source"],
        "mode": row["mode"],
        "model_version": row["model_version"],
        "label": row["label"],
        "probability_candidate": row["probability_candidate"],
        "is_planet_candidate": None
        if row["is_planet_candidate"] is None
        else bool(row["is_planet_candidate"]),
        "threshold": row["threshold"],
        "uncertainty": row["uncertainty"],
        "bls_period_days": row["bls_period_days"],
        "bls_snr": row["bls_snr"],
        "n_points": row["n_points"],
        "duration_ms": row["duration_ms"],
    }


def recent_ml_analyses(limit: int = 20) -> tuple[list[dict[str, Any]], int]:
    init_db()
    limit = max(1, min(limit, 100))
    with _connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS n FROM ml_analyses").fetchone()["n"]
        rows = conn.execute(
            "SELECT * FROM ml_analyses ORDER BY created_at DESC, rowid DESC LIMIT ?", (limit,)
        ).fetchall()
    return [_ml_row_to_item(row) for row in rows], int(total)


def ml_totals() -> dict[str, Any]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            """
            SELECT COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN is_planet_candidate = 1 THEN 1 ELSE 0 END), 0) AS candidates,
                   COALESCE(SUM(CASE WHEN mode = 'live' THEN 1 ELSE 0 END), 0) AS live_runs,
                   COALESCE(SUM(CASE WHEN mode = 'demo' THEN 1 ELSE 0 END), 0) AS demo_runs,
                   MAX(created_at) AS last_run
            FROM ml_analyses
            """
        ).fetchone()
    return {
        "total_runs": int(row["total"]),
        "candidate_runs": int(row["candidates"]),
        "live_runs": int(row["live_runs"]),
        "demo_runs": int(row["demo_runs"]),
        "last_run": row["last_run"],
    }


def analysis_totals() -> dict[str, Any]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            """
            SELECT COUNT(*) AS total_runs,
                   COALESCE(SUM(n_observations), 0) AS total_observations,
                   COALESCE(SUM(n_candidates), 0) AS total_candidates,
                   COALESCE(SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END), 0) AS demo_runs,
                   MAX(created_at) AS last_run
            FROM analyses
            """
        ).fetchone()
    return {
        "total_runs": int(row["total_runs"]),
        "total_observations": int(row["total_observations"]),
        "total_candidates": int(row["total_candidates"]),
        "demo_runs": int(row["demo_runs"]),
        "last_run": row["last_run"],
    }
