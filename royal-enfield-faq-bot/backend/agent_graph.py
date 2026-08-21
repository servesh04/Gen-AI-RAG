"""
LangGraph agent pipeline for GET /api/graph/structure and POST /api/graph/run.

Per API_CONTRACT.md v4, this expresses the exact same retrieval+generation
logic `/api/chat` and `/api/search` use, just wired as a real `langgraph`
`StateGraph` so its execution can be introspected/visualized:

    START --> retrieve_vector   -----> combine_rank --> generate --> END
    START --> retrieve_keyword -----^

`retrieve_vector` and `retrieve_keyword` fan out from START and run in the
same superstep (order 0); `combine_rank` waits for both (order 1); then
`generate` runs (order 2).

No scoring/generation logic is reimplemented here:
  - `retrieve_vector` / `retrieve_keyword` / `combine_rank` call the exact
    same helpers `hybrid_search()` (hybrid_search.py) calls internally --
    `resolve_candidate_universe`, `vector_leg_scores`, `keyword_leg_scores`,
    `fuse_and_rank` -- just split across graph nodes/supersteps instead of
    being called in one function body.
  - `generate` invokes the exact same LCEL chain (`prompt | llm |
    StrOutputParser()`) `/api/chat` uses, built once in main.py's lifespan
    and passed in here.

The graph is built by `build_agent_graph(hybrid_state, chain, model_name)`,
called once from main.py's lifespan (reusing the already-built hybrid
retrieval state and RAG chain -- nothing here rebuilds BM25/Chroma/the LLM
a second time). `get_graph_structure()` introspects the compiled graph via
its `get_graph()` API (a `langchain_core.runnables.graph.Graph`, exposing
`.nodes` / `.edges`) rather than hand-listing nodes/edges separately, so the
structure can never drift from the graph's real shape. `run_agent_graph()`
executes it end-to-end for a real question and assembles everything
`POST /api/graph/run` needs.
"""

from __future__ import annotations

import operator
import time
from typing import Any, Dict, List, Optional, TypedDict

from typing_extensions import Annotated

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph

from hybrid_search import (
    HybridState,
    extract_answer,
    fuse_and_rank,
    keyword_leg_scores,
    resolve_candidate_universe,
    vector_leg_scores,
)

# --------------------------------------------------------------------------
# Node id -> {"label", "kind"} per API_CONTRACT.md section 6's example.
# LangGraph's implicit start/end node ids (`__start__` / `__end__`) are
# remapped to the contract's "start" / "end" ids.
# --------------------------------------------------------------------------

_ID_REMAP = {"__start__": "start", "__end__": "end"}

_NODE_META: Dict[str, Dict[str, str]] = {
    "start": {"label": "Query", "kind": "control"},
    "retrieve_vector": {"label": "Vector Retrieval (Chroma)", "kind": "retrieval"},
    "retrieve_keyword": {"label": "Keyword Retrieval (BM25)", "kind": "retrieval"},
    "combine_rank": {"label": "Fuse & Rank", "kind": "fusion"},
    "generate": {"label": "Generate Answer (Groq)", "kind": "generation"},
    "end": {"label": "Response", "kind": "control"},
}

# Canonical display order (matches the contract's example) -- used only to
# sort the introspected nodes/edges deterministically; the *content* always
# comes from introspection, never from a hand-maintained list.
_CANONICAL_ORDER = [
    "start",
    "retrieve_vector",
    "retrieve_keyword",
    "combine_rank",
    "generate",
    "end",
]


class TraceEntry(TypedDict):
    node_id: str
    order: int
    duration_ms: int
    summary: str


class GraphState(TypedDict):
    """Shared state threaded through the compiled LangGraph.

    `trace` is written by multiple nodes across supersteps (retrieve_vector
    and retrieve_keyword both write it in the same superstep), so it uses
    an additive reducer (`operator.add`) -- every node appends exactly one
    entry rather than overwriting the list.
    """

    question: str
    category: Optional[str]
    k: int
    vector_scores: Dict[str, float]
    keyword_scores: Dict[str, float]
    chunks: List[dict]
    context: str
    answer: str
    trace: Annotated[List[TraceEntry], operator.add]


def _filter_description(category: Optional[str]) -> str:
    return category if category else "none"


def build_agent_graph(
    hybrid_state: HybridState, chain, model_name: str
) -> CompiledStateGraph:
    """Build and compile the LangGraph `StateGraph` once.

    `hybrid_state` and `chain` are the SAME objects main.py's lifespan
    already built for `/api/chat` and `/api/search` (via
    `hybrid_search.build_hybrid_state` and `prompt | llm | StrOutputParser()`)
    -- nothing here rebuilds the vector store, BM25 retrievers, or the LLM.
    """

    def retrieve_vector(state: GraphState) -> dict:
        started = time.perf_counter()
        filtered_docs, _bm25, chroma_filter = resolve_candidate_universe(
            hybrid_state, state.get("category")
        )
        vector_raw = vector_leg_scores(
            hybrid_state["vectorstore"], state["question"], filtered_docs, chroma_filter
        )
        duration_ms = (time.perf_counter() - started) * 1000
        entry: TraceEntry = {
            "node_id": "retrieve_vector",
            "order": 0,
            "duration_ms": round(duration_ms),
            "summary": (
                f"Vector search over {len(filtered_docs)} chunks "
                f"(filter: {_filter_description(state.get('category'))})."
            ),
        }
        return {"vector_scores": vector_raw, "trace": [entry]}

    def retrieve_keyword(state: GraphState) -> dict:
        started = time.perf_counter()
        filtered_docs, bm25, _chroma_filter = resolve_candidate_universe(
            hybrid_state, state.get("category")
        )
        keyword_raw = (
            keyword_leg_scores(bm25, state["question"]) if bm25 is not None else {}
        )
        duration_ms = (time.perf_counter() - started) * 1000
        entry: TraceEntry = {
            "node_id": "retrieve_keyword",
            "order": 0,
            "duration_ms": round(duration_ms),
            "summary": (
                f"BM25 search over {len(filtered_docs)} chunks "
                f"(filter: {_filter_description(state.get('category'))})."
            ),
        }
        return {"keyword_scores": keyword_raw, "trace": [entry]}

    def combine_rank(state: GraphState) -> dict:
        started = time.perf_counter()
        filtered_docs, _bm25, _chroma_filter = resolve_candidate_universe(
            hybrid_state, state.get("category")
        )
        results = fuse_and_rank(
            filtered_docs, state["vector_scores"], state["keyword_scores"], state["k"]
        )
        if results:
            context = "\n\n".join(result["document"].page_content for result in results)
        else:
            context = "No relevant FAQ context was found for this question."
        duration_ms = (time.perf_counter() - started) * 1000
        entry: TraceEntry = {
            "node_id": "combine_rank",
            "order": 1,
            "duration_ms": round(duration_ms),
            "summary": f"Fused vector + keyword scores into {len(results)} ranked chunks.",
        }
        return {"chunks": results, "context": context, "trace": [entry]}

    async def generate(state: GraphState) -> dict:
        started = time.perf_counter()
        answer = await chain.ainvoke(
            {"context": state["context"], "question": state["question"]}
        )
        answer = answer.strip()
        duration_ms = (time.perf_counter() - started) * 1000
        word_count = len(answer.split())
        entry: TraceEntry = {
            "node_id": "generate",
            "order": 2,
            "duration_ms": round(duration_ms),
            "summary": f"Groq ({model_name}) generated a {word_count}-word answer.",
        }
        return {"answer": answer, "trace": [entry]}

    graph = StateGraph(GraphState)
    graph.add_node("retrieve_vector", retrieve_vector)
    graph.add_node("retrieve_keyword", retrieve_keyword)
    graph.add_node("combine_rank", combine_rank)
    graph.add_node("generate", generate)

    graph.add_edge(START, "retrieve_vector")
    graph.add_edge(START, "retrieve_keyword")
    graph.add_edge("retrieve_vector", "combine_rank")
    graph.add_edge("retrieve_keyword", "combine_rank")
    graph.add_edge("combine_rank", "generate")
    graph.add_edge("generate", END)

    return graph.compile()


def _canonical_index(node_id: str) -> int:
    try:
        return _CANONICAL_ORDER.index(node_id)
    except ValueError:
        return len(_CANONICAL_ORDER)


def get_graph_structure(compiled_graph: CompiledStateGraph) -> Dict[str, List[dict]]:
    """Introspect the compiled graph's real nodes/edges (via its
    `get_graph()` API -- a `langchain_core.runnables.graph.Graph` exposing
    `.nodes` / `.edges`) and map them to the `{"id", "label", "kind"}` /
    `{"from", "to"}` shapes API_CONTRACT.md section 6 wants.

    Nothing here is hand-listed independently of the graph: the set of ids
    comes straight from `compiled_graph.get_graph()`; only the id remapping
    (`__start__`/`__end__` -> `start`/`end`) and the label/kind metadata
    (purely cosmetic, per the contract's example) are supplied locally.
    """
    runnable_graph = compiled_graph.get_graph()

    nodes: List[dict] = []
    for raw_id in runnable_graph.nodes:
        node_id = _ID_REMAP.get(raw_id, raw_id)
        meta = _NODE_META.get(node_id, {"label": node_id, "kind": "control"})
        nodes.append({"id": node_id, "label": meta["label"], "kind": meta["kind"]})
    nodes.sort(key=lambda node: _canonical_index(node["id"]))

    edges: List[dict] = []
    for edge in runnable_graph.edges:
        source = _ID_REMAP.get(edge.source, edge.source)
        target = _ID_REMAP.get(edge.target, edge.target)
        edges.append({"from": source, "to": target})
    edges.sort(key=lambda edge: (_canonical_index(edge["from"]), _canonical_index(edge["to"])))

    return {"nodes": nodes, "edges": edges}


async def run_agent_graph(
    compiled_graph: CompiledStateGraph,
    question: str,
    category: Optional[str] = None,
    k: int = 4,
) -> Dict[str, Any]:
    """Run the compiled graph for one question and assemble the full
    `POST /api/graph/run` response shape (minus the pydantic wrapping,
    done in main.py): structure, trace, ranked chunks, answer, and total
    wall-clock duration.
    """
    started = time.perf_counter()
    result = await compiled_graph.ainvoke(
        {
            "question": question,
            "category": category,
            "k": k,
            "vector_scores": {},
            "keyword_scores": {},
            "chunks": [],
            "context": "",
            "answer": "",
            "trace": [],
        }
    )
    total_duration_ms = round((time.perf_counter() - started) * 1000)

    structure = get_graph_structure(compiled_graph)

    trace = sorted(result["trace"], key=lambda entry: entry["order"])

    chunks = [
        {
            "question": item["document"].metadata.get("question", ""),
            "answer": extract_answer(item["document"]),
            "category": item["document"].metadata.get("category", ""),
            "vector_score": item["vector_score"],
            "keyword_score": item["keyword_score"],
            "combined_score": item["combined_score"],
            "source_type": item["document"].metadata.get("source_type", ""),
            "source": item["document"].metadata.get("source", ""),
        }
        for item in result["chunks"]
    ]

    return {
        "nodes": structure["nodes"],
        "edges": structure["edges"],
        "trace": trace,
        "chunks": chunks,
        "answer": result["answer"],
        "total_duration_ms": total_duration_ms,
    }
