"""API tests: health, analysis, upload, prediction and ML research endpoints."""

from __future__ import annotations

import io

import numpy as np
import pytest


def _csv_bytes(time: np.ndarray, flux: np.ndarray) -> bytes:
    buffer = io.StringIO()
    buffer.write("time,flux\n")
    for t, f in zip(time[::4], flux[::4]):
        buffer.write(f"{t:.5f},{f:.8f}\n")
    return buffer.getvalue().encode("utf-8")


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_sample_analysis_is_flagged_demo(client):
    response = client.get("/api/analysis/sample")
    assert response.status_code == 200
    body = response.json()
    assert body["is_demo"] is True
    assert body["n_observations"] > 1000
    assert len(body["candidates"]) >= 1
    assert body["stats"]["deepest_depth_ppm"] > 5000


def test_json_analysis_validation(client):
    response = client.post("/api/analysis/analyze", json={"time": [1, 2, 3], "flux": [1, 1]})
    assert response.status_code == 422
    short = client.post(
        "/api/analysis/analyze",
        json={"time": list(range(10)), "flux": [1.0] * 10},
    )
    assert short.status_code == 422
    assert "at least" in short.json()["detail"].lower()


def test_csv_upload_analysis(client, sample_curve):
    time, flux = sample_curve
    response = client.post(
        "/api/analysis/upload",
        files={"file": ("real_style.csv", _csv_bytes(time, flux), "text/csv")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "csv-upload"
    assert body["is_demo"] is False
    assert body["n_observations"] > 500
    assert len(body["candidates"]) >= 1


def test_csv_upload_rejects_bad_files(client):
    response = client.post(
        "/api/analysis/upload",
        files={"file": ("notes.pdf", b"hello", "application/pdf")},
    )
    assert response.status_code == 415
    response = client.post(
        "/api/analysis/upload",
        files={"file": ("short.csv", b"time,flux\n1,1\n2,1\n", "text/csv")},
    )
    assert response.status_code == 422


def test_analysis_history(client):
    response = client.get("/api/analysis/history?limit=5")
    assert response.status_code == 200
    assert response.json()["total"] >= 1


def test_model_status_is_honest(client):
    response = client.get("/api/predictions/model")
    assert response.status_code == 200
    body = response.json()
    assert body["mode"] in {"live", "demo"}
    assert body["trained"] == (body["mode"] == "live")
    # Architecture now describes both branches.
    layers = " ".join(layer["layer"] for layer in body["architecture"]).lower()
    assert "light_curve" in layers and "features" in layers
    if not body["trained"]:
        assert "DEMO" in body["notice"]


def test_ml_status_matches_legacy_status(client):
    legacy = client.get("/api/predictions/model").json()
    modern = client.get("/api/ml/status")
    assert modern.status_code == 200
    assert modern.json()["mode"] == legacy["mode"]
    assert modern.json()["trained"] == legacy["trained"]


def test_prediction_json_is_consistent(client, sample_curve):
    time, flux = sample_curve
    response = client.post(
        "/api/predictions/analyze",
        json={"time": time.tolist(), "flux": flux.tolist(), "label": "pytest curve", "explain": False},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["mode"] in {"live", "demo"}
    assert 0.0 <= body["probability_candidate"] <= 1.0
    assert body["probability_candidate"] + body["probability_false_positive"] == pytest.approx(1.0, abs=1e-6)
    assert body["input_summary"]["n_points"] == time.size
    assert body["bls"]["period_days"] == pytest.approx(4.2, rel=0.03)
    assert body["features"]["bls_snr"] > 5
    assert body["threshold"] is not None
    if body["mode"] == "demo":
        assert body["demo"] is True
        assert body["probability_candidate"] == pytest.approx(0.87)
        assert body["metrics_source"] == "illustrative"
    else:
        assert body["demo"] is False
        assert body["metrics_source"] == "live"
        assert body["model_version"]


def test_prediction_rejects_mismatched_arrays(client):
    response = client.post(
        "/api/predictions/analyze", json={"time": [1, 2, 3], "flux": [1.0, 1.0]}
    )
    assert response.status_code == 422


def test_predictions_file_upload(client, sample_curve):
    time, flux = sample_curve
    response = client.post(
        "/api/predictions/analyze-file",
        files={"file": ("curve.csv", _csv_bytes(time, flux), "text/csv")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["input_summary"]["n_points"] > 500
    assert body["mode"] in {"live", "demo"}


def test_ml_predict_and_history(client, sample_curve):
    time, flux = sample_curve
    before = client.get("/api/ml/history?limit=100").json()["total"]
    payload = {
        "time": time[::2].tolist(),
        "flux": flux[::2].tolist(),
        "label": "pytest ml predict",
        "explain": False,
        "source": "pytest",
    }
    response = client.post("/api/ml/predict", json=payload)
    assert response.status_code == 200
    body = response.json()
    assert body["id"]
    assert body["mode"] in {"live", "demo"}
    history = client.get("/api/ml/history?limit=100").json()
    assert history["total"] == before + 1
    latest = history["items"][0]
    assert latest["source"] == "pytest"
    assert latest["mode"] == body["mode"]


def test_ml_upload_includes_classical_and_explanation_when_live(client, sample_curve):
    time, flux = sample_curve
    response = client.post(
        "/api/ml/upload",
        files={"file": ("upload.csv", _csv_bytes(time, flux), "text/csv")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["mode"] in {"live", "demo"}
    assert body["classical"] is not None
    assert body["classical"]["stats"]["n_observations"] > 100
    if body["mode"] == "live":
        explanation = body["explanation"]
        assert explanation is not None
        assert len(explanation["saliency_curve"]) == 512
        assert len(explanation["integrated_gradients_curve"]) == 512
        assert len(explanation["feature_attributions"]) == len(body["feature_names"])
        assert body["uncertainty"] is not None and body["uncertainty"] >= 0
    else:
        assert body["explanation"] is None


def test_ml_metrics_and_model_info(client):
    model_status = client.get("/api/ml/status").json()
    metrics = client.get("/api/ml/metrics")
    assert metrics.status_code == 200
    metrics_body = metrics.json()
    info = client.get("/api/ml/model-info")
    assert info.status_code == 200
    if model_status["trained"]:
        assert metrics_body["available"] is True
        for key in ("accuracy", "precision", "recall", "f1", "roc_auc", "confusion_matrix"):
            assert key in metrics_body["test_metrics"] and key in metrics_body
        assert metrics_body["splits"]["grouped_by"] == "target_id"
        assert metrics_body["test_metrics"]["calibration"]["ece"] is not None
        assert info.json()["available"] is True
        assert len(info.json()["feature_mean"]) == len(info.json()["feature_names"])
    else:
        assert metrics_body["available"] is False
        assert "notice" in metrics_body


def test_ml_training_progress_and_dataset(client):
    progress = client.get("/api/ml/training-progress")
    assert progress.status_code == 200
    dataset = client.get("/api/ml/dataset")
    assert dataset.status_code == 200
    body = dataset.json()
    if body["available"]:
        assert body["label_mapping"]["CONFIRMED"] == 1
        assert body["label_mapping"]["FALSE POSITIVE"] == 0
        assert "CANDIDATE" in body["label_mapping"]
        assert body["preprocessing"]["cnn_input"]


def test_ml_graph_handles_missing_or_returns_valid_graph(client):
    response = client.get("/api/ml/graph?k=4")
    if response.status_code == 404:
        assert "dataset" in response.json()["detail"].lower()
        return
    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["n_nodes"] == len(body["nodes"])
    assert body["summary"]["n_edges"] == len(body["edges"])
    assert all(0.0 <= edge["weight"] <= 1.0 for edge in body["edges"])
    assert "not physical" in body["summary"]["caveat"].lower()


def test_kepler_fetch_validates_input(client):
    response = client.post("/api/datasets/kepler/fetch", json={"target": "x"})
    assert response.status_code == 422
    response = client.post(
        "/api/datasets/kepler/fetch", json={"target": "KIC 1", "mission": "Hubble"}
    )
    assert response.status_code == 422


def test_overview_is_labelled(client):
    response = client.get("/api/datasets/overview")
    assert response.status_code == 200
    body = response.json()
    assert body["archive"]["live"] in {True, False}
    if not body["archive"]["live"]:
        assert body["archive"]["cache"] == "fallback"
    assert body["model"]["mode"] in {"live", "demo"}
    assert any(item["key"] == "cnn-training-set" for item in body["datasets"])
