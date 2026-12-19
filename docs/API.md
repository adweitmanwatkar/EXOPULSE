# EXOPULSE — API documentation

Base URL: `http://127.0.0.1:8000`. Interactive docs: `/docs` (OpenAPI). CORS allows the Vite dev origins by default (`EXOPULSE_CORS_ORIGINS`).

Data honesty rules in every response:

- NASA archive pages carry `live` (true/false), `cache` (`hit` | `miss` | `fallback`) and `source` (`nasa-exoplanet-archive` | `curated-fallback`).
- ML responses carry `mode` (`live` | `demo`), `demo`, `model_version`, `threshold` and `metrics_source` (`live` | `illustrative` | null).
- `mode="demo"` means no trained artifact is loaded; `probability_candidate` is then a fixed illustrative value (0.87), never a model output. Preprocessing, BLS, features and input summary are still computed from the supplied data.

## System

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | `{status, service, version}` |
| GET | `/` | Service index and links |

## Light-curve analysis (classical, not AI)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/analysis/sample` | Deterministic synthetic sample (92 days, 6.42-day period). `is_demo=true`. Saves an analysis history row. |
| POST | `/api/analysis/analyze` | JSON `{name?, source?, is_demo?, time[], flux[], time_unit?, notes?}`. Cleans, normalises, detrends, scans for dips. `time` and `flux` must have equal length. |
| POST | `/api/analysis/upload` | Multipart `file` (.csv/.txt/.tsv, ≤ 40 MB). Detects time/flux columns from common aliases (time, BKJD, BTJD, flux, brightness, pdcsap_flux, …). Returns `is_demo=false`. Saves analysis history. |
| GET | `/api/analysis/history?limit=10` | Recent classical-analysis summaries. |

Candidate detection uses a robust-sigma threshold and contiguous dip grouping. It is classical signal processing, not an AI prediction and not a confirmation. Errors: 415 unsupported file type, 413 file too large, 422 invalid data.

## Archive and MAST

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/datasets/exoplanets` | Query params: `search`, `method`, `year`, `sort` (`newest`, `oldest`, `name`, `radius_desc`, `radius_asc`, `period_asc`, `distance_asc`), `limit` 1–50, `offset` 0–500. Live NASA PSCompPars TAP query, 10-minute in-memory cache. `cache=hit|miss`; on failure returns curated fallback rows with `live=false`, `cache=fallback` and a warning. |
| GET | `/api/datasets/exoplanets/methods` | Discovery method counts, same cache/fallback flags. |
| POST | `/api/datasets/kepler/fetch` | JSON `{target, mission: "Kepler"|"TESS", max_points: 200–6000}`. Real MAST download through Lightkurve; errors return HTTP 502 with a clear message. No synthetic fallback. |
| GET | `/api/datasets/overview` | Aggregated archive summary, model state (fast file-level check), classical and ML counters, dataset cards. |

TAP queries use POST form data with connect timeout (default 6 s), read timeout (default 20 s) and 2 retries with backoff. Count and page queries run in parallel.

## Legacy AI endpoints (used by the existing UI)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/predictions/model` | Model status (same data as `/api/ml/status`). Verifies the real TensorFlow load. |
| POST | `/api/predictions/analyze` | JSON `{time[], flux[], label?, explain?}` → prediction, features, BLS summary, explanation (live only), evaluation summary. |
| POST | `/api/predictions/analyze-file` | Multipart CSV → same prediction flow. |

## Research ML API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/ml/status` | `trained`, `mode`, `name`, `model_version`, `artifact_exists`, `metadata_exists`, architecture layers (tagged by branch), input shapes, feature names, threshold, temperature, evaluation metrics, demo metrics, notice, training requirements. |
| GET | `/api/ml/model-info` | Full `models/model_metadata.json`: preprocessing, feature definitions, scaler, threshold/temperature, dataset and split summary, limitations. `available=false` when missing. |
| GET | `/api/ml/metrics` | `reports/evaluation.json` with `available=true`, plus `feature_importance_detail`. When unavailable returns `available=false`, a notice and clearly labelled demo placeholders. |
| GET | `/api/ml/history?limit=20` | Recent ML runs from SQLite: mode, model version, label, probability, threshold, uncertainty, BLS period/S/N, duration. |
| GET | `/api/ml/training-progress` | `reports/training_progress.json` (live epoch entries) and `reports/training_history.json`. Poll while `status="training"`. |
| GET | `/api/ml/dataset` | Dataset metadata from `data/metadata/dataset_metadata.json`. |
| GET | `/api/ml/graph?k=5` | Candidate similarity graph: nodes with layout coordinates, label, community, component, features; weighted edges; component/community counts; modularity; caveat. 404 if the dataset is missing. |
| POST | `/api/ml/predict` | JSON `{time[], flux[], label?, explain=true, source?}`. Runs training-identical preprocessing, feature extraction, hybrid inference (or explicit demo), optional Integrated Gradients, saves history. |
| POST | `/api/ml/analyze` | Same as `/predict`, always with explanation, plus `classical` dip summary and history. |
| POST | `/api/ml/upload` | Multipart CSV. Same as `/analyze`, with `filename` in the response and history. |

### Prediction response (live)

```json
{
  "id": "a1b2c3d4e5f6",
  "mode": "live",
  "demo": false,
  "is_planet_candidate": true,
  "label": "Planet candidate",
  "probability_candidate": 0.81,
  "probability_raw": 0.78,
  "probability_false_positive": 0.19,
  "confidence": 0.81,
  "uncertainty": 0.012,
  "uncertainty_method": "Sensitivity indicator: ...",
  "entropy": 0.70,
  "out_of_range_features": [],
  "threshold": 0.45,
  "temperature": 1.8,
  "model_name": "exopulse-hybrid-cnn",
  "model_version": "2.0.0",
  "threshold_used": 0.45,
  "input_summary": {"n_points": 2208, "cadence_days": 0.0417, "time_span_days": 92.0, "noise_ppm": 380.0},
  "source_note": "Live inference from ...",
  "disclaimer": "An AI classification is a statistical signal, not a scientific discovery. ...",
  "bls": {"period_days": 6.42, "t0_days": 2.15, "duration_hours": 3.4, "bls_snr": 42.1, "n_transit_events": 14},
  "features": {"bls_period_days": 6.42, "...": 0.0},
  "feature_names": ["bls_period_days", "..."],
  "explanation": {
    "method": "Integrated Gradients (32 steps, zero baseline) and gradient saliency",
    "saliency_curve": [512 values],
    "integrated_gradients_curve": [512 values],
    "feature_attributions": [
      {"name": "odd_even_sigma", "label": "Odd/even mismatch", "unit": "sigma", "value": 1.2, "attribution": 0.31, "attribution_normalized": 0.8}
    ],
    "note": "Attributions describe how the network used the light curve and features. ..."
  },
  "created_at": "2026-12-19T12:00:00+00:00",
  "duration_ms": 4210.5
}
```

In demo mode `mode="demo"`, `demo=true`, `probability_candidate=0.87`, `metrics_source="illustrative"`, `metrics` holds placeholder values labelled illustrative, `model_version=null` and `explanation=null`. `bls` and `features` remain real computed values.

## Error codes

| Code | Meaning |
| --- | --- |
| 404 | Resource or dataset missing (for example graph before dataset build) |
| 413 | File or array exceeds limits (40 MB upload, row limit) |
| 415 | Unsupported upload extension |
| 422 | Validation or preprocessing error (length mismatch, too few valid points, invalid values) |
| 502 | MAST fetch failed (no silent synthetic fallback) |
