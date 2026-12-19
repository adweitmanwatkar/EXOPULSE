"""Tests for preprocessing, scientific features, dataset splitting and graph tools."""

from __future__ import annotations

import numpy as np
import pytest

from app.ml import graph as graph_module
from app.services import nasa_service
from app.ml.dataset import make_splits
from app.ml.features import FEATURE_NAMES, extract_features, fold_lightcurve
from app.ml.preprocessing import (
    PreprocessingError,
    clean_series,
    parse_csv_bytes,
    prepare_curve,
    to_cnn_input,
)


def test_clean_series_deduplicates_and_normalises():
    # 40 valid points, one duplicate timestamp and one NaN row.
    base = np.arange(40, dtype=float)
    t = np.concatenate([base, [1.0], [np.nan]])
    f = np.full(42, 100.0)
    f[0] = 99.0
    f[40] = 104.0
    f[41] = 50.0
    f[3] = 90.0
    time, flux, dropped = clean_series(t, f)
    assert dropped == 1
    assert np.all(np.diff(time) > 0)
    assert time.size == 40
    assert np.isclose(np.median(flux), 1.0)
    # Duplicate t=1.0 collapses to the median flux (102), then divides by the
    # overall median (100), so the normalised value is 1.02.
    assert np.isclose(flux[1], 1.02)


def test_clean_series_rejects_short_or_invalid_input():
    with pytest.raises(PreprocessingError):
        clean_series([1, 2, 3], [1, 1, 1])
    with pytest.raises(PreprocessingError):
        clean_series([1, 2], [1, 1])
    with pytest.raises(PreprocessingError):
        clean_series([1.0] * 40, [0.0] * 40)


def test_parse_csv_aliases_and_errors():
    csv = b"time_days,flux_norm\n1.0,1.001\n2.0,0.999\n3.0,1.0\n"
    t, f, used = parse_csv_bytes(csv)
    assert used == "time_days / flux_norm"
    assert t.tolist() == [1.0, 2.0, 3.0]

    generic = b"a,b\n0.1,500.2\n0.2,499.8\n"
    t2, f2, _ = parse_csv_bytes(generic)
    assert f2[0] == pytest.approx(500.2)

    with pytest.raises(PreprocessingError):
        parse_csv_bytes(b"   \n")
    with pytest.raises(PreprocessingError):
        parse_csv_bytes(b"time,flux\n1,2\n", max_rows=0)


def test_detrend_removes_slow_trend_and_keeps_transit(sample_curve):
    time, flux = sample_curve
    prepared = prepare_curve(time, flux)
    assert prepared.time.size == time.size
    assert abs(np.median(prepared.processed) - 1.0) < 1e-6
    # Slow 23 d sinusoid should be mostly removed while deep transits survive.
    assert np.std(prepared.processed) < np.std(prepared.original)
    assert prepared.processed.min() < 1.0 - 0.003


def test_to_cnn_input_shape_and_range(sample_curve):
    prepared = prepare_curve(*sample_curve)
    curve = to_cnn_input(prepared.processed)
    assert curve.shape == (512, 1)
    assert np.isfinite(curve).all()
    assert np.abs(curve).max() <= 8.0


def test_feature_extraction_recovers_period_and_transit_shape(sample_curve):
    prepared = prepare_curve(*sample_curve)
    result = extract_features(prepared)
    values = result.values
    assert list(values.keys()) == FEATURE_NAMES
    assert np.isfinite(result.vector).all()
    assert result.period_days == pytest.approx(4.2, rel=0.02)
    assert values["bls_snr"] > 20
    assert values["transit_depth_ppm"] > 3000
    assert values["n_transit_events"] >= 5
    assert 0.6 < values["flat_bottom_ratio"] <= 1.05
    assert values["secondary_depth_ratio"] > 0.0
    assert values["detrended_noise_ppm"] > 0


def test_fold_lightcurve_shape_and_sign(sample_curve):
    prepared = prepare_curve(*sample_curve)
    result = extract_features(prepared)
    folded = fold_lightcurve(prepared, result.period_days, result.t0, result.duration_days)
    assert folded.shape == (512, 1)
    assert folded.dtype == np.float32
    assert np.isfinite(folded).all()
    # Transit is a positive deficit near the centre bin.
    centre = np.abs(np.arange(512) - 256) < 20
    assert folded[centre].mean() > folded.mean()


def test_cnn_input_is_deterministic(sample_curve):
    prepared = prepare_curve(*sample_curve)
    a = to_cnn_input(prepared.processed)
    b = to_cnn_input(prepared.processed)
    assert np.array_equal(a, b)


def test_group_splits_have_no_target_leakage():
    groups = np.asarray([f"KIC{i:09d}" for i in range(60) for _ in range(3)])
    y = np.asarray([i % 2 for i in range(60) for _ in range(3)])
    splits = make_splits(groups, y, seed=42)
    sets = {name: set(splits[name]) for name in ("train", "validation", "test")}
    assert not (sets["train"] & sets["test"])
    assert not (sets["train"] & sets["validation"])
    assert not (sets["validation"] & sets["test"])
    assert len(sets["train"] | sets["validation"] | sets["test"]) == 60
    assert len(sets["test"]) > 0 and len(sets["validation"]) > 0


def test_label_propagation_and_modularity_on_blocks():
    edges = [(0, 1, 1.0), (1, 2, 1.0), (0, 2, 1.0), (3, 4, 1.0), (4, 5, 1.0), (3, 5, 1.0)]
    communities = graph_module._label_propagation(6, edges)
    assert len(set(communities[:3])) == 1
    assert len(set(communities[3:])) == 1
    assert communities[0] != communities[3]
    assert graph_module._modularity(6, edges, communities) > 0.4


def test_nasa_service_uses_retries_post_and_cache(monkeypatch):
    calls: list[str] = []
    nasa_service._cache.clear()

    def fake_query(adql: str):
        calls.append(adql)
        if adql.startswith("select count(*)"):
            return [{"n": 2}]
        return [
            {
                "pl_name": f"Test-{i} b",
                "hostname": f"Test-{i}",
                "discoverymethod": "Transit",
                "pl_orbper": 3.0,
                "pl_rade": 1.5,
                "disc_year": 2020,
                "sy_dist": 100.0,
            }
            for i in range(2)
        ]

    monkeypatch.setattr(nasa_service, "_query", fake_query)
    first = nasa_service.search_exoplanets(search="Test", limit=5)
    assert first["live"] is True
    assert first["cache"] == "miss"
    assert first["total"] == 2
    assert len(calls) == 2
    second = nasa_service.search_exoplanets(search="Test", limit=5)
    assert second["cache"] == "hit"
    assert len(calls) == 2


def test_nasa_service_fallback_is_labelled(monkeypatch):
    nasa_service._cache.clear()

    def failing_query(adql: str):
        raise nasa_service.ArchiveUnavailable("simulated outage")

    monkeypatch.setattr(nasa_service, "_query", failing_query)
    page = nasa_service.search_exoplanets(search="TRAPPIST", limit=5)
    assert page["live"] is False
    assert page["cache"] == "fallback"
    assert page["source"] == "curated-fallback"
    assert page["warning"]
    assert all(item["source"] == "curated-fallback" for item in page["items"])
    methods = nasa_service.get_methods()
    assert methods["live"] is False and methods["cache"] == "fallback"


def test_query_reports_failure_after_retries(monkeypatch):
    class FailingSession:
        def post(self, *args, **kwargs):
            raise nasa_service.requests.ConnectionError("offline")

    monkeypatch.setattr(nasa_service, "_session", FailingSession())
    monkeypatch.setattr(nasa_service, "NASA_RETRIES", 1)
    monkeypatch.setattr(nasa_service.time, "sleep", lambda _: None)
    with pytest.raises(nasa_service.ArchiveUnavailable):
        nasa_service._query("select 1", retries=1)
