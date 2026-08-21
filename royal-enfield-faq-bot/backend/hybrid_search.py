"""
Hybrid (keyword + vector) retrieval shared by /api/chat, /api/search, and
(v4) the LangGraph agent pipeline in agent_graph.py.

Per API_CONTRACT.md, hybrid search combines:
  - a vector leg (Chroma similarity search over local HuggingFace embeddings)
  - a keyword leg (BM25 lexical search via `rank_bm25` / LangChain's
    `BM25Retriever`)

into ONE ranked list carrying three genuinely-computed, comparable 0-1
scores per candidate: `vector_score`, `keyword_score`, `combined_score`.

Both endpoints call `hybrid_search()` below so they can never diverge.

v4 note: `hybrid_search()` itself is now a thin wrapper around three
extracted helpers -- `resolve_candidate_universe()`, `vector_leg_scores()`,
`keyword_leg_scores()`, and `fuse_and_rank()` -- so that `agent_graph.py`'s
`retrieve_vector` / `retrieve_keyword` / `combine_rank` graph nodes can each
call the exact same scoring code, split across LangGraph supersteps, without
a second/divergent implementation. `hybrid_search()`'s own signature and
behavior are unchanged.

Category filtering
-------------------
`BM25Retriever` is built over a fixed in-memory document list and has no
notion of Chroma-style metadata filters. To support `category` filtering on
the keyword leg too (not just the vector leg), we precompute one
`BM25Retriever` per category (~9, tiny corpora) plus one global unfiltered
retriever at startup (`build_hybrid_state`), and pick the right one per
request based on the `category` param. This keeps memory small: the corpus
is ~40 short Q&A chunks, so 10 total BM25 retrievers cost almost nothing.

Scoring
-------
For a given query + optional category:
  1. Restrict the candidate universe to the (small) set of documents in
     that category (or all documents if no category is given).
  2. Vector leg: `similarity_search_with_relevance_scores(query, k=n,
     filter={"category": category})` over that universe -> one raw cosine
     relevance score per candidate.
  3. Keyword leg: tokenize the query with the same `preprocess_func` the
     matching `BM25Retriever` was built with, then call
     `vectorizer.get_scores(...)` directly (bypassing the retriever's own
     top-k truncation) to get one raw BM25 score per candidate, aligned by
     document identity (page_content is a stable, effectively-unique key
     here since every chunk is one distinct "Q: ...\nA: ..." pair).
  4. Independently min-max normalize each leg's raw scores over that
     candidate universe into [0, 1].
  5. `combined_score = 0.5 * vector_score + 0.5 * keyword_score`.
  6. Sort by `combined_score` descending and return the top `k`.

Because both legs are evaluated over the *same category-filtered universe*,
a `category` filter genuinely restricts both legs identically -- not just
the vector leg.
"""

from __future__ import annotations

from typing import Dict, List, Optional, Tuple, TypedDict

from langchain_community.retrievers import BM25Retriever
from langchain_core.documents import Document

from faq_loader import load_all_documents


class HybridState(TypedDict):
    vectorstore: object
    documents: List[Document]
    categories: List[str]
    docs_by_category: Dict[str, List[Document]]
    bm25_global: BM25Retriever
    bm25_by_category: Dict[str, BM25Retriever]


class HybridResult(TypedDict):
    document: Document
    vector_score: float
    keyword_score: float
    combined_score: float


def build_hybrid_state(vectorstore) -> HybridState:
    """Precompute everything the hybrid retrieval needs, once at startup.

    Called from main.py's lifespan (after the vector store is ready), so
    this never needs a GROQ_API_KEY / network call -- BM25 and the parsed
    documents are all local/offline.
    """
    documents = load_all_documents()
    categories = sorted({doc.metadata["category"] for doc in documents})

    docs_by_category: Dict[str, List[Document]] = {
        category: [doc for doc in documents if doc.metadata["category"] == category]
        for category in categories
    }

    bm25_global = BM25Retriever.from_documents(documents)
    bm25_by_category = {
        category: BM25Retriever.from_documents(docs)
        for category, docs in docs_by_category.items()
        if docs
    }

    return {
        "vectorstore": vectorstore,
        "documents": documents,
        "categories": categories,
        "docs_by_category": docs_by_category,
        "bm25_global": bm25_global,
        "bm25_by_category": bm25_by_category,
    }


def _minmax_normalize(values: List[float]) -> List[float]:
    """Min-max normalize a list of raw scores into [0, 1].

    If every value is identical, all candidates are equally (ir)relevant:
    treat them as fully relevant (1.0) when that shared value is positive,
    otherwise fully irrelevant (0.0) -- avoids a divide-by-zero while still
    being a real (if degenerate) function of the input, not a stub.
    """
    if not values:
        return []
    lo, hi = min(values), max(values)
    spread = hi - lo
    if spread < 1e-12:
        return [1.0 if hi > 0 else 0.0 for _ in values]
    return [(value - lo) / spread for value in values]


def resolve_candidate_universe(
    state: HybridState, category: Optional[str] = None
) -> Tuple[List[Document], Optional[BM25Retriever], Optional[dict]]:
    """Resolve the (small) candidate document universe for a query.

    Returns `(filtered_docs, bm25, chroma_filter)`:
      - `filtered_docs` -- the documents both legs will be scored over
        (all documents, or just those tagged with `category`).
      - `bm25` -- the matching precomputed `BM25Retriever` (global or
        per-category), or `None` if `category` is unknown/empty.
      - `chroma_filter` -- the Chroma metadata filter to pass to the vector
        leg (`{"category": category}` or `None` for no filter).

    This is cheap (dict lookups only, no scoring), so it's safe to call
    once per graph node (`retrieve_vector`, `retrieve_keyword`,
    `combine_rank`) without duplicating any expensive work.
    """
    if category:
        filtered_docs = state["docs_by_category"].get(category, [])
        bm25 = state["bm25_by_category"].get(category)
        chroma_filter: Optional[dict] = {"category": category}
    else:
        filtered_docs = state["documents"]
        bm25 = state["bm25_global"]
        chroma_filter = None
    return filtered_docs, bm25, chroma_filter


def vector_leg_scores(
    vectorstore,
    query: str,
    filtered_docs: List[Document],
    chroma_filter: Optional[dict],
) -> Dict[str, float]:
    """Raw (un-normalized) vector-leg relevance scores, keyed by
    `page_content`, for every document in `filtered_docs`.

    Used standalone by `retrieve_vector` (the LangGraph vector-retrieval
    node) as well as by `hybrid_search()` below -- same code, either way.
    """
    n = len(filtered_docs)
    if n == 0:
        return {}
    vector_results = vectorstore.similarity_search_with_relevance_scores(
        query, k=n, filter=chroma_filter
    )
    return {doc.page_content: float(score) for doc, score in vector_results}


def keyword_leg_scores(bm25: BM25Retriever, query: str) -> Dict[str, float]:
    """Raw BM25 scores keyed by `page_content` for every document the given
    retriever was built over (bypassing the retriever's own top-k
    truncation so every candidate gets a score, not just its top hits).

    Used standalone by `retrieve_keyword` (the LangGraph keyword-retrieval
    node) as well as by `hybrid_search()` below -- same code, either way.
    """
    processed_query = bm25.preprocess_func(query)
    raw_scores = bm25.vectorizer.get_scores(processed_query)
    return {
        doc.page_content: float(score) for doc, score in zip(bm25.docs, raw_scores)
    }


def fuse_and_rank(
    filtered_docs: List[Document],
    vector_raw_by_content: Dict[str, float],
    keyword_raw_by_content: Dict[str, float],
    k: int,
) -> List[HybridResult]:
    """Independently min-max normalize each leg's raw scores over
    `filtered_docs`, combine them 50/50, and return the top `k` sorted by
    `combined_score` descending.

    Used standalone by `combine_rank` (the LangGraph fusion node) as well
    as by `hybrid_search()` below -- same code, either way.
    """
    vector_values = [vector_raw_by_content.get(doc.page_content, 0.0) for doc in filtered_docs]
    keyword_values = [
        keyword_raw_by_content.get(doc.page_content, 0.0) for doc in filtered_docs
    ]

    vector_norm = _minmax_normalize(vector_values)
    keyword_norm = _minmax_normalize(keyword_values)

    results: List[HybridResult] = []
    for doc, v_score, kw_score in zip(filtered_docs, vector_norm, keyword_norm):
        combined = 0.5 * v_score + 0.5 * kw_score
        results.append(
            {
                "document": doc,
                "vector_score": round(v_score, 4),
                "keyword_score": round(kw_score, 4),
                "combined_score": round(combined, 4),
            }
        )

    results.sort(key=lambda item: item["combined_score"], reverse=True)
    return results[:k]


def hybrid_search(
    state: HybridState,
    query: str,
    category: Optional[str] = None,
    k: int = 5,
) -> List[HybridResult]:
    """Run the hybrid keyword+vector search and return the top `k` results.

    Both legs are computed over the same category-filtered document
    universe, so filtering genuinely constrains both -- not just the
    vector leg.

    A thin wrapper: sequentially calls the same three helpers
    (`resolve_candidate_universe`, `vector_leg_scores` +
    `keyword_leg_scores`, `fuse_and_rank`) that `agent_graph.py`'s graph
    nodes call individually -- there is exactly one implementation of each
    piece of scoring logic, used by both the plain and graph-based paths.
    """
    filtered_docs, bm25, chroma_filter = resolve_candidate_universe(state, category)
    if not filtered_docs or bm25 is None:
        return []

    vector_raw = vector_leg_scores(state["vectorstore"], query, filtered_docs, chroma_filter)
    keyword_raw = keyword_leg_scores(bm25, query)
    return fuse_and_rank(filtered_docs, vector_raw, keyword_raw, k)


def extract_answer(document: Document) -> str:
    """Pull the stored answer text back out of a "Q: ...\nA: ..." chunk."""
    content = document.page_content
    marker = "\nA: "
    idx = content.find(marker)
    if idx == -1:
        return content.strip()
    return content[idx + len(marker) :].strip()
