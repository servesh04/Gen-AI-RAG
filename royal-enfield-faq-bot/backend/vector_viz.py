"""
2D PCA projection of the Chroma vector store, for GET /api/vectors.

PCA is implemented from scratch with plain numpy (no scikit-learn, which
would be a heavy dependency added just for this one endpoint -- numpy is
already pulled in transitively by torch/sentence-transformers):

    1. Mean-center the embedding matrix.
    2. Take its SVD: centered = U @ diag(S) @ Vt
    3. Project onto the top-2 rows of Vt (the top-2 principal directions).

This is mathematically equivalent to PCA via the covariance matrix's
eigenvectors, just computed via SVD (more numerically stable, and exactly
what scikit-learn's PCA does under the hood).
"""

from __future__ import annotations

from typing import Any, Dict, List, Tuple

import numpy as np


def pca_2d(embeddings: np.ndarray) -> np.ndarray:
    """Project an (n_samples, n_features) matrix down to (n_samples, 2)."""
    if embeddings.shape[0] == 0:
        return np.zeros((0, 2))

    mean = embeddings.mean(axis=0)
    centered = embeddings - mean

    # full_matrices=False keeps this cheap: Vt is (min(n, d), d).
    _u, _s, vt = np.linalg.svd(centered, full_matrices=False)

    n_components = min(2, vt.shape[0])
    components = vt[:n_components]  # (n_components, n_features)
    projected = centered @ components.T  # (n_samples, n_components)

    if n_components < 2:
        # Degenerate corpus (e.g. a single point): pad with zeros so callers
        # always get an (n, 2) array.
        padding = np.zeros((projected.shape[0], 2 - n_components))
        projected = np.hstack([projected, padding])

    return projected


def get_vector_points(vectorstore) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Pull every stored vector + metadata out of Chroma and project to 2D.

    Returns (points, categories) where `points` matches the
    GET /api/vectors `points` shape and `categories` is the sorted list of
    distinct categories found in the collection.
    """
    collection = vectorstore._collection
    data = collection.get(include=["embeddings", "metadatas", "documents"])

    ids = data.get("ids") or []
    embeddings = data.get("embeddings")
    metadatas = data.get("metadatas") or []

    if embeddings is None or len(ids) == 0:
        return [], []

    matrix = np.array(embeddings, dtype=float)
    projected = pca_2d(matrix)

    points: List[Dict[str, Any]] = []
    for i, (doc_id, metadata) in enumerate(zip(ids, metadatas)):
        metadata = metadata or {}
        points.append(
            {
                "id": str(doc_id),
                "question": metadata.get("question", ""),
                "category": metadata.get("category", ""),
                "x": float(projected[i, 0]),
                "y": float(projected[i, 1]),
                "source_type": metadata.get("source_type", ""),
                "source": metadata.get("source", ""),
            }
        )

    categories = sorted({metadata.get("category", "") for metadata in metadatas if metadata})
    return points, categories
