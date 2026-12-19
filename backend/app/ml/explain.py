"""Model explainability: saliency, Integrated Gradients and feature attribution."""

from __future__ import annotations

from typing import Any

import numpy as np

from .features import FEATURE_INFO, FEATURE_NAMES


def _normalise(values: np.ndarray) -> np.ndarray:
    values = np.abs(np.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0))
    peak = float(values.max()) if values.size else 0.0
    if peak > 1e-12:
        values = values / peak
    return values


def explain_prediction(
    model: Any,
    curve: np.ndarray,
    features_scaled: np.ndarray,
    feature_values: np.ndarray,
    n_steps: int = 32,
) -> dict[str, Any]:
    """Attribute a model decision to light-curve phase bins and input features.

    - Saliency map: |d logit / d curve| (Simonyan et al., 2014).
    - Integrated Gradients: (x - baseline) * mean over a linear path from an
      all-zero baseline of d logit / d input (Sundararajan et al., 2017).
      The baseline represents an uninformative, mean-shaped input.

    These values explain the network. They are not physical causes and they do
    not make a prediction scientifically certain.
    """
    import tensorflow as tf

    curve_arr = np.asarray(curve, dtype=np.float32).reshape(-1, 1)
    feat_arr = np.asarray(features_scaled, dtype=np.float32).reshape(1, -1)

    curve_t = tf.convert_to_tensor(curve_arr[None, ...])
    feat_t = tf.convert_to_tensor(feat_arr)

    with tf.GradientTape() as tape:
        tape.watch(curve_t)
        tape.watch(feat_t)
        output = model({"light_curve": curve_t, "features": feat_t}, training=False)
    grads = tape.gradient(output, [curve_t, feat_t])
    saliency_curve = _normalise(grads[0].numpy()[0, :, 0])
    saliency_features = _normalise(grads[1].numpy()[0])

    avg_curve = np.zeros_like(curve_arr[:, 0])
    avg_feat = np.zeros_like(feat_arr[0])
    alphas = (np.arange(n_steps, dtype=np.float32) + 0.5) / n_steps
    for alpha in alphas:
        step_curve = tf.convert_to_tensor((curve_arr * alpha)[None, ...])
        step_feat = tf.convert_to_tensor(feat_arr * alpha)
        with tf.GradientTape() as step_tape:
            step_tape.watch(step_curve)
            step_tape.watch(step_feat)
            step_output = model(
                {"light_curve": step_curve, "features": step_feat}, training=False
            )
        step_grads = step_tape.gradient(step_output, [step_curve, step_feat])
        avg_curve += step_grads[0].numpy()[0, :, 0]
        avg_feat += step_grads[1].numpy()[0]
    avg_curve /= n_steps
    avg_feat /= n_steps

    ig_curve_signed = curve_arr[:, 0] * avg_curve
    ig_feat_signed = feat_arr[0] * avg_feat
    ig_curve = _normalise(ig_curve_signed)
    ig_feature_norm = _normalise(ig_feat_signed)

    attributions: list[dict[str, Any]] = []
    order = np.argsort(-np.abs(ig_feat_signed)) if ig_feat_signed.size else np.array([], dtype=int)
    for index in order:
        name = FEATURE_NAMES[index] if index < len(FEATURE_NAMES) else str(index)
        info = FEATURE_INFO.get(name, {})
        attributions.append(
            {
                "name": name,
                "label": info.get("label", name),
                "unit": info.get("unit", ""),
                "value": float(feature_values[index]) if index < len(feature_values) else 0.0,
                "scaled_value": float(feature_values[index]) if False else float(feat_arr[0, index]),
                "attribution": float(ig_feat_signed[index]),
                "attribution_normalized": float(ig_feature_norm[index]),
                "saliency_normalized": float(saliency_features[index]),
            }
        )

    return {
        "method": "Integrated Gradients (32 steps, zero baseline) and gradient saliency",
        "n_steps": int(n_steps),
        "saliency_curve": [round(float(v), 5) for v in saliency_curve],
        "integrated_gradients_curve": [round(float(v), 5) for v in ig_curve],
        "integrated_gradients_signed": [round(float(v), 5) for v in _normalise(ig_curve_signed) * np.sign(ig_curve_signed)],
        "feature_attributions": attributions,
        "note": (
            "Attributions describe how the network used the light curve and features. "
            "They do not prove that a signal is planetary."
        ),
    }
