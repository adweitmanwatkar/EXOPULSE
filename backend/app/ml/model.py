"""Hybrid two-branch 1D CNN + feature network for transit classification.

Branch A (light curve): Conv1D -> BatchNormalization -> ReLU -> MaxPooling1D,
repeated over three blocks, then GlobalAveragePooling1D.
Branch B (scientific features): Dense -> BatchNormalization -> ReLU -> Dropout,
repeated over two blocks.
Fusion: concatenate both embeddings, Dense layers with Dropout, sigmoid output
that estimates P(planet candidate).

Keras is imported lazily so the API and tests can run without loading
TensorFlow until a model is built, trained or used for live inference.
"""

from __future__ import annotations

from typing import Any

CNN_LENGTH = 512
MODEL_NAME = "exopulse-hybrid-cnn"
MODEL_VERSION = "2.0.0"
ARCHITECTURE: list[dict[str, Any]] = [
    {"layer": "Input A: light_curve", "detail": f"{CNN_LENGTH} x 1 phase-folded, normalised flux", "branch": "cnn"},
    {"layer": "Conv1D", "detail": "32 filters, kernel 5, same padding", "branch": "cnn"},
    {"layer": "BatchNormalization", "detail": "Stabilises activations", "branch": "cnn"},
    {"layer": "ReLU + MaxPooling1D", "detail": "Non-linearity, pool size 2", "branch": "cnn"},
    {"layer": "Conv1D", "detail": "64 filters, kernel 5, same padding", "branch": "cnn"},
    {"layer": "BatchNormalization", "detail": "Stabilises activations", "branch": "cnn"},
    {"layer": "ReLU + MaxPooling1D", "detail": "Pool size 2", "branch": "cnn"},
    {"layer": "Conv1D", "detail": "128 filters, kernel 3, same padding", "branch": "cnn"},
    {"layer": "BatchNormalization", "detail": "Stabilises activations", "branch": "cnn"},
    {"layer": "ReLU + GlobalAveragePooling1D + Dropout 0.2", "detail": "128-dim curve embedding", "branch": "cnn"},
    {"layer": "Input B: features", "detail": "20 engineered BLS, shape, variability and periodogram features", "branch": "features"},
    {"layer": "Dense", "detail": "64 units, ReLU, L2 1e-4", "branch": "features"},
    {"layer": "BatchNormalization", "detail": "Stabilises activations", "branch": "features"},
    {"layer": "Dropout", "detail": "rate 0.30", "branch": "features"},
    {"layer": "Dense", "detail": "32 units, ReLU, L2 1e-4", "branch": "features"},
    {"layer": "BatchNormalization", "detail": "Stabilises activations", "branch": "features"},
    {"layer": "Concatenate", "detail": "Curve embedding (128) + feature embedding (32)", "branch": "fusion"},
    {"layer": "Dense", "detail": "48 units, ReLU, L2 1e-4", "branch": "fusion"},
    {"layer": "Dropout", "detail": "rate 0.40", "branch": "fusion"},
    {"layer": "Dense", "detail": "24 units, ReLU, L2 1e-4", "branch": "fusion"},
    {"layer": "Dense (output)", "detail": "1 unit, sigmoid: P(planet candidate)", "branch": "fusion"},
]


def architecture_description(n_features: int = 20) -> list[dict[str, Any]]:
    """Return the architecture list with the real feature count."""
    description: list[dict[str, Any]] = []
    for item in ARCHITECTURE:
        entry = dict(item)
        if entry["branch"] == "features" and entry["layer"] == "Input B: features":
            entry["detail"] = (
                f"{n_features} engineered BLS, shape, variability and periodogram features"
            )
        description.append(entry)
    return description


def set_global_seed(seed: int = 42) -> None:
    """Set Python, NumPy and TensorFlow seeds for reproducible runs."""
    import random

    import numpy as np

    random.seed(seed)
    np.random.seed(seed)
    try:
        import tensorflow as tf

        tf.keras.utils.set_random_seed(seed)
        try:
            tf.config.experimental.enable_op_determinism()
        except Exception:
            pass
    except Exception:
        pass


def build_hybrid_model(n_features: int, length: int = CNN_LENGTH, learning_rate: float = 1e-3):
    """Build and compile the untrained hybrid CNN + feature network."""
    import tensorflow as tf
    from tensorflow import keras
    from tensorflow.keras import layers

    tf.keras.utils.set_random_seed(42)

    curve_in = keras.Input(shape=(length, 1), name="light_curve")
    l2 = keras.regularizers.l2(1e-4)
    x = layers.Conv1D(32, 5, padding="same", activation="relu", kernel_regularizer=l2, name="curve_conv_1")(curve_in)
    x = layers.BatchNormalization(name="curve_bn_1")(x)
    x = layers.MaxPooling1D(pool_size=2, name="curve_pool_1")(x)
    x = layers.Conv1D(64, 5, padding="same", activation="relu", kernel_regularizer=l2, name="curve_conv_2")(x)
    x = layers.BatchNormalization(name="curve_bn_2")(x)
    x = layers.MaxPooling1D(pool_size=2, name="curve_pool_2")(x)
    x = layers.Conv1D(128, 3, padding="same", activation="relu", kernel_regularizer=l2, name="curve_conv_3")(x)
    x = layers.BatchNormalization(name="curve_bn_3")(x)
    x = layers.GlobalAveragePooling1D(name="curve_embedding")(x)
    x = layers.Dropout(0.2, name="curve_dropout")(x)

    feat_in = keras.Input(shape=(n_features,), name="features")
    f = layers.Dense(64, activation="relu", kernel_regularizer=l2, name="feature_dense_1")(feat_in)
    f = layers.BatchNormalization(name="feature_bn_1")(f)
    f = layers.Dropout(0.3, name="feature_dropout_1")(f)
    f = layers.Dense(32, activation="relu", kernel_regularizer=l2, name="feature_dense_2")(f)
    f = layers.BatchNormalization(name="feature_bn_2")(f)
    f = layers.Activation("relu", name="feature_relu")(f)

    fused = layers.Concatenate(name="fusion_concat")([x, f])
    z = layers.Dense(48, activation="relu", kernel_regularizer=l2, name="fusion_dense_1")(fused)
    z = layers.Dropout(0.4, name="fusion_dropout")(z)
    z = layers.Dense(24, activation="relu", kernel_regularizer=l2, name="fusion_dense_2")(z)
    out = layers.Dense(1, activation="sigmoid", name="planet_candidate")(z)

    model = keras.Model(
        inputs={"light_curve": curve_in, "features": feat_in},
        outputs=out,
        name=MODEL_NAME,
    )
    model.compile(
        optimizer=keras.optimizers.Adam(learning_rate=learning_rate),
        loss="binary_crossentropy",
        metrics=[
            keras.metrics.BinaryAccuracy(name="accuracy"),
            keras.metrics.Precision(name="precision"),
            keras.metrics.Recall(name="recall"),
            keras.metrics.AUC(name="roc_auc"),
        ],
    )
    return model


# Backwards-compatible alias for older imports.
def build_cnn(length: int = CNN_LENGTH):  # pragma: no cover - legacy helper
    from .features import FEATURE_NAMES

    return build_hybrid_model(len(FEATURE_NAMES), length)
