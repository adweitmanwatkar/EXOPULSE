# EXOPULSE — Mathematical methodology

This document defines the preprocessing, features, model and evaluation maths. Nothing here confirms a planet. A transit-like dip can come from an eclipsing binary, blended stars, starspots or instrument systematics.

## 1. Cleaning, normalisation and detrending

- Validity mask: keep `i` where `t_i` and `f_i` are finite. Duplicate timestamps are replaced by the median flux at that timestamp.
- Normalisation: `f_i ← f_i / median(f)`. If the median absolute value exceeds 5 and positive fluxes exist, `f_i ← f_i / median(f_i | f_i > 0)` first.
- Detrending: with window `W = 401` samples for long curves (odd, 31 to 401), the baseline is
  `b(t) = median_{|j - i| ≤ W/2} f_j`, applied twice for smoothing. The analysed flux is
  `x_i = (f_i / b_i) / median(f / b)`. The rolling median is robust to transits: a transit of a few hours fills only a few samples of a ~400-sample window, so the baseline tracks stellar drift rather than the dip.
- Robust noise scale: `σ = 1.4826 · median(|x_i − median(x)|)` (MAD estimate of standard deviation). If MAD is zero, the standard deviation is used.

## 2. Feature definitions (20)

| Feature | Definition | Meaning |
| --- | --- | --- |
| `bls_period_days` | Period `P` maximising the BLS statistic | Strongest periodic box signal |
| `bls_snr` | `depth_snr` of the best BLS box | Detection statistic, depth divided by its uncertainty |
| `bls_depth_ppm` | Best box depth × 10⁶ | Fractional flux drop in ppm |
| `bls_duration_hours` | Best box duration × 24 | Transit-like dip width |
| `transit_depth_ppm` | Peak of folded profile minus local out-of-transit median, × 10⁶ | Measured depth at mid-transit |
| `transit_snr` | `δ / (σ · sqrt(1/N_in + 1/N_out))` on folded bins | Significance of the folded dip |
| `n_transit_events` | Number of distinct transit epochs with ≥ 2 in-transit samples | How many transits the data cover |
| `duty_cycle` | Measured duration / period | Fraction of the orbit in transit |
| `secondary_depth_ratio` | Depth near phase 0.5 / primary depth | Eclipsing binaries often show a secondary eclipse |
| `odd_even_sigma` | `|δ_odd − δ_even| / error` | Large values suggest an eclipsing binary at twice the detected period |
| `flat_bottom_ratio` | Mean depth in the inner 40% of the transit / peak depth | U-shaped planet-like transit ≈ 1; V shape lower |
| `shape_v` | Mean depth in the outer half-width region (0.55–1.0 of half duration) / peak depth | V-shape indicator |
| `shape_symmetry` | Mean `|left(φ) − right(φ)|` over the transit / peak depth | Ingress/egress asymmetry |
| `detrended_noise_ppm` | `σ × 10⁶` | White-noise level after detrending |
| `stellar_variability_ppm` | Robust scatter of the removed baseline × 10⁶ | Slow stellar variability (spots, rotation) |
| `flux_variance_ppm` | Standard deviation of raw normalised flux × 10⁶ | Total flux variability |
| `red_noise_ratio` | Scatter of 1-hour binned residuals / (`σ / sqrt(N_per_bin)`) | Correlated noise; 1 = white noise |
| `ls_power` | Maximum Lomb-Scargle power of raw flux (frequencies 1/span to 2 d⁻¹) | Strength of sinusoidal periodicity |
| `ls_period_days` | Period at the Lomb-Scargle peak | Rotation, binary or systematics period |
| `transit_duration_hours` | Full width at half maximum depth of the folded profile | Measured duration |

### Box Least Squares (BLS)

For a trial period `P`, duration `d` and epoch `t₀`, the light curve is split into in-transit (`|φ| ≤ d/2`) and out-of-transit samples. Under a box model the depth estimate is

```
δ̂(P, d, t₀) = mean(f_out) − mean(f_in)
σ̂_δ         = σ · sqrt(1/N_in + 1/N_out)
S(P, d, t₀) = δ̂ / σ̂_δ
```

`astropy.timeseries.BoxLeastSquares` evaluates this on a frequency grid (`autoperiod`, minimum 2 transits, frequencies from `1/(baseline/2)` to `1/0.4 d`), using `dy = σ` for every point. The reported period, epoch, duration and S/N are the argmax of `S` over the tested grid. Grid resolution limits period precision; the pipeline uses at most 22 000 trial periods for speed.

### Lomb-Scargle periodogram

The periodogram evaluates the least-squares fit of a sinusoid at frequency `f`:

```
P(f) = 1/2 · [ (Σ y_i cos ω(t_i − τ))² / Σ cos² ω(t_i − τ) + (Σ y_i sin ω(t_i − τ))² / Σ sin² ω(t_i − τ) ] / Σ y_i²
```

with `ω = 2πf` and phase shift `τ` making the sine and cosine terms orthogonal. It measures sinusoidal periodicity; starspot rotation is the most common source in Kepler data.

### Transit physics

For a uniform stellar disc and an opaque planet of radius `R_p` around a star of radius `R_*`:

```
δ ≈ (R_p / R_*)²
T_dur ≈ P · R_* / (π a)      (central transit, circular orbit, a = semi-major axis)
```

Limb darkening, grazing incidence, blends and eccentric orbits break the simple relations. A V shape can mean a grazing binary; a deep transit can be a small star, not a planet.

## 3. Phase-folded CNN input

With BLS `(P, t₀)` and duration `d`, phases are `φ_i = ((t_i − t₀ + P/2) mod P) − P/2`. The phase interval `[−P/2, P/2)` is divided into 512 equal bins. Empty bins are linearly interpolated. The out-of-transit median (bins with `|φ| > 1.5 · d/2`) is subtracted, the result is divided by robust sigma of the folded curve and clipped to ±8. Positive values are dips.

## 4. Hybrid network

```
curve_embedding  = GlobalAveragePooling1D( ConvBlock₃( ConvBlock₂( ConvBlock₁(x_curve) ) ) )   ∈ R¹²⁸
feature_embedding = DenseReLU( DenseReLU(x_features) )                                           ∈ R³²
h = Dropout( ReLU( Dense( [curve_embedding ; feature_embedding] ) ) )
p̂ = σ(w·h + b) = 1 / (1 + exp(−(w·h + b)))
```

A 1D convolution is `C[j] = ReLU(Σ_k W[k] · x[j + k] + b)` after batch normalisation. Batch normalisation standardises each mini-batch activation, `ŷ = γ (y − μ_B)/sqrt(σ_B² + ε) + β`. Max pooling halves the temporal resolution; global average pooling sums evidence over all phases.

### Loss and class weighting

```
L = −(1/N) Σ_i w_{y_i} [ y_i log p̂_i + (1 − y_i) log(1 − p̂_i) ]
w_c = N / (2 · N_c)
```

`w_c` is computed on the training split only. Binary cross-entropy is the negative log-likelihood of a Bernoulli label; inverse-frequency weights raise the cost of missing the minority class. With L2 regularisation the total objective adds `λ Σ ||W||²`, `λ = 1e-4`. Backpropagation computes gradients with respect to all weights; Adam updates them with adaptive moments.

## 5. Calibration and decision threshold

Temperature scaling divides the logit by one scalar fitted on the validation split:

```
z = log(p̂ / (1 − p̂));   p_T = σ(z / T);   T = argmin NLL_val(T),  T ∈ [0.1, 10]
```

It softens or sharpens probabilities without changing their ranking (ROC-AUC is unchanged). The decision threshold is chosen on the validation split as `t* = argmax_t F1_val(t)`, `t ∈ [0.05, 0.95]`. Both `T` and `t*` are fixed before the test split is scored. Calibration is summarised with the Expected Calibration Error (ECE: weighted mean `|observed frequency − mean predicted probability|` across probability bins), maximum calibration error and Brier score.

## 6. Evaluation metrics

For true positives `TP`, false positives `FP`, true negatives `TN`, false negatives `FN`:

```
Accuracy  = (TP + TN) / (TP + TN + FP + FN)
Precision = TP / (TP + FP)
Recall    = TP / (TP + FN)            (sensitivity)
Specificity = TN / (TN + FP)
F1        = 2 · Precision · Recall / (Precision + Recall)
Balanced accuracy = (Recall + Specificity) / 2
ROC-AUC   = P(score(positive) > score(negative))   (area under TPR vs FPR)
PR-AUC    = average precision = Σ_n (R_n − R_{n−1}) · P_n
```

Validation and test accuracy are reported separately. Test metrics are computed once from the frozen model; the training accuracy printed by Keras is never used as a test result. Confusion-matrix order is `[[TN, FP], [FN, TP]]`.

## 7. Explainability

Gradient saliency:

```
Saliency_i = | ∂F(x) / ∂x_i |
```

Integrated Gradients with baseline `x′ = 0` and `F` = model logit:

```
IG_i(x) = (x_i − x′_i) · ∫₀¹ ∂F(x′ + α(x − x′)) / ∂x_i dα
```

implemented with the midpoint rule over 32 steps. The curve attribution is computed per phase bin; feature attribution is computed per standardised feature. The sum of feature attributions approximates `F(x) − F(x′)`. Permutation importance shuffles one feature at a time on the held-out test split and records the drop in ROC-AUC (or accuracy if one class is missing).

Uncertainty indicators: predictive entropy `H(p) = −[p log p + (1−p) log(1−p)] / log 2` in [0, 1], probability sensitivity `σ_p` over 10 Gaussian perturbations of the standardised features (`σ = 0.05`), and a flag when any feature lies outside the training range (`|z| > 4`). These are indicators, not calibrated confidence intervals.

## 8. Graph theory module

Nodes are dataset targets with log-transformed, standardised features `f̃_i` (period, depth, duration, BLS S/N, V-shape, secondary ratio, odd/even sigma). Edges connect each node to its `k` nearest neighbours under cosine distance; the weight is

```
w_ij = (1 + cos(f̃_i, f̃_j)) / 2  ∈ [0, 1]
```

Connected components come from `scipy.sparse.csgraph.connected_components`. Communities come from deterministic weighted label propagation (each node adopts the neighbour community with the largest summed edge weight, node order 0..n−1, at most 60 iterations). The partition is scored by Newman modularity

```
Q = Σ_c [ W_c / m − (d_c / 2m)² ]
```

where `W_c` is the total internal edge weight of community `c`, `d_c` is its total degree and `m = Σ_edges w`. Layout is a deterministic Fruchterman–Reingold spring layout. A graph edge means "similar engineered features", not physical association. No Graph Neural Network is implemented: with this dataset size it could not be validated honestly.

## 9. What the model does and does not do

- The model estimates a planet-candidate probability given a labelled comparison between confirmed Kepler planets and catalogue false positives.
- It does not confirm planets, measure true mass, or rule out false positives with certainty.
- A high score on an unusual star far from the training distribution is not reliable. Check `out_of_range_features` and the similarity graph.
