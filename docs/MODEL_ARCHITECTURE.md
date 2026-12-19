# EXOPULSE — Hybrid CNN model architecture

Model name: `exopulse-hybrid-cnn`, model version `2.0.0`, framework TensorFlow / Keras.

## 1. Inputs

| Input | Name | Shape | Content |
| --- | --- | --- | --- |
| A | `light_curve` | `(512, 1)` | Phase-folded, normalised light curve. 512 phase bins. Positive = brightness deficit. |
| B | `features` | `(20,)` | Engineered scientific features, standardised with training-split mean and standard deviation, clipped to ±12. |

## 2. Branch A — 1D convolutional encoder

| # | Layer | Detail |
| --- | --- | --- |
| 1 | Input `light_curve` | `512 × 1` |
| 2 | Conv1D | 32 filters, kernel 5, same padding, ReLU, L2 1e-4 |
| 3 | BatchNormalization | momentum 0.99, epsilon 1e-3 (Keras defaults) |
| 4 | MaxPooling1D | pool 2 → 256 steps |
| 5 | Conv1D | 64 filters, kernel 5, same padding, ReLU, L2 1e-4 |
| 6 | BatchNormalization | |
| 7 | MaxPooling1D | pool 2 → 128 steps |
| 8 | Conv1D | 128 filters, kernel 3, same padding, ReLU, L2 1e-4 |
| 9 | BatchNormalization | |
| 10 | GlobalAveragePooling1D | 128-dim curve embedding |
| 11 | Dropout | rate 0.2 |

Convolutions learn local transit morphology: ingress/egress slopes, flat or V-shaped bottoms, depth, dips at other phases and noise texture.

## 3. Branch B — feature encoder

| # | Layer | Detail |
| --- | --- | --- |
| 1 | Input `features` | `20` standardised features |
| 2 | Dense | 64 units, ReLU, L2 1e-4 |
| 3 | BatchNormalization | |
| 4 | Dropout | rate 0.3 |
| 5 | Dense | 32 units, ReLU, L2 1e-4 |
| 6 | BatchNormalization + ReLU | 32-dim feature embedding |

The 20 features are listed in `app/ml/features.py` (`FEATURE_NAMES`) and defined in `docs/MATHEMATICS.md`.

## 4. Fusion head

| # | Layer | Detail |
| --- | --- | --- |
| 1 | Concatenate | curve embedding (128) + feature embedding (32) = 160 |
| 2 | Dense | 48 units, ReLU, L2 1e-4 |
| 3 | Dropout | rate 0.4 |
| 4 | Dense | 24 units, ReLU, L2 1e-4 |
| 5 | Dense | 1 unit, sigmoid → `P(planet candidate)` |

Positive class = `CONFIRMED` planet. `FALSE POSITIVE` is the negative class.

## 5. Training objective and schedule

- Loss: binary cross-entropy with inverse class-frequency weights computed on the training split only.
- Optimiser: Adam, initial learning rate 1e-3.
- Scheduler: `ReduceLROnPlateau` on `val_loss` (factor 0.5, min learning rate 1e-5).
- Early stopping: monitor `val_loss`, patience 10, restore best weights.
- Batch size: 16 (configurable with `--batch-size`).
- Seeds: Python, NumPy and TensorFlow seed 42; `tf.config.experimental.enable_op_determinism()` enabled.
- Training data order: `shuffle=True` with the global seed.

## 6. Inference pipeline

1. Clean and normalise the uploaded or fetched light curve.
2. Detrend with the rolling-median baseline.
3. Run BLS and extract the 20 features.
4. Fold the curve at the BLS period and epoch into 512 bins.
5. Standardise features with `feature_mean` / `feature_scale` from `models/model_metadata.json`.
6. Forward pass through the hybrid model.
7. Temperature-scale the sigmoid output with `temperature` from metadata.
8. Compare the calibrated probability with `threshold` from metadata.
9. Optionally compute Integrated Gradients and gradient saliency.
10. Compute an uncertainty indicator: standard deviation of the output over 10 deterministic Gaussian perturbations (sigma 0.05) in standardised feature space.

No live inference occurs unless both `models/exopulse_hybrid_cnn.keras` and `models/model_metadata.json` load. Otherwise the API returns `mode="demo"` with a fixed illustrative score (`0.87`) and reads real features separately.

## 7. Artifacts

```
models/exopulse_hybrid_cnn.keras     trained Keras model
models/model_metadata.json           feature names, scaler, threshold, temperature, dataset summary, limitations
reports/training_history.json        per-epoch loss, accuracy, precision, recall, ROC-AUC (train and validation), learning rate
reports/evaluation.json              held-out test metrics, curves, calibration, threshold sweep, error analysis, importance
reports/feature_importance.json      permutation feature importance
reports/training_progress.json       live/last epoch progress (used by the dashboard)
reports/archive/                     earlier experiment reports (kept for transparency)
```

## 8. Architecture diagram in the UI

`GET /api/ml/status` and `GET /api/predictions/model` return the `architecture` list, which the AI Engine renders as a vertical layer stack, tagged by branch (curve / feature / fusion).
