# EXOPULSE — Training, evaluation and reproducibility

All commands run from `backend/` with the project virtual environment (`../venv/Scripts/python.exe` on Windows, `../venv/bin/python` on Linux/macOS).

## 1. Environment

```bash
# from the project root
./venv/Scripts/python.exe -m pip install -r backend/requirements.txt
cd frontend && npm install
```

`.env` in `backend/` is optional; see `backend/.env.example` for all variables.

## 2. Build the dataset (real Kepler data)

```bash
cd backend
../venv/Scripts/python.exe -m app.ml.dataset --per-class 70 --quarters 3 --workers 8 --seed 42
```

This queries the NASA Exoplanet Archive KOI table, downloads three Kepler quarters per target from MAST (cached in `data/raw/`), extracts features and folds the curves. Re-run with `--skip-download` to rebuild features from cached light curves. See `docs/DATASET.md` for details.

## 3. Train and evaluate

```bash
cd backend
../venv/Scripts/python.exe -m app.ml.train --data data/processed/dataset.npz --epochs 30 --batch-size 16 --seed 42
```

Outputs:

- `models/exopulse_hybrid_cnn.keras`
- `models/model_metadata.json`
- `reports/training_history.json`
- `reports/evaluation.json`
- `reports/feature_importance.json`
- `reports/training_progress.json`

Optional arguments: `--patience`, `--learning-rate`, `--splits` (defaults to `data/splits/splits.json`), `--output`, `--metadata`, `--history`, `--evaluation`. A long-format CSV with columns `target_id, time, flux, label` is also accepted via `--data`. A second experiment can be written elsewhere without overwriting the main artifacts, for example `--output ../backend/reports/archive/experiment.keras`.

Training progress is written after every epoch, so the AI Engine can poll `GET /api/ml/training-progress` while a run is active (status `training`, then `completed`). TensorFlow import takes about 45 seconds on this machine; training itself takes roughly one to two minutes for 140 samples on CPU.

## 4. Evaluation protocol

1. Split targets, not windows: `GroupShuffleSplit` by target ID. 60% fit, 15% validation, 25% test of the target list (train is split 80/20 into fit and validation). Saved in `data/splits/splits.json`; training reuses it if it covers the dataset, otherwise it computes and saves a new one. A hard assertion fails the run if any target appears in two splits.
2. Feature mean and standard deviation come from the fit split only and are saved in model metadata.
3. Class weights are computed from the fit split only.
4. Early stopping, learning-rate reduction, temperature scaling and threshold selection use only the validation split.
5. The test split is scored once with the frozen model, frozen temperature and frozen threshold. Training and validation metrics are reported separately.

## 5. Reading the evaluation report

`reports/evaluation.json` contains:

- `splits`: sample and target counts per split, class counts, test target IDs, grouping column.
- `decision`: default threshold (0.5), validation-optimised threshold, temperature, selection rule.
- `train_metrics`, `validation_metrics`: metrics at the chosen threshold.
- `test_metrics`: accuracy, balanced accuracy, precision, recall, specificity, F1, ROC-AUC, PR-AUC, confusion matrix `[[TN, FP], [FN, TP]]`, ROC points, PR points, threshold sweep, calibration bins / ECE / MCE / Brier, false positives and false negatives with target IDs and probabilities, and metrics at the default 0.5 threshold.
- `feature_importance`: permutation importance on the test split (mean and standard deviation of the score drop).
- `dataset`: sample counts, imbalance ratio, class weights used.
- `history_summary`: epochs run, best epoch, final losses.

Earlier runs are archived in `reports/archive/` and kept for transparency.

## 6. Reproducibility checklist

- Seeds: `--seed 42` sets Python, NumPy and TensorFlow random seeds; global op determinism is requested. Small floating-point differences can still occur across hardware and TF versions.
- Data: `data/processed/dataset.npz` plus `data/splits/splits.json` fully determine training inputs.
- Model + metadata together determine inference: `feature_names`, `feature_mean`, `feature_scale`, `threshold`, `temperature`.
- To verify reload and repeated inference:

```bash
cd backend
../venv/Scripts/python.exe - <<'EOF'
from app.ml import predict
from app.routes.analysis import synthetic_sample
s = synthetic_sample()
a = predict.predict(s["time"], s["flux"], explain=False)
b = predict.predict(s["time"], s["flux"], explain=False)
print(a["mode"], a["model_version"], a["probability_candidate"], b["probability_candidate"])
assert a["mode"] == "live"
assert abs(a["probability_candidate"] - b["probability_candidate"]) < 1e-9
EOF
```

## 7. Tests

```bash
cd backend
../venv/Scripts/python.exe -m pytest tests -q
```

Tests cover cleaning, CSV parsing, detrending, features, folding, grouped splits, graph helpers, NASA archive caching/fallback/retries, all analysis endpoints, demo/live honesty, ML endpoints, CSV uploads, overview and validation errors. The first API test that loads a trained model also imports TensorFlow (~45 s).

## 8. Running the app

```bash
# terminal 1 (backend)
cd backend
../venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# terminal 2 (frontend)
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173`. API docs: `http://127.0.0.1:8000/docs`. The first live status or prediction request after backend start takes about 45–60 seconds while TensorFlow imports; later requests are cached in memory.
