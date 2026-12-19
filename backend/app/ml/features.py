"""Scientific feature engineering for transit classification.

The features here are mathematical descriptions of a light curve. They do not
confirm a planet. BLS detection power, for example, is a signal-to-noise ratio:
a strong periodic dip can come from an eclipsing binary, a starspot modulation
or an instrumental effect.

All functions are deterministic. Feature extraction is shared by training,
inference and explainability so the exact same numbers reach the model.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from .preprocessing import PreparedCurve, robust_sigma

BLS_MAX_POINTS = 1800
FOLD_BINS = 512

# Order matters: training, inference and attribution use this order.
FEATURE_NAMES: list[str] = [
    "bls_period_days",
    "bls_snr",
    "bls_depth_ppm",
    "bls_duration_hours",
    "transit_depth_ppm",
    "transit_snr",
    "n_transit_events",
    "duty_cycle",
    "secondary_depth_ratio",
    "odd_even_sigma",
    "flat_bottom_ratio",
    "shape_v",
    "shape_symmetry",
    "detrended_noise_ppm",
    "stellar_variability_ppm",
    "flux_variance_ppm",
    "red_noise_ratio",
    "ls_power",
    "ls_period_days",
    "transit_duration_hours",
]

FEATURE_INFO: dict[str, dict[str, str]] = {
    "bls_period_days": {
        "label": "BLS period",
        "unit": "days",
        "meaning": "Orbital period of the strongest box-shaped dip found by Box Least Squares.",
    },
    "bls_snr": {
        "label": "BLS S/N",
        "unit": "sigma",
        "meaning": "Box Least Squares detection statistic, depth divided by its uncertainty.",
    },
    "bls_depth_ppm": {
        "label": "BLS depth",
        "unit": "ppm",
        "meaning": "Depth of the best box fit relative to the out-of-transit flux.",
    },
    "bls_duration_hours": {
        "label": "BLS duration",
        "unit": "hours",
        "meaning": "Width of the box fit used at the best BLS period.",
    },
    "transit_depth_ppm": {
        "label": "Phase-folded depth",
        "unit": "ppm",
        "meaning": "Depth measured from the folded, binned light curve at mid-transit.",
    },
    "transit_snr": {
        "label": "Transit S/N",
        "unit": "sigma",
        "meaning": "Folded transit depth divided by the noise of the folded bins.",
    },
    "n_transit_events": {
        "label": "Transit events",
        "unit": "count",
        "meaning": "Number of distinct transit epochs with data at the BLS period.",
    },
    "duty_cycle": {
        "label": "Duty cycle",
        "unit": "fraction",
        "meaning": "Transit duration divided by orbital period.",
    },
    "secondary_depth_ratio": {
        "label": "Secondary depth ratio",
        "unit": "ratio",
        "meaning": "Depth near phase 0.5 divided by the primary depth. Eclipsing binaries often have a secondary eclipse.",
    },
    "odd_even_sigma": {
        "label": "Odd/even mismatch",
        "unit": "sigma",
        "meaning": "Significance of the depth difference between odd and even transits. A large value suggests an eclipsing binary at double the detected period.",
    },
    "flat_bottom_ratio": {
        "label": "Flat-bottom ratio",
        "unit": "ratio",
        "meaning": "Central depth divided by the deepest point of the folded profile. A flat (U-shaped) transit approaches 1; a V shape is lower.",
    },
    "shape_v": {
        "label": "V-shape score",
        "unit": "ratio",
        "meaning": "Mean depth near the transit edges divided by the central depth. Larger values describe a more V-shaped dip.",
    },
    "shape_symmetry": {
        "label": "Asymmetry",
        "unit": "ratio",
        "meaning": "Difference between the left and right halves of the folded dip, divided by depth.",
    },
    "detrended_noise_ppm": {
        "label": "Noise sigma",
        "unit": "ppm",
        "meaning": "Robust scatter (MAD x 1.4826) of the detrended flux.",
    },
    "stellar_variability_ppm": {
        "label": "Stellar variability",
        "unit": "ppm",
        "meaning": "Robust scatter of the slow baseline removed by detrending. It tracks starspot and rotation variability.",
    },
    "flux_variance_ppm": {
        "label": "Flux variance",
        "unit": "ppm",
        "meaning": "Standard deviation of the normalised flux before detrending.",
    },
    "red_noise_ratio": {
        "label": "Red-noise ratio",
        "unit": "ratio",
        "meaning": "Scatter of 1-hour binned residuals divided by the white-noise expectation. Values above 1 mean correlated noise.",
    },
    "ls_power": {
        "label": "Lomb-Scargle power",
        "unit": "fraction",
        "meaning": "Peak of the Lomb-Scargle periodogram of the raw normalised flux. Strong periodicity can be rotation or a binary.",
    },
    "ls_period_days": {
        "label": "Lomb-Scargle period",
        "unit": "days",
        "meaning": "Period at the peak of the Lomb-Scargle periodogram.",
    },
    "transit_duration_hours": {
        "label": "Measured duration",
        "unit": "hours",
        "meaning": "Full width at half depth of the folded transit profile.",
    },
}


@dataclass
class FeatureResult:
    vector: np.ndarray
    values: dict[str, float]
    period_days: float
    t0: float
    duration_days: float
    bls_snr: float
    n_events: int


def _finite(value: Any, default: float = 0.0) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if np.isfinite(number) else default


def _subsample(t: np.ndarray, p: np.ndarray, max_points: int) -> tuple[np.ndarray, np.ndarray]:
    if t.size <= max_points:
        return t, p
    stride = int(np.ceil(t.size / max_points))
    return t[::stride], p[::stride]


def _box_least_squares(
    t: np.ndarray, processed: np.ndarray, sigma: float
) -> dict[str, float]:
    """Run an astropy Box Least Squares period search on the detrended flux."""
    from astropy.timeseries import BoxLeastSquares

    baseline = float(t[-1] - t[0])
    max_period = min(30.0, baseline / 2.0)
    min_period = 0.4
    if baseline <= 2.0 or max_period <= min_period:
        return {
            "period": 0.0,
            "t0": 0.0,
            "duration": 0.0,
            "depth": 0.0,
            "snr": 0.0,
        }
    durations = np.array([0.04, 0.07, 0.10, 0.14, 0.2], dtype=float)
    durations = durations[(durations > 0.02) & (durations < max_period / 5.0)]
    if durations.size == 0:
        durations = np.array([min(0.1, max_period / 8.0)])
    bls = BoxLeastSquares(t, processed, dy=np.full(t.shape, max(sigma, 1e-5)))
    try:
        periods = bls.autoperiod(
            durations,
            minimum_period=min_period,
            maximum_period=max_period,
            minimum_n_transit=2,
            frequency_factor=1.0,
        )
    except Exception:
        periods = np.linspace(min_period, max_period, 4000)
    if periods.size > 22000:
        periods = periods[np.linspace(0, periods.size - 1, 22000).astype(int)]
    try:
        result = bls.power(periods, durations, objective="snr")
    except Exception:
        return {"period": 0.0, "t0": 0.0, "duration": 0.0, "depth": 0.0, "snr": 0.0}
    power = np.asarray(result.power, dtype=float)
    if not np.any(np.isfinite(power)):
        return {"period": 0.0, "t0": 0.0, "duration": 0.0, "depth": 0.0, "snr": 0.0}
    idx = int(np.nanargmax(power))
    return {
        "period": _finite(result.period[idx]),
        "t0": _finite(result.transit_time[idx]),
        "duration": _finite(result.duration[idx]),
        "depth": _finite(result.depth[idx]),
        "snr": _finite(result.depth_snr[idx]),
    }


def _fold_profile(
    t: np.ndarray, processed: np.ndarray, period: float, t0: float, n_bins: int = 128
) -> tuple[np.ndarray, np.ndarray]:
    """Fold the curve at (period, t0) and average into phase bins.

    Returns bin centres in days (phase from -P/2 to P/2) and the mean flux per
    bin. Empty bins are NaN.
    """
    phase = ((t - t0 + period / 2.0) % period) - period / 2.0
    edges = np.linspace(-period / 2.0, period / 2.0, n_bins + 1)
    idx = np.clip(np.digitize(phase, edges) - 1, 0, n_bins - 1)
    sums = np.bincount(idx, weights=processed, minlength=n_bins)
    counts = np.bincount(idx, minlength=n_bins)
    profile = np.full(n_bins, np.nan)
    valid = counts > 0
    profile[valid] = sums[valid] / counts[valid]
    centres = 0.5 * (edges[:-1] + edges[1:])
    return centres, profile


def _interp_finite(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    finite = np.isfinite(y)
    if finite.sum() == 0:
        return np.zeros_like(y)
    if finite.sum() == 1:
        return np.full_like(y, float(y[finite][0]))
    return np.interp(x, x[finite], y[finite])


def _shape_features(
    t: np.ndarray,
    processed: np.ndarray,
    period: float,
    t0: float,
    duration: float,
    sigma: float,
) -> dict[str, float]:
    """Measure transit depth, duration, symmetry, shape, secondary and odd/even."""
    out = {
        "transit_depth": 0.0,
        "transit_snr": 0.0,
        "secondary_depth_ratio": 0.0,
        "odd_even_sigma": 0.0,
        "flat_bottom_ratio": 0.0,
        "shape_v": 0.0,
        "shape_symmetry": 0.0,
        "measured_duration": duration,
    }
    if not (np.isfinite(period) and period > 0 and np.isfinite(duration) and duration > 0):
        return out
    half = min(max(duration / 2.0, 0.005), period / 6.0)
    centres, profile = _fold_profile(t, processed, period, t0)
    dip = 1.0 - profile  # positive for dimming
    # Local out-of-transit baseline from 1.5x to 3x the transit half-width.
    edge = (np.abs(centres) > half * 1.5) & (np.abs(centres) < min(period * 0.45, half * 4.0))
    baseline = float(np.nanmedian(dip[edge])) if np.any(np.isfinite(dip[edge])) else 0.0
    dip = dip - baseline

    centre_mask = np.abs(centres) <= half
    if not np.any(np.isfinite(dip[centre_mask])):
        return out
    central = dip[centre_mask]
    peak = _finite(np.nanmax(central))
    if peak <= 0:
        return out
    depth = max(peak, 0.0)

    # Transit depth and SNR measured from the slope between in-transit and
    # out-of-transit bins, so each side contributes its own scatter estimate.
    out_mask = edge & np.isfinite(dip)
    in_mask = centre_mask & np.isfinite(dip)
    n_in = int(in_mask.sum())
    n_out = int(out_mask.sum())
    if n_in >= 2 and n_out >= 2:
        sigma_fold = sigma * np.sqrt(1.0 / n_in + 1.0 / n_out)
        transit_snr = depth / max(sigma_fold, 1e-9)
    else:
        transit_snr = 0.0

    # Flat bottom: compare the inner 40% of the transit to the peak.
    inner = np.abs(centres) <= half * 0.4
    inner_vals = dip[inner & np.isfinite(dip)]
    flat_bottom = float(np.nanmean(inner_vals) / peak) if inner_vals.size else 0.0
    # V shape: mean depth in the outer half of the transit (0.5-1.0 half-width)
    # relative to peak. High values mean the dip is not flat-bottomed.
    outer = (np.abs(centres) >= half * 0.55) & (np.abs(centres) <= half) & np.isfinite(dip)
    outer_vals = dip[outer]
    shape_v = float(np.nanmean(outer_vals) / peak) if outer_vals.size else 0.0

    # Symmetry: mean absolute difference between mirrored samples.
    left = dip[(centres < 0) & centre_mask]
    right_centres = centres[(centres > 0) & centre_mask]
    right = dip[(centres > 0) & centre_mask]
    symmetry = 0.0
    if left.size >= 2 and right.size >= 2:
        grid = np.linspace(0.0, half, 24)
        left_values = np.interp(-grid, centres[centres <= 0], _interp_finite(centres[centres <= 0], dip[centres <= 0]))
        right_values = np.interp(grid, right_centres, _interp_finite(right_centres, right))
        symmetry = float(np.mean(np.abs(left_values - right_values)) / peak)

    # Secondary eclipse at phase 0.5.
    phase_half = ((t - t0) % period) - period
    distance_secondary = np.abs(np.abs(phase_half) - period / 2.0)
    secondary_mask = distance_secondary <= half
    baseline_mask = (distance_secondary > half * 1.5) & (distance_secondary < period * 0.45)
    secondary_ratio = 0.0
    if secondary_mask.sum() >= 3 and baseline_mask.sum() >= 3:
        sec_depth = float(np.nanmedian(processed[baseline_mask]) - np.nanmean(processed[secondary_mask]))
        secondary_ratio = max(0.0, sec_depth) / depth

    # Odd/even depth difference using individual transit epochs.
    epoch = np.floor((t - t0 + period / 2.0) / period).astype(int)
    in_transit = np.abs(((t - t0 + period / 2.0) % period) - period / 2.0) <= half
    local_out = (~in_transit) & (
        np.abs(((t - t0 + period / 2.0) % period) - period / 2.0) <= min(period * 0.45, half * 3.5)
    )
    odd_depths: list[float] = []
    even_depths: list[float] = []
    for e in np.unique(epoch[in_transit]):
        pts = in_transit & (epoch == e)
        base_pts = local_out & (np.abs(epoch - e) <= 1)
        if pts.sum() >= 3 and base_pts.sum() >= 3:
            delta = float(np.nanmedian(processed[base_pts]) - np.nanmean(processed[pts]))
            (odd_depths if int(e) % 2 else even_depths).append(delta)
    odd_even = 0.0
    if odd_depths and even_depths:
        odd_mean, even_mean = float(np.mean(odd_depths)), float(np.mean(even_depths))
        n_odd, n_even = len(odd_depths), len(even_depths)
        # Uncertainty of the flux mean inside a transit is sigma / sqrt(n points
        # per transit). Use the observed number of points per event.
        pts_per_event = max(1.0, float(in_transit.sum()) / max(1.0, (n_odd + n_even)))
        err = sigma / np.sqrt(pts_per_event) * np.sqrt(1.0 / n_odd + 1.0 / n_even)
        odd_even = abs(odd_mean - even_mean) / max(err, 1e-9)

    # Measured full width at half depth from the folded profile.
    measured_duration = duration
    if np.any(np.isfinite(dip)):
        centre_grid = centres[(np.abs(centres) <= half * 2.0) & np.isfinite(dip)]
        above = dip[(np.abs(centres) <= half * 2.0) & np.isfinite(dip)] >= peak * 0.5
        if above.sum() >= 2:
            measured_duration = float(centre_grid.max() - centre_grid.min())

    out.update(
        {
            "transit_depth": depth,
            "transit_snr": transit_snr,
            "secondary_depth_ratio": max(0.0, min(secondary_ratio, 5.0)),
            "odd_even_sigma": max(0.0, min(odd_even, 50.0)),
            "flat_bottom_ratio": float(np.clip(flat_bottom, 0.0, 2.0)),
            "shape_v": float(np.clip(shape_v, 0.0, 2.0)),
            "shape_symmetry": float(np.clip(symmetry, 0.0, 3.0)),
            "measured_duration": float(measured_duration),
        }
    )
    return out


def _lomb_scargle(t: np.ndarray, raw: np.ndarray) -> tuple[float, float]:
    """Peak power and period of the Lomb-Scargle periodogram."""
    from astropy.timeseries import LombScargle

    span = float(t[-1] - t[0])
    if t.size < 20 or span <= 1.0:
        return 0.0, 0.0
    y = raw - float(np.nanmedian(raw))
    t_s, y_s = _subsample(t, y, 1400)
    try:
        periodogram = LombScargle(t_s, y_s)
        frequency, power = periodogram.autopower(
            minimum_frequency=1.0 / span,
            maximum_frequency=2.0,
            samples_per_peak=6,
        )
    except Exception:
        return 0.0, 0.0
    if power.size == 0 or not np.any(np.isfinite(power)):
        return 0.0, 0.0
    idx = int(np.nanargmax(power))
    peak_freq = float(frequency[idx])
    return _finite(power[idx]), (1.0 / peak_freq if peak_freq > 0 else 0.0)


def _count_events(t: np.ndarray, period: float, t0: float, duration: float) -> int:
    if not (np.isfinite(period) and period > 0):
        return 0
    half = min(max(duration / 4.0, 0.01), period / 4.0)
    phase = ((t - t0 + period / 2.0) % period) - period / 2.0
    inside = np.abs(phase) <= half
    if not np.any(inside):
        return 0
    epochs = np.floor((t[inside] - t0 + period / 2.0) / period).astype(int)
    unique, counts = np.unique(epochs, return_counts=True)
    return int(np.sum(counts >= 2))


def extract_features(prepared: PreparedCurve) -> FeatureResult:
    """Compute the full feature vector from a prepared (cleaned, detrended) curve."""
    t = np.asarray(prepared.time, dtype=float)
    processed = np.asarray(prepared.processed, dtype=float)
    raw = np.asarray(prepared.original, dtype=float)
    sigma = max(robust_sigma(processed - float(np.nanmedian(processed))), 1e-7)
    span = float(t[-1] - t[0]) if t.size > 1 else 0.0

    # Subsample for the period searches to bound runtime.
    t_s, p_s = _subsample(t, processed, BLS_MAX_POINTS)
    bls = _box_least_squares(t_s, p_s, sigma)
    period = bls["period"]
    t0 = bls["t0"]
    duration = bls["duration"]
    if duration <= 0 and period > 0:
        duration = 0.08 * period

    shape = _shape_features(t, processed, period, t0, duration, sigma)
    ls_power, ls_period = _lomb_scargle(t, raw)

    baseline_series = raw / np.maximum(processed, 1e-6)
    variability = robust_sigma(baseline_series - float(np.nanmedian(baseline_series)))

    # Red noise: scatter of 1-hour binned residuals relative to white noise.
    red_noise = 1.0
    if t.size > 50 and span > 0.5:
        cadence = float(np.median(np.diff(t)))
        points_per_hour = max(1, int(round((1.0 / 24.0) / max(cadence, 1e-6))))
        if points_per_hour >= 2:
            n_bins = t.size // points_per_hour
            if n_bins >= 10:
                binned = processed[: n_bins * points_per_hour].reshape(n_bins, points_per_hour).mean(axis=1)
                expected = sigma / np.sqrt(points_per_hour)
                red_noise = float(robust_sigma(binned - np.nanmedian(binned)) / max(expected, 1e-9))

    n_events = _count_events(t, period, t0, duration)
    measured_duration = shape["measured_duration"] or duration
    values: dict[str, float] = {
        "bls_period_days": _finite(period),
        "bls_snr": _finite(bls["snr"]),
        "bls_depth_ppm": _finite(max(bls["depth"], 0.0) * 1e6),
        "bls_duration_hours": _finite(max(duration, 0.0) * 24.0),
        "transit_depth_ppm": _finite(shape["transit_depth"] * 1e6),
        "transit_snr": _finite(shape["transit_snr"]),
        "n_transit_events": float(n_events),
        "duty_cycle": _finite(measured_duration / period) if period > 0 else 0.0,
        "secondary_depth_ratio": _finite(shape["secondary_depth_ratio"]),
        "odd_even_sigma": _finite(shape["odd_even_sigma"]),
        "flat_bottom_ratio": _finite(shape["flat_bottom_ratio"]),
        "shape_v": _finite(shape["shape_v"]),
        "shape_symmetry": _finite(shape["shape_symmetry"]),
        "detrended_noise_ppm": _finite(sigma * 1e6),
        "stellar_variability_ppm": _finite(variability * 1e6),
        "flux_variance_ppm": _finite(np.nanstd(raw) * 1e6),
        "red_noise_ratio": _finite(red_noise),
        "ls_power": _finite(ls_power),
        "ls_period_days": _finite(ls_period),
        "transit_duration_hours": _finite(max(measured_duration, 0.0) * 24.0),
    }
    vector = np.asarray([values[name] for name in FEATURE_NAMES], dtype=np.float32)
    vector = np.nan_to_num(vector, nan=0.0, posinf=0.0, neginf=0.0)
    values = {name: float(vector[i]) for i, name in enumerate(FEATURE_NAMES)}
    return FeatureResult(
        vector=vector,
        values=values,
        period_days=float(period),
        t0=float(t0),
        duration_days=float(duration),
        bls_snr=float(bls["snr"]),
        n_events=n_events,
    )


def fold_lightcurve(
    prepared: PreparedCurve,
    period: float,
    t0: float,
    duration: float,
    length: int = FOLD_BINS,
) -> np.ndarray:
    """Phase-fold the detrended curve into a fixed-length CNN input.

    The curve is folded at the BLS period and binned across one full orbit,
    centred on the transit. Positive values are brightness deficits. The result
    is shaped as (length, 1). Empty phase bins are interpolated.
    """
    t = np.asarray(prepared.time, dtype=float)
    processed = np.asarray(prepared.processed, dtype=float)
    if not (np.isfinite(period) and period > 0.05) or length < 8:
        # Fallback: no usable period. Use the full detrended curve.
        from .preprocessing import to_cnn_input

        return to_cnn_input(processed, length)
    phase = ((t - t0 + period / 2.0) % period) - period / 2.0
    edges = np.linspace(-period / 2.0, period / 2.0, length + 1)
    idx = np.clip(np.digitize(phase, edges) - 1, 0, length - 1)
    sums = np.bincount(idx, weights=1.0 - processed, minlength=length)
    counts = np.bincount(idx, minlength=length)
    centres = 0.5 * (edges[:-1] + edges[1:])
    folded = np.full(length, np.nan)
    valid = counts > 0
    folded[valid] = sums[valid] / counts[valid]
    folded = _interp_finite(centres, folded)
    half = min(max(duration / 2.0, period * 0.005), period / 4.0)
    outside = np.abs(centres) > half * 1.5
    baseline = float(np.median(folded[outside])) if np.any(outside) else float(np.median(folded))
    folded = folded - baseline
    scale = robust_sigma(folded)
    if scale > 1e-9:
        folded = np.clip(folded / scale, -8.0, 8.0)
    return folded.reshape(length, 1).astype(np.float32)
