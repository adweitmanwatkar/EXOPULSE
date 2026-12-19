"""Shared pytest fixtures. History is written to a temporary SQLite database."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import numpy as np
import pytest

_TMP = Path(tempfile.mkdtemp(prefix="exopulse-tests-"))
os.environ["EXOPULSE_DB_PATH"] = str(_TMP / "test_history.db")


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client


def synthetic_curve(
    *,
    period: float = 4.2,
    depth: float = 0.006,
    epoch: float = 1.3,
    noise: float = 3e-4,
    days: float = 80.0,
    cadence: float = 0.02,
    seed: int = 11,
    with_secondary: bool = True,
) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    time = np.arange(0.0, days, cadence)
    flux = 1.0 + 0.0008 * np.sin(2 * np.pi * time / 23.0) + rng.normal(0.0, noise, time.size)
    phase = ((time - epoch + period / 2.0) % period) - period / 2.0
    half = 0.085
    ingress = 0.02
    shape = np.clip((half - np.abs(phase)) / ingress, 0.0, 1.0)
    flux -= depth * np.minimum(shape, 1.0)
    if with_secondary:
        secondary = ((time - epoch - period / 2.0 + period / 2.0) % period) - period / 2.0
        flux -= depth * 0.05 * np.clip((half - np.abs(secondary)) / ingress, 0.0, 1.0)
    return time, flux


@pytest.fixture(scope="session")
def sample_curve():
    return synthetic_curve()
