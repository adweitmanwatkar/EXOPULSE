# EXOPULSE — Limitations and responsible use

## Scientific limitations

1. **Not a discovery tool.** The model separates transit-like signals that resemble labelled Kepler planets from signals that resemble catalogue false positives. A high probability is a statistical similarity score, not a confirmed planet.
2. **Small, filtered dataset.** The training set is built from a few dozen to a few hundred Kepler long-cadence targets with strong catalogue signals (`koi_model_snr >= 15`, `koi_depth >= 100 ppm`, periods 0.5–15 days). Metrics have wide uncertainty and do not transfer automatically to faint stars, long-period planets, small planets or TESS data.
3. **Class definition is catalogue-driven.** Negative labels are KOI `FALSE POSITIVE` targets, mostly eclipsing binaries and blends. Other false-positive mechanisms (starspots, instrumental systematics, centroid offsets) are under-represented.
4. **No `CANDIDATE` labels.** Candidates are excluded to keep supervision clean, which also removes many small, hard planets.
5. **Label noise.** Catalogue dispositions can change. A target is labelled by its catalogue disposition, not by inspecting its light curve.
6. **Kepler long cadence only.** 30-minute sampling smears short transits; three quarters limit the number of observed transits for longer periods.
7. **Detrending trade-off.** The rolling-median window preserves short transits but can attenuate long-duration dips and can alter transit shape slightly.
8. **BLS grid limits.** Period resolution, harmonic aliases and the fixed set of trial durations can miss shallow or long-period signals. A missed BLS signal produces weak or misleading features.
9. **Feature leakage check.** Catalogue period, depth and disposal flags are never input to the model. Features are computed only from the light curve. However, the target selection uses catalogue thresholds, so the evaluation describes this selected population, not all Kepler stars.
10. **Calibration and threshold.** Temperature and threshold come from a small validation split. Calibration is approximate and may drift on new data.
11. **Uncertainty indicators are heuristic.** Entropy, perturbation sensitivity and feature range checks do not form a calibrated confidence interval.
12. **Explanations are not causes.** Integrated Gradients and saliency describe how the network used inputs. They do not prove a physical mechanism.
13. **Graph module is descriptive.** Similarity edges and label-propagation communities are an exploratory tool. They are not physical associations and not evidence for a planet. No Graph Neural Network is implemented because the dataset is too small to validate one honestly.
14. **TESS is not evaluated.** TESS light curves can be fetched, but no labelled TESS evaluation set is included.

## Engineering limitations

- The backend loads TensorFlow lazily. The first live model request after startup takes about 45–60 seconds; later requests use the cached model.
- Model inference runs feature extraction (BLS + Lomb-Scargle) per request: a few seconds on CPU.
- Model artifacts are tied to the Keras/TensorFlow version used for training. Re-train after upgrading if loading fails.
- Live NASA Exoplanet Archive queries depend on external network availability. When the archive fails, the UI shows the curated fallback list with a clear warning; it never passes fallback rows as live data.
- The curated fallback list is a small static snapshot for display only.
- Lightkurve downloads have no hard timeout inside the library; the UI request allows 180 seconds and reports failures explicitly.
- History is stored in a local SQLite file (`backend/data/exopulse.db`) without user accounts.
- The in-memory archive cache is per backend process and lasts 10 minutes.

## Responsible-use checklist before trusting a score

1. Check `/api/ml/status`: `mode` must be `live` and `trained=true`.
2. Inspect `bls`, `features`, `out_of_range_features` and the similarity graph.
3. Look at the source light curve in the Light Curve Lab and compare classical dips with the model score.
4. Review the confusion matrix, false-positive/false-negative lists and calibration in the evaluation report.
5. Never describe a model output as a confirmed or newly discovered planet. Use follow-up photometry, spectroscopy and radial-velocity measurements for confirmation.
