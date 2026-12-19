# EXOPULSE — AI Exoplanet Research Platform

EXOPULSE is a research dashboard for transit-like light curves. It combines a
FastAPI backend, a React + Three.js frontend, and a reproducible Python machine
learning pipeline. The pipeline downloads real Kepler light curves from NASA
MAST, labels them with the NASA Exoplanet Archive KOI table, and trains a
hybrid model that separates **CONFIRMED planet hosts** from **FALSE POSITIVE
hosts**. The model does not confirm planets. It ranks how closely a signal
resembles labelled examples.

## Project structure

```
exoplanet/
├── backend/
│   ├── app/
│   │   ├── ml/                  # scientific pipeline
│   │   │   ├── preprocessing.py # clean, detrend, CSV parsing
│   │   │   ├── features.py      # BLS, Lomb-Scargle, 20 features, folding
│   │   │   ├── dataset.py       # KOI labels, MAST FITS, target-grouped splits
│   │   │   ├── model.py         # hybrid CNN + feature MLP
│   │   │   ├── train.py         # training, calibration, evaluation report
│   │   │   ├── explain.py       # gradient saliency + Integrated Gradients
│   │   │   ├── graph.py         # kNN similarity graph, communities
│   │   │   └── predict.py       # inference, uncertainty, demo fallback
│   │   ├── routes/              # analysis, predictions, ml, datasets
│   │   ├── services/            # NASA TAP client, MAST, SQLite store
│   │   ├── config.py / main.py / schemas.py
│   ├── tests/                   # pytest: scientific pipeline + API
│   ├── data/                    # raw curves, processed NPZ, metadata, splits
│   ├── models/                  # trained Keras model + metadata JSON
│   ├── reports/                 # evaluation, history, feature importance
│   │   └── archive/             # earlier training runs (kept for comparison)
│   └── requirements.txt
├── frontend/                    # React, TypeScript, Vite, Three.js, Plotly
│   └── src/
│       ├── pages/               # Landing, Observatory, Light Curve Lab,
│       │                        # AI Engine, Discovery Center, Mission Control
│       ├── components/research/ # ResearchDashboard.tsx
│       ├── lib/api.ts, types/index.ts
├── docs/
│   ├── DATASET.md
│   ├── MODEL_ARCHITECTURE.md
│   ├── MATHEMATICS.md
│   ├── TRAINING_AND_EVALUATION.md
│   ├── API.md
│   └── LIMITATIONS.md
└── README.md
```

## Install and run

Requirements: Python 3.13, Node.js 18+.

```bash
# Backend (from the project root)
python -m venv venv
venv/Scripts/pip install -r backend/requirements.txt      # Windows
# source venv/bin/activate && pip install -r backend/requirements.txt  # Linux/macOS
cd backend
../venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend (second terminal, from the project root)
cd frontend
npm install
npm run dev            # http://127.0.0.1:5173
npm run build          # typecheck + production bundle
```

The first request that needs TensorFlow takes about 45–60 seconds while the
library imports. Later requests are fast.

## Reproduce the model

```bash
cd backend
# 1. Build the dataset (NASA Exoplanet Archive KOI labels + MAST Kepler FITS)
../venv/Scripts/python.exe -m app.ml.dataset --per-class 70 --quarters 3 --workers 8
# 2. Train, calibrate and evaluate
../venv/Scripts/python.exe -m app.ml.train --data data/processed/dataset.npz --epochs 30 --batch-size 16
# 3. Tests (31 tests)
../venv/Scripts/python.exe -m pytest tests -q
```

Downloads are cached in `backend/data/raw/lightcurves/`, so a rerun with
`--skip-download` reuses them. Training writes the model, metadata, evaluation
report, training history and permutation importance to `backend/models/` and
`backend/reports/`.

## Dataset

- Source: NASA Exoplanet Archive `cumulative` KOI table and NASA MAST Kepler
  long-cadence FITS files (`PDCSAP_FLUX`, quality == 0).
- Labels: `CONFIRMED` = 1, `FALSE POSITIVE` = 0. `CANDIDATE` entries and host
  stars with mixed dispositions are excluded. Labels are at target-star level.
- Selection: 0.5 ≤ period ≤ 15 days, model S/N ≥ 15, depth ≥ 100 ppm,
  deterministic balanced sample, seed 42.
- Latest build: 140 targets requested, 139 usable (70 confirmed, 69 false
  positive), 3 Kepler quarters per target, 0 skipped.
- Splits: grouped by `kepid`, saved in `backend/data/splits/splits.json`
  94 train / 17 validation / 28 test targets. No star appears in two splits.
- Preprocessing: drop non-finite rows, median-normalise, two-pass rolling-median
  detrend, BLS period search, phase-fold to 512 bins, 20 engineered features.
  Details: [docs/DATASET.md](docs/DATASET.md).

## Model

`exopulse-hybrid-cnn` v2.0.0 (TensorFlow / Keras):

- Branch A (curve): Conv1D 32 → 64 → 128 with BatchNorm, MaxPool, global
  average pooling and dropout on the 512-bin folded curve.
- Branch B (features): Dense 64 → 32 with BatchNorm and dropout on the 20
  standardised features.
- Fusion: Dense 48 → 24 → sigmoid, L2 regularisation, class weights, Adam
  1e-3, early stopping, seed 42.
- Threshold (0.21) is chosen on validation F1. Temperature (0.525) is fitted
  on validation log-loss. Both are frozen before the test split is scored.
- Uncertainty: sensitivity to Gaussian feature noise (10 draws, σ = 0.05),
  prediction entropy, and out-of-range feature flags. It is not a confidence
  interval.
- Explainability: gradient saliency and Integrated Gradients (32 steps) for
  the curve and for each feature.
- Graph module: k-nearest-neighbour cosine similarity graph on 7 standardised
  log-features, connected components, weighted label propagation communities,
  Newman modularity and a deterministic spring layout. No GNN is used.

Details: [docs/MODEL_ARCHITECTURE.md](docs/MODEL_ARCHITECTURE.md),
[docs/MATHEMATICS.md](docs/MATHEMATICS.md).

## Results (run 2, 139 targets)

Held-out test split, n = 28 (15 false positives, 13 confirmed planets),
threshold 0.21, temperature 0.525:

| Metric | Value |
| --- | --- |
| Accuracy | 0.786 |
| Balanced accuracy | 0.795 |
| Precision | 0.706 |
| Recall | 0.923 |
| F1 | 0.800 |
| ROC-AUC | 0.754 |
| PR-AUC | 0.619 |
| Confusion matrix | TN 10, FP 5, FN 1, TP 12 |
| ECE (test) | 0.280 |
| Brier (test) | 0.239 |

Validation split (n = 17): accuracy 0.941, F1 0.957, ROC-AUC 0.970.

At the default 0.5 threshold the same model gives accuracy 0.643 and F1 0.545
(recall 0.462). The validation-tuned threshold raises recall and F1 on this
small validation set, but it is a choice fitted on only 17 targets and it
should be re-checked on more data.

Permutation importance on the test split ranks V-shape score (`shape_v`),
Lomb-Scargle power (`ls_power`), BLS depth (`bls_depth_ppm`), BLS S/N
(`bls_snr`) and transit event count (`n_transit_events`) highest. Importances
are small and noisy (largest mean drop in ROC-AUC is 0.017 ± 0.014).

Earlier run (run 1, 70 targets) is kept in `backend/reports/archive/`:
test ROC-AUC 0.633, F1 0.700, recall 1.0, accuracy 0.571 (n = 14). The
139-target run is the active model in `backend/models/`.

## Application features

- **Observatory**: 3D planet field and live archive cards.
- **Light Curve Lab**: real MAST light-curve fetch (Kepler/TESS via
  Lightkurve), upload or illustrative sample; detrending, BLS, candidate list.
- **AI Engine**: live hybrid model status, prediction, calibrated probability,
  uncertainty, BLS summary, feature table, held-out metrics, and the research
  dashboard: training curves, ROC, precision-recall, confusion matrix,
  calibration, threshold sweep, error analysis, feature importance, candidate
  similarity graph, curve and feature attributions, and "THE MATHEMATICS
  BEHIND THE DISCOVERY".
- **Discovery Center**: NASA Exoplanet Archive search with pagination, filters
  and source/cache badges (live, cached, fallback).
- **Mission Control**: archive totals, analysis totals, model evaluation,
  history, dataset lineage.
- **NASA archive client**: POST TAP queries, timeouts, retries with backoff,
  in-memory cache, and a clearly labelled curated fallback. No silent synthetic
  data. Demo mode is explicit when no model is loaded.

API endpoints are listed in [docs/API.md](docs/API.md).

## Final report

### A. Implemented and tested

- Preprocessing, detrending, BLS and phase folding; 20 scientific features.
- KOI-based labelled dataset builder with MAST download cache, target-grouped
  splits and leakage guard (139-target dataset built and used for training).
- Hybrid CNN model, training with class weights, early stopping, validation
  threshold and temperature, held-out evaluation with ROC, PR, calibration,
  threshold sweep, error analysis and permutation importance (run produced
  actual metrics above).
- Explainability (saliency, Integrated Gradients, feature attributions) and
  uncertainty (feature-noise sensitivity, entropy, out-of-range flags).
- Graph module: kNN similarity graph, components, communities, modularity,
  layout (139 nodes, 365 edges at k = 4, 23 communities, modularity 0.700).
- FastAPI `/api/ml/*` endpoints, legacy prediction endpoints updated, SQLite
  history for ML runs, NASA client retries/cache/fallback, CSV upload and MAST
  fetch validated.
- Frontend research dashboard, live/demo badges, cache badges; TypeScript
  check and production build pass.
- 31 pytest tests pass (pipeline + API), including fallback, cache, split
  leakage, feature recovery, upload validation, live explanation shape.
- Docs: DATASET, MODEL_ARCHITECTURE, MATHEMATICS, TRAINING_AND_EVALUATION,
  API, LIMITATIONS.

### B. Implemented but not fully tested

- Live browser behaviour on every screen size was checked with headless
  screenshots for the AI Engine, Discovery Center and Mission Control
  (desktop) and mobile AI Engine/Discovery; interactive upload flows in the
  browser were only exercised through API tests, not by clicking the UI.
- Graph visualisation and attribution panels render in the dashboard, but
  their exported numbers were only checked against API output, not by hand.
- Training progress endpoint was tested for shape, not watched live during a
  training run in the final build.

### C. Awaiting real dataset

Nothing is blocked on data for the current pipeline. A larger labelled sample
(more than 139 targets, ideally several hundred) is needed to reduce metric
uncertainty, and mass/radius truth tables would be needed for any physical
parameter regression. TESS light curves are supported by the fetch endpoint
but are not in the training set.

### D. Successfully trained and evaluated

- Run 2 (active): 139 targets, 94/17/28 split, 30 epochs (best epoch 29),
  held-out test accuracy 0.786, F1 0.800, ROC-AUC 0.754, PR-AUC 0.619,
  recall 0.923, precision 0.706. Artifacts in `backend/models/` and
  `backend/reports/`.
- Run 1 (archived): 70 targets, test ROC-AUC 0.633, F1 0.700. Files in
  `backend/reports/archive/run_70_targets_*.json`.

### E. Remaining scientific limitations

- Small test set (n = 28): every metric has wide uncertainty; ECE 0.280 shows
  the probabilities are not well calibrated on test even after temperature
  scaling.
- Labels describe the target star at catalogue level, not individual transit
  events. A star with a known false positive elsewhere can be labelled planet.
- False positives are dominated by eclipsing binaries flagged in the KOI
  table. The model may not generalise to instrumental or stellar-activity
  false positives.
- Threshold and temperature are tuned on a 17-target validation split.
- No uncertainty calibration or MC dropout; the uncertainty score is a local
  sensitivity measure only.
- Graph edges mean similar engineered features, not physical association. No
  GNN is used.
- The model ranks similarity to labelled data. It does not confirm planets,
  estimate physical parameters, or replace vetting.
- Detrending, BLS search range (0.4–30 d) and the 0.5–15 d label selection
  bound what signals the model can see.

See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for the full list.
