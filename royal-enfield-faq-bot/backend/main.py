"""
FastAPI backend for the Royal Enfield FAQ RAG chatbot.

Implements exactly the endpoints described in API_CONTRACT.md:

    GET  /api/health
    GET  /api/categories
    POST /api/chat
    POST /api/search
    GET  /api/vectors
    GET  /api/graph/structure   (v4: static LangGraph node/edge layout)
    POST /api/graph/run         (v4: execute the LangGraph agent pipeline)

On startup, loads the persisted Chroma vector store (building it from
backend/data/royal_enfield_faq.md automatically if it doesn't exist yet,
so a fresh clone "just works"), then builds:

  - a small RAG pipeline: hybrid (BM25 + vector) retrieval of the top-k FAQ
    chunks (see hybrid_search.py), optionally restricted to a `category`,
    -> prompt ChatGroq with the retrieved context -> return the generated
    answer + the retrieved sources/scores.
  - the same hybrid retrieval state, reused as-is by /api/search so the two
    endpoints can never diverge on ranking.

Run with:
    uvicorn main:app --reload --port 8000
"""

from __future__ import annotations

import logging
import os
import uuid
from contextlib import asynccontextmanager
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_groq import ChatGroq
from pydantic import BaseModel, field_validator

from agent_graph import build_agent_graph, get_graph_structure, run_agent_graph
from faq_loader import get_or_build_vectorstore
from hybrid_search import build_hybrid_state, extract_answer, hybrid_search
from vector_viz import get_vector_points

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("royal_enfield_faq_bot")

GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
RETRIEVAL_K = 4

SYSTEM_PROMPT = """You are a helpful, concise customer support assistant for Royal Enfield \
motorcycles.

Answer the user's question using ONLY the information contained in the FAQ context below.
- Be accurate, helpful, and to the point.
- Never invent facts that are not present in the context.
- If the context does not contain enough information to answer the question, politely say \
that you don't have that information, and suggest the user contact an authorised Royal \
Enfield dealer or Royal Enfield customer care for further help. Do not guess."""

HUMAN_PROMPT = """FAQ context:
{context}

Question: {question}

Answer the question using only the FAQ context above."""

# Populated on startup, read on each request. Simple module-level dict is
# enough here since FastAPI serves a single process per app instance.
rag_state: dict = {}


# --------------------------------------------------------------------------
# Lifespan: load/build the vector store and RAG chain once at startup
# --------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Loading persisted Chroma vector store (building it if missing)...")
    vectorstore = get_or_build_vectorstore()
    rag_state["vectorstore"] = vectorstore
    logger.info("Vector store ready.")

    logger.info("Building hybrid (BM25 + vector) retrieval state...")
    rag_state["hybrid"] = build_hybrid_state(vectorstore)
    logger.info(
        "Hybrid retrieval ready (%d categories, %d documents).",
        len(rag_state["hybrid"]["categories"]),
        len(rag_state["hybrid"]["documents"]),
    )

    llm = ChatGroq(model=GROQ_MODEL, temperature=0.2)
    prompt = ChatPromptTemplate.from_messages(
        [("system", SYSTEM_PROMPT), ("human", HUMAN_PROMPT)]
    )
    # LCEL RAG chain: prompt -> Groq LLM -> plain string answer.
    # Retrieval happens separately (see /api/chat) so we can also return
    # the retrieved sources + similarity scores alongside the answer.
    rag_state["chain"] = prompt | llm | StrOutputParser()
    logger.info("RAG chain ready (model=%s).", GROQ_MODEL)

    # v4: compile the LangGraph agent pipeline once, reusing the same
    # hybrid retrieval state + RAG chain built above (no second BM25/Chroma
    # build, no second LLM/prompt).
    rag_state["graph"] = build_agent_graph(rag_state["hybrid"], rag_state["chain"], GROQ_MODEL)
    logger.info("LangGraph agent pipeline compiled.")

    yield

    rag_state.clear()


app = FastAPI(title="Royal Enfield FAQ RAG Bot", lifespan=lifespan)

# Permissive dev-only CORS, per API_CONTRACT.md.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------
# Request / response schemas
# --------------------------------------------------------------------------


def _normalize_optional_category(value: Optional[str]) -> Optional[str]:
    """Blank/whitespace-only category is treated as "omitted" (None)."""
    if value is None:
        return None
    value = value.strip()
    return value or None


class ChatRequest(BaseModel):
    question: str
    session_id: Optional[str] = None
    category: Optional[str] = None

    @field_validator("question")
    @classmethod
    def question_must_not_be_empty(cls, value: str) -> str:
        if value is None or not value.strip():
            raise ValueError("question must not be empty")
        return value.strip()

    @field_validator("category")
    @classmethod
    def category_blank_means_omitted(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_optional_category(value)


class SourceItem(BaseModel):
    question: str
    category: str
    score: float
    source_type: str
    source: str


class ChatResponse(BaseModel):
    answer: str
    sources: List[SourceItem]
    session_id: str


class SearchRequest(BaseModel):
    query: str
    category: Optional[str] = None
    k: int = 5

    @field_validator("query")
    @classmethod
    def query_must_not_be_empty(cls, value: str) -> str:
        if value is None or not value.strip():
            raise ValueError("query must not be empty")
        return value.strip()

    @field_validator("category")
    @classmethod
    def category_blank_means_omitted(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_optional_category(value)

    @field_validator("k")
    @classmethod
    def k_must_be_in_range(cls, value: int) -> int:
        if value < 1 or value > 20:
            raise ValueError("k must be between 1 and 20")
        return value


class SearchResultItem(BaseModel):
    question: str
    answer: str
    category: str
    vector_score: float
    keyword_score: float
    combined_score: float
    source_type: str
    source: str


class SearchResponse(BaseModel):
    results: List[SearchResultItem]


class CategoriesResponse(BaseModel):
    categories: List[str]


class VectorPoint(BaseModel):
    id: str
    question: str
    category: str
    x: float
    y: float
    source_type: str
    source: str


class VectorsResponse(BaseModel):
    points: List[VectorPoint]
    categories: List[str]


class GraphRunRequest(BaseModel):
    question: str
    category: Optional[str] = None
    k: int = 4

    @field_validator("question")
    @classmethod
    def question_must_not_be_empty(cls, value: str) -> str:
        if value is None or not value.strip():
            raise ValueError("question must not be empty")
        return value.strip()

    @field_validator("category")
    @classmethod
    def category_blank_means_omitted(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_optional_category(value)

    @field_validator("k")
    @classmethod
    def k_must_be_in_range(cls, value: int) -> int:
        if value < 1 or value > 20:
            raise ValueError("k must be between 1 and 20")
        return value


class AppValidationError(Exception):
    """A request-level validation error only knowable at runtime (e.g. an
    unknown `category` value, checked against the categories actually
    present in the vector store) -- reported with the same `{"error": ...}`
    / 422 shape as pydantic validation errors, per API_CONTRACT.md."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


# --------------------------------------------------------------------------
# Error handlers -> always {"error": "..."} per API_CONTRACT.md
# --------------------------------------------------------------------------


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    message = "Invalid request."
    errors = exc.errors()
    if errors:
        raw_message = str(errors[0].get("msg", message))
        prefix = "Value error, "
        if raw_message.startswith(prefix):
            raw_message = raw_message[len(prefix) :]
        message = raw_message
    return JSONResponse(status_code=422, content={"error": message})


@app.exception_handler(AppValidationError)
async def app_validation_error_handler(
    request: Request, exc: AppValidationError
) -> JSONResponse:
    return JSONResponse(status_code=422, content={"error": exc.message})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error while processing %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500, content={"error": str(exc) or "Internal server error"}
    )


# --------------------------------------------------------------------------
# Endpoints
# --------------------------------------------------------------------------


def _require_known_category(category: Optional[str]) -> None:
    """Validate `category` against the categories actually present in the
    vector store, per API_CONTRACT.md (both /api/chat and /api/search)."""
    if category is None:
        return
    hybrid = rag_state.get("hybrid")
    known = hybrid["categories"] if hybrid else []
    if category not in known:
        raise AppValidationError(f"Unknown category: {category}")


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok"}


@app.get("/api/categories", response_model=CategoriesResponse)
async def get_categories() -> CategoriesResponse:
    hybrid = rag_state.get("hybrid")
    if hybrid is None:
        raise RuntimeError("Hybrid retrieval state is not initialized yet")
    return CategoriesResponse(categories=hybrid["categories"])


@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    session_id = payload.session_id or str(uuid.uuid4())
    _require_known_category(payload.category)

    hybrid = rag_state.get("hybrid")
    chain = rag_state.get("chain")
    if hybrid is None or chain is None:
        raise RuntimeError("RAG pipeline is not initialized yet")

    results = hybrid_search(
        hybrid, payload.question, category=payload.category, k=RETRIEVAL_K
    )

    # hybrid_search() already returns results sorted by combined_score
    # descending, so sources are already in the contract's required order.
    sources = [
        SourceItem(
            question=result["document"].metadata.get(
                "question", result["document"].page_content
            ),
            category=result["document"].metadata.get("category", ""),
            score=result["combined_score"],
            source_type=result["document"].metadata.get("source_type", ""),
            source=result["document"].metadata.get("source", ""),
        )
        for result in results
    ]

    if results:
        context = "\n\n".join(result["document"].page_content for result in results)
    else:
        context = "No relevant FAQ context was found for this question."

    answer = await chain.ainvoke({"context": context, "question": payload.question})

    return ChatResponse(answer=answer.strip(), sources=sources, session_id=session_id)


@app.post("/api/search", response_model=SearchResponse)
async def search(payload: SearchRequest) -> SearchResponse:
    _require_known_category(payload.category)

    hybrid = rag_state.get("hybrid")
    if hybrid is None:
        raise RuntimeError("Hybrid retrieval state is not initialized yet")

    results = hybrid_search(hybrid, payload.query, category=payload.category, k=payload.k)

    items = [
        SearchResultItem(
            question=result["document"].metadata.get("question", ""),
            answer=extract_answer(result["document"]),
            category=result["document"].metadata.get("category", ""),
            vector_score=result["vector_score"],
            keyword_score=result["keyword_score"],
            combined_score=result["combined_score"],
            source_type=result["document"].metadata.get("source_type", ""),
            source=result["document"].metadata.get("source", ""),
        )
        for result in results
    ]
    # hybrid_search() already sorts by combined_score descending.
    return SearchResponse(results=items)


@app.get("/api/vectors", response_model=VectorsResponse)
async def get_vectors() -> VectorsResponse:
    vectorstore = rag_state.get("vectorstore")
    if vectorstore is None:
        raise RuntimeError("Vector store is not initialized yet")

    points, categories = get_vector_points(vectorstore)
    return VectorsResponse(
        points=[VectorPoint(**point) for point in points],
        categories=categories,
    )


@app.get("/api/graph/structure")
async def graph_structure() -> dict:
    """Static LangGraph node/edge layout (v4), introspected from the
    compiled graph -- see agent_graph.get_graph_structure(). No execution,
    no LLM call."""
    graph = rag_state.get("graph")
    if graph is None:
        raise RuntimeError("Agent graph is not initialized yet")
    return get_graph_structure(graph)


@app.post("/api/graph/run")
async def graph_run(payload: GraphRunRequest) -> dict:
    """Execute the LangGraph agent pipeline (v4) for a real question and
    return the structure + per-node execution trace + ranked chunks +
    final answer, per API_CONTRACT.md section 7."""
    _require_known_category(payload.category)

    graph = rag_state.get("graph")
    if graph is None:
        raise RuntimeError("Agent graph is not initialized yet")

    return await run_agent_graph(
        graph, payload.question, category=payload.category, k=payload.k
    )
