"""Candidate relationship graph (research module, not a confirmation method).

Nodes are labelled stellar targets from the processed dataset. Each node has
features from the light curve (period, transit depth, duration, BLS S/N and
shape terms). Edges connect each node to its k nearest neighbours in
standardised log-feature space. The edge weight is the cosine similarity of the
two standardised feature vectors mapped to [0, 1]: w = (1 + cos(a, b)) / 2.

The module reports connected components and a deterministic weighted label
propagation community assignment, plus the modularity of that partition.
Similarity in this graph means "these light curves produced similar engineered
features". It does NOT mean the signals share a physical cause, and it is not
planet confirmation.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..config import DATASET_PATH, PROCESSED_DATA_DIR
from .features import FEATURE_NAMES

GRAPH_FEATURES = [
    "bls_period_days",
    "bls_depth_ppm",
    "bls_duration_hours",
    "bls_snr",
    "shape_v",
    "secondary_depth_ratio",
    "odd_even_sigma",
]


def _load_dataset() -> dict[str, Any]:
    if not DATASET_PATH.is_file():
        raise FileNotFoundError(
            "Processed dataset not found. Run: python -m app.ml.dataset --per-class 35 --quarters 3"
        )
    data = np.load(DATASET_PATH, allow_pickle=False)
    X_feat = np.asarray(data["X_feat"], dtype=float)
    y = np.asarray(data["y"]).astype(int)
    groups = np.asarray(data["groups"]).astype(str)
    names = [str(v) for v in data["feature_names"]] if "feature_names" in data else list(FEATURE_NAMES)
    targets_path: Path = PROCESSED_DATA_DIR / "targets.csv"
    targets = pd.read_csv(targets_path) if targets_path.is_file() else None
    return {"X_feat": X_feat, "y": y, "groups": groups, "feature_names": names, "targets": targets}


def _transform_features(X: np.ndarray, names: list[str]) -> np.ndarray:
    """Log-transform positive scale features, then standardise columns."""
    cols: list[np.ndarray] = []
    for index, name in enumerate(names):
        if name not in GRAPH_FEATURES:
            continue
        values = X[:, index]
        if name in {"bls_period_days", "bls_depth_ppm", "bls_snr", "bls_duration_hours"}:
            values = np.log1p(np.maximum(values, 0.0))
        cols.append(values)
    block = np.vstack(cols).T if cols else X
    mean = np.nanmean(block, axis=0)
    std = np.nanstd(block, axis=0)
    std = np.where(std < 1e-9, 1.0, std)
    return np.nan_to_num((block - mean) / std, nan=0.0)


def _spring_layout(n: int, edges: list[tuple[int, int, float]], seed: int = 7, iterations: int = 90) -> np.ndarray:
    """Deterministic Fruchterman-Reingold layout for a small graph."""
    rng = np.random.default_rng(seed)
    angles = np.linspace(0.0, 2 * np.pi, n, endpoint=False)
    radius = 1.0 if n > 1 else 0.0
    pos = np.column_stack([np.cos(angles), np.sin(angles)]) * radius
    pos += rng.normal(0.0, 0.02, size=pos.shape)
    if n <= 1:
        return pos
    k = np.sqrt(4.0 / n)
    temperature = 0.25
    for _ in range(iterations):
        delta = pos[:, None, :] - pos[None, :, :]
        distance = np.linalg.norm(delta, axis=2)
        distance = np.where(distance < 1e-4, 1e-4, distance)
        displacement = np.zeros_like(pos)
        # Repulsion between every pair.
        repulsion = (k * k) / distance
        np.fill_diagonal(repulsion, 0.0)
        displacement += (delta * (repulsion / distance)[:, :, None]).sum(axis=1)
        # Attraction along weighted edges.
        for a, b, weight in edges:
            vec = pos[a] - pos[b]
            dist = max(float(np.linalg.norm(vec)), 1e-4)
            force = weight * (dist * dist) / k
            step = vec * (force / dist)
            displacement[a] -= step
            displacement[b] += step
        length = np.linalg.norm(displacement, axis=1)
        length = np.where(length < 1e-9, 1.0, length)
        pos += displacement / length[:, None] * np.minimum(length, temperature)[:, None]
        temperature *= 0.97
    pos -= pos.mean(axis=0)
    span = max(float(np.abs(pos).max()), 1e-6)
    return pos / span


def _label_propagation(n: int, edges: list[tuple[int, int, float]], max_iter: int = 60) -> np.ndarray:
    """Weighted label propagation with a deterministic node order."""
    labels = np.arange(n, dtype=int)
    adjacency: list[list[tuple[int, float]]] = [[] for _ in range(n)]
    for a, b, weight in edges:
        adjacency[a].append((b, weight))
        adjacency[b].append((a, weight))
    for _ in range(max_iter):
        changed = False
        for node in range(n):
            if not adjacency[node]:
                continue
            scores: dict[int, float] = {}
            for neighbour, weight in adjacency[node]:
                scores[labels[neighbour]] = scores.get(labels[neighbour], 0.0) + weight
            best = max(scores.items(), key=lambda kv: (kv[1], -kv[0]))[0]
            if best != labels[node]:
                labels[node] = best
                changed = True
        if not changed:
            break
    # Renumber communities by size (largest first) for stable display.
    unique, counts = np.unique(labels, return_counts=True)
    order = unique[np.argsort(-counts, kind="mergesort")]
    remap = {int(old): new for new, old in enumerate(order)}
    return np.asarray([remap[int(value)] for value in labels], dtype=int)


def _modularity(n: int, edges: list[tuple[int, int, float]], community: np.ndarray) -> float:
    total = sum(weight for _, _, weight in edges)
    if total <= 0:
        return 0.0
    internal: dict[int, float] = {}
    degree: dict[int, float] = {}
    for a, b, weight in edges:
        degree[int(community[a])] = degree.get(int(community[a]), 0.0) + weight
        degree[int(community[b])] = degree.get(int(community[b]), 0.0) + weight
        if community[a] == community[b]:
            internal[int(community[a])] = internal.get(int(community[a]), 0.0) + weight
    q = 0.0
    for c, deg in degree.items():
        q += internal.get(c, 0.0) / total - (deg / (2.0 * total)) ** 2
    return float(q)


def build_graph(k: int = 5) -> dict[str, Any]:
    """Build the kNN similarity graph with components and communities."""
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components
    from sklearn.neighbors import NearestNeighbors

    dataset = _load_dataset()
    X_feat: np.ndarray = dataset["X_feat"]
    y: np.ndarray = dataset["y"]
    groups: np.ndarray = dataset["groups"]
    names: list[str] = dataset["feature_names"]
    targets = dataset["targets"]
    n = len(groups)
    if n < 3:
        raise ValueError("Need at least three targets to build a relationship graph.")

    Z = _transform_features(X_feat, names)
    k_eff = min(max(1, k), n - 1)
    neighbours = NearestNeighbors(n_neighbors=k_eff + 1, metric="cosine").fit(Z)
    distances, indices = neighbours.kneighbors(Z)

    edge_weights: dict[tuple[int, int], float] = {}
    for i in range(n):
        for rank in range(1, k_eff + 1):
            j = int(indices[i, rank])
            if i == j:
                continue
            cosine = 1.0 - float(distances[i, rank])
            weight = float(np.clip((1.0 + cosine) / 2.0, 0.0, 1.0))
            key = (min(i, j), max(i, j))
            edge_weights[key] = max(edge_weights.get(key, 0.0), weight)
    edges = [(a, b, w) for (a, b), w in sorted(edge_weights.items())]

    matrix = csr_matrix(
        ([w for _, _, w in edges], ([a for a, _, _ in edges], [b for _, b, _ in edges])),
        shape=(n, n),
    )
    matrix = matrix + matrix.T
    n_components, component_labels = connected_components(matrix, directed=False)
    community = _label_propagation(n, edges)
    modularity = _modularity(n, edges, community)
    layout = _spring_layout(n, edges)

    feature_lookup = {name: i for i, name in enumerate(names)}
    meta_by_target: dict[str, dict[str, Any]] = {}
    if targets is not None and "target_id" in targets.columns:
        meta_by_target = {str(row["target_id"]): row for row in targets.to_dict(orient="records")}

    nodes: list[dict[str, Any]] = []
    for i in range(n):
        target_id = str(groups[i])
        meta = meta_by_target.get(target_id, {})
        depth_ppm = float(X_feat[i, feature_lookup["bls_depth_ppm"]]) if "bls_depth_ppm" in feature_lookup else None
        period = float(X_feat[i, feature_lookup["bls_period_days"]]) if "bls_period_days" in feature_lookup else None
        duration_hours = (
            float(X_feat[i, feature_lookup["bls_duration_hours"]]) if "bls_duration_hours" in feature_lookup else None
        )
        bls_snr = float(X_feat[i, feature_lookup["bls_snr"]]) if "bls_snr" in feature_lookup else None
        nodes.append(
            {
                "id": target_id,
                "label": int(y[i]),
                "label_name": "Confirmed planet" if int(y[i]) == 1 else "False positive",
                "kepoi_name": meta.get("kepoi_name"),
                "kepler_name": meta.get("kepler_name") if isinstance(meta.get("kepler_name"), str) else None,
                "x": round(float(layout[i, 0]), 5),
                "y": round(float(layout[i, 1]), 5),
                "community": int(community[i]),
                "component": int(component_labels[i]),
                "period_days": round(period, 4) if period is not None else None,
                "depth_ppm": round(depth_ppm, 2) if depth_ppm is not None else None,
                "duration_hours": round(duration_hours, 3) if duration_hours is not None else None,
                "bls_snr": round(bls_snr, 2) if bls_snr is not None else None,
            }
        )

    edge_payload = [
        {
            "source": str(groups[a]),
            "target": str(groups[b]),
            "weight": round(float(w), 4),
        }
        for a, b, w in edges
    ]
    community_summary: list[dict[str, Any]] = []
    for c in np.unique(community):
        members = [nodes[i] for i in np.where(community == c)[0]]
        planet_count = sum(1 for m in members if m["label"] == 1)
        community_summary.append(
            {
                "community": int(c),
                "size": len(members),
                "confirmed_planets": planet_count,
                "false_positives": len(members) - planet_count,
                "members": [m["id"] for m in members],
            }
        )
    community_summary.sort(key=lambda item: (-item["size"], item["community"]))

    return {
        "nodes": nodes,
        "edges": edge_payload,
        "summary": {
            "n_nodes": n,
            "n_edges": len(edge_payload),
            "n_components": int(n_components),
            "n_communities": int(len(np.unique(community))),
            "modularity": round(modularity, 4),
            "k_neighbours": k_eff,
            "features_used": [name for name in names if name in GRAPH_FEATURES],
            "edge_weight": "w = (1 + cosine_similarity) / 2 on standardised log-features",
            "algorithms": [
                "k-nearest-neighbour similarity graph (cosine metric)",
                "connected components (scipy.sparse.csgraph)",
                "weighted label propagation communities + Newman modularity",
                "Fruchterman-Reingold spring layout",
            ],
            "caveat": (
                "An edge means two targets have similar engineered features. It is not physical "
                "association evidence and it does not confirm a planet. No Graph Neural Network "
                "is implemented because the dataset is too small to validate one honestly."
            ),
        },
        "communities": community_summary,
        "dataset": {"n_targets": n, "n_confirmed": int(np.sum(y == 1)), "n_false_positive": int(np.sum(y == 0))},
    }
