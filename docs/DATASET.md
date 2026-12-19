# EXOPULSE — Dataset documentation

## 1. Sources

| Purpose | Source | Access |
| --- | --- | --- |
| Target-level labels | NASA Exoplanet Archive, `cumulative` KOI table | TAP `sync` endpoint, POST `query` + `format=json` |
| Light curves | NASA MAST Kepler long-cadence FITS files (`PDCSAP_FLUX`) | `https://archive.stsci.edu/missions/kepler/lightcurves/<first 4 of KIC>/<KIC>/` |
| Interactive fetch | MAST via Lightkurve | `POST /api/datasets/kepler/fetch` |
| TESS (external check) | MAST via Lightkurve (`mission="TESS"`) | `POST /api/datasets/kepler/fetch` with `mission="TESS"` |

No synthetic light curve is used in the training pipeline. The synthetic sample in the Light Curve Lab is generated for UI demonstration only and is always labelled as demo data.

## 2. Label mapping

| KOI disposition | Label | Use |
| --- | --- | --- |
| `CONFIRMED` | `1` (planet candidate) | Supervised training and evaluation |
| `FALSE POSITIVE` | `0` (false positive, mostly eclipsing binaries) | Supervised training and evaluation |
| `CANDIDATE` | none | Excluded from supervised training |
| Host star with mixed dispositions (for example one confirmed planet and one false positive) | none | Excluded, because the target label would be ambiguous |

Labels are **target-level** (per KIC star), not per dip or per window. One star can host several KOIs; when all its KOIs share the same disposition, the KOI with the highest `koi_model_snr` is kept for the catalogue record. The label is the star's catalogue disposition, not the label of an individual dip.

Selection applies deterministic, documented filters before sampling so that only signals strong enough to be recoverable in three quarters are requested:

- `0.5 <= koi_period <= 15` days
- `koi_model_snr >= 15`
- `koi_depth >= 100` ppm
- non-null `koi_time0bk` and `koi_duration`
- deterministic seeded sample, balanced between the two classes (seed 42)

These filters are also written to `data/metadata/dataset_metadata.json`.

## 3. Light-curve download

For every selected KIC star the pipeline lists the MAST directory and downloads the first `--quarters` long-cadence `_llc.fits` files (default 3, about 270 days). It reads `TIME`, `PDCSAP_FLUX` (falls back to `SAP_FLUX`) and `SAP_QUALITY`, keeps finite samples with `SAP_QUALITY == 0`, concatenates quarters, sorts by time and merges duplicate timestamps by median.

Raw files are cached under `backend/data/raw/`:

```
data/raw/fits/<4-digit>/<9-digit KIC>/kplr....fits
data/raw/lightcurves/KIC000757450.csv.gz
data/raw/koi_labels.csv           # all unambiguous labelled hosts
data/raw/selected_targets.csv     # the deterministic balanced sample
```

## 4. Pipeline and commands

```bash
cd backend
../venv/Scripts/python.exe -m app.ml.dataset --per-class 70 --quarters 3 --workers 8 --seed 42
```

Options:

- `--skip-download` reuses cached curves and only rebuilds features (useful after a code change).
- `--data-dir` writes somewhere else than `backend/data`.
- `--workers` sets parallel download and feature-extraction processes.

Steps: fetch labels → select targets → download FITS → clean, normalise and detrend → BLS period search → feature extraction → phase-fold into 512 bins → save NPZ and metadata → target-grouped train/validation/test splits.

## 5. Preprocessing (identical in training and inference)

1. **Clean**: drop non-finite rows, sort by time, replace duplicate timestamps by their median flux, require at least 30 valid observations.
2. **Normalise**: divide flux by its median. If values are not already near unity and positive values exist, divide by the median positive flux first.
3. **Detrend**: divide by a two-pass centred rolling-median baseline. The odd window is between 31 and 401 samples, about 400 samples at 30-minute cadence (8.3 days with three quarters). A transit of a few hours is preserved while starspot drift is reduced.
4. **Noise**: robust scatter of the detrended flux, `1.4826 * MAD`, used as `sigma`.
5. **BLS**: `astropy.timeseries.BoxLeastSquares` on up to 1800 uniformly strided detrended samples. Periods from 0.4 d to `min(30 d, baseline/2)`, trial durations 0.04–0.2 d, objective `snr`. The highest-SNR period, epoch and duration are kept.
6. **Fold**: phase-fold the detrended curve at the BLS period and epoch, average into 512 uniform phase bins, remove the out-of-transit median, divide by robust sigma and clip to ±8. Positive values mean a brightness deficit (dip).

## 6. Outputs

```
data/processed/dataset.npz      X_curve (n,512,1), X_feat (n,20), y (n,), groups (n,), feature_names
data/processed/targets.csv      per-target catalogue record and measured BLS values
data/metadata/dataset_metadata.json   source, label mapping, codebook, summary, skipped targets
data/splits/splits.json          train / validation / test target IDs
data/splits/train_targets.txt    one KIC target ID per line
data/splits/validation_targets.txt
data/splits/test_targets.txt
```

Targets with no significant BLS dip (`bls_snr <= 5`) or preprocessing errors are skipped and listed in `dataset_metadata.json` with the reason. A target is never split across sets.

## 7. TESS as external evaluation

`POST /api/datasets/kepler/fetch` accepts `{"target": "...", "mission": "TESS", "max_points": 3000}` and downloads a real TESS light curve through Lightkurve. A large-scale TESS external evaluation is not included in the trained model; it is a possible extension once labelled TESS false-positive catalogues are downloaded and matched.

## 8. Reproducibility

- Label query order, selection filters and sampling seed are fixed.
- Downloads use file names derived from the KIC ID; cached files make reruns deterministic.
- Feature extraction uses no random numbers.
- Splits are saved and reused by training; the split seed is stored in `splits.json`.
