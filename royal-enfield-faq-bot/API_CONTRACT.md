# API Contract — Royal Enfield FAQ RAG Bot (v4)

Both the `backend/` and `frontend/` implementations MUST conform to this contract exactly.
Do not rename fields, change status codes, or change the base path without updating this file.

**v2 changes:** `POST /api/chat` gained an optional `category` filter and each source now
carries its `category`; three new endpoints were added — `GET /api/categories`,
`POST /api/search` (hybrid keyword+vector search explorer), and `GET /api/vectors`
(2D projection of the vector store for visualization). v1 endpoints/fields are unchanged
otherwise — this is an additive, backward-compatible revision.

**v3 changes:** the knowledge base is no longer markdown-only. `backend/data/` now also
contains a CSV spare-parts price list (`spare_parts_price_list.csv`), a plain-text extended
warranty terms document (`extended_warranty_terms.txt`), and a PDF owner's-manual excerpt
(`classic_350_service_schedule.pdf`), each ingested via a dedicated LangChain document loader
alongside the existing markdown Q&A parser. Every retrieved chunk — in `/api/chat`'s `sources`,
`/api/search`'s `results`, and `/api/vectors`'s `points` — now additionally carries `source_type`
and `source`. The existing `question` field is retained on all three (no rename, staying
backward-compatible) but its meaning generalizes slightly: for markdown chunks it's still the
literal FAQ question; for CSV/PDF/text chunks it's a short synthesized label describing that
chunk (e.g. a CSV row's part name, or a PDF/text chunk's short heading/opening phrase) — treat
it simply as "the display label for this source", not necessarily a literal question. `category`
is still populated for every chunk regardless of source type (CSV/PDF/text chunks are tagged
with whichever existing category fits their content — no new categories were required).
Additive, backward-compatible revision — no v1/v2 fields were removed or renamed.

**v4 changes:** the RAG pipeline is now also expressed as an explicit **LangGraph** `StateGraph`
(`backend/agent_graph.py`) with distinct nodes for the vector-retrieval leg, the keyword-retrieval
leg, score fusion, and answer generation — the SAME scoring/generation logic `/api/chat` and
`/api/search` use (no duplicated/divergent implementation), just wired as a graph so its execution
can be introspected and visualized. Two new endpoints were added: `GET /api/graph/structure`
(the static node/edge layout, for drawing the diagram before anything runs) and `POST
/api/graph/run` (executes the graph for a real question and returns a per-node execution trace
plus the retrieved chunks and final answer — "how the agent produced this chunk and this
response"). v1-v3 endpoints/fields are completely unchanged. Additive, backward-compatible revision.

## Base URL

- Backend dev server: `http://localhost:8000`
- All endpoints are under prefix `/api`
- Backend MUST enable permissive CORS for local development (allow origin `*`, methods `GET,POST,OPTIONS`, headers `*`) so the frontend (Vite dev server, default `http://localhost:5173`) can call it directly.

## Endpoints

### 1. Health check

`GET /api/health`

Response `200 OK`:
```json
{ "status": "ok" }
```

### 2. List categories

`GET /api/categories`

Returns the distinct metadata categories present in the vector store (derived from the FAQ
document's `## ` section headings), for populating a filter dropdown.

Response `200 OK`:
```json
{ "categories": ["Models & Range", "Pricing, Booking & Delivery", "Warranty & Service"] }
```
- `categories` (array of strings) — sorted alphabetically. Not paginated (small, fixed set).

### 3. Ask a question (RAG chat)

`POST /api/chat`

Request body:
```json
{
  "question": "What is the warranty on a new Royal Enfield?",
  "session_id": "optional-string-uuid-or-omit",
  "category": "optional-exact-category-string-or-omit"
}
```
- `question` (string, required, non-empty)
- `session_id` (string, optional) — if omitted, backend generates a new one and returns it. Frontend should persist and re-send it on subsequent turns of the same conversation (backend may use it to keep short chat history/context, but is not required to).
- `category` (string, optional) — when present, MUST exactly match one of the strings returned by `GET /api/categories`. Restricts retrieval (both the keyword and vector legs of hybrid search) to FAQ chunks tagged with that category via Chroma metadata filtering. Omit/null means search all categories.

Response `200 OK`:
```json
{
  "answer": "New Royal Enfield motorcycles come with a standard warranty of 3 years or 40,000 km, whichever is earlier.",
  "sources": [
    {
      "question": "What is the standard warranty period on a new Royal Enfield?",
      "category": "Warranty & Service",
      "score": 0.87,
      "source_type": "markdown",
      "source": "royal_enfield_faq.md"
    }
  ],
  "session_id": "generated-or-echoed-uuid"
}
```
- `answer` (string) — the generated answer, grounded in retrieved context from any document type. If the question is unrelated to Royal Enfield / not answerable from the knowledge base (or a `category` filter excludes any relevant chunk), `answer` should politely say so instead of hallucinating.
- `sources` (array, may be empty) — the chunks retrieved via hybrid search (keyword + vector) and used as context, each with a display `question` label, its `category`, a combined relevance `score` (0-1, higher = more relevant), its `source_type` (one of `"markdown"`, `"csv"`, `"text"`, `"pdf"`), and `source` (the originating filename in `backend/data/`). Order by descending relevance.
- `session_id` (string) — always returned, echo of the request's `session_id` or a freshly generated one.

Error response (validation error, e.g. empty question, or unknown `category`) — `422 Unprocessable Entity`:
```json
{ "error": "question must not be empty" }
```

Error response (server/LLM/vector-store failure) — `500 Internal Server Error`:
```json
{ "error": "human-readable message describing what went wrong" }
```

All error responses use the shape `{ "error": string }` — the frontend should look for this exact field when handling non-2xx responses.

### 4. Hybrid search explorer

`POST /api/search`

A transparent, non-generative endpoint: runs the same hybrid retrieval `/api/chat` uses
internally, but returns the raw ranked chunks with a per-leg score breakdown instead of an
LLM-generated answer. Intended to power a "search explorer" UI that demonstrates hybrid
keyword+vector search and metadata filtering directly.

Request body:
```json
{
  "query": "warranty claim process",
  "category": "optional-exact-category-string-or-omit",
  "k": 5
}
```
- `query` (string, required, non-empty)
- `category` (string, optional) — same semantics as in `/api/chat`.
- `k` (integer, optional, default 5, range 1-20) — number of results to return.

Response `200 OK`:
```json
{
  "results": [
    {
      "question": "What is the standard warranty period on a new Royal Enfield?",
      "answer": "New Royal Enfield motorcycles come with a standard warranty of 3 years or 40,000 km...",
      "category": "Warranty & Service",
      "vector_score": 0.81,
      "keyword_score": 0.62,
      "combined_score": 0.74,
      "source_type": "markdown",
      "source": "royal_enfield_faq.md"
    }
  ]
}
```
- All three scores are normalized to 0-1 (higher = more relevant) so they're directly comparable/plottable in the UI. `results` is sorted by `combined_score` descending.
- `source_type` (one of `"markdown"`, `"csv"`, `"text"`, `"pdf"`) and `source` (originating filename) identify which document and loader produced this chunk — same semantics as in `/api/chat`'s `sources`. `answer` is the chunk's stored answer/body text regardless of source type (e.g. for a CSV row this is a rendering of that row's fields, for a PDF/text chunk it's that chunk's text).
- Validation error (empty query, `k` out of range, unknown category) → `422 {"error": "..."}`. Server error → `500 {"error": "..."}` — same shape as `/api/chat`.

### 5. Vector store visualization data

`GET /api/vectors`

Returns every chunk in the vector store projected down to 2D (via PCA over the embedding
matrix) so the frontend can render a scatter-plot view of the whole knowledge base.

Response `200 OK`:
```json
{
  "points": [
    {
      "id": "doc-0",
      "question": "What is the standard warranty period on a new Royal Enfield?",
      "category": "Warranty & Service",
      "x": 0.42,
      "y": -1.13,
      "source_type": "markdown",
      "source": "royal_enfield_faq.md"
    }
  ],
  "categories": ["Models & Range", "Pricing, Booking & Delivery", "Warranty & Service"]
}
```
- `points` (array) — one entry per indexed chunk, across ALL document types/loaders. `x`/`y` are the 2D PCA projection of that chunk's embedding vector (unbounded floats, NOT normalized to 0-1 — the frontend should compute its own axis domain from the returned data, e.g. min/max with padding). `source_type`/`source` — same semantics as in `/api/chat`/`/api/search`, lets the frontend facet or badge points by document type in addition to coloring by `category`.
- `categories` — same sorted list as `GET /api/categories`, included here too so the viz page doesn't need a second round trip.
- No request body/params. This endpoint is read-only and always reflects the currently loaded vector store.

### 6. Agent graph structure

`GET /api/graph/structure`

Returns the static LangGraph node/edge layout — no execution, no LLM call — so the frontend can
render the pipeline diagram immediately on page load, before the user runs any query.

Response `200 OK`:
```json
{
  "nodes": [
    { "id": "start", "label": "Query", "kind": "control" },
    { "id": "retrieve_vector", "label": "Vector Retrieval (Chroma)", "kind": "retrieval" },
    { "id": "retrieve_keyword", "label": "Keyword Retrieval (BM25)", "kind": "retrieval" },
    { "id": "combine_rank", "label": "Fuse & Rank", "kind": "fusion" },
    { "id": "generate", "label": "Generate Answer (Groq)", "kind": "generation" },
    { "id": "end", "label": "Response", "kind": "control" }
  ],
  "edges": [
    { "from": "start", "to": "retrieve_vector" },
    { "from": "start", "to": "retrieve_keyword" },
    { "from": "retrieve_vector", "to": "combine_rank" },
    { "from": "retrieve_keyword", "to": "combine_rank" },
    { "from": "combine_rank", "to": "generate" },
    { "from": "generate", "to": "end" }
  ]
}
```
- `nodes[].kind` is one of `"control"`, `"retrieval"`, `"fusion"`, `"generation"` — a hint for
  how the frontend colors/groups node types in the diagram (not tied to any particular palette).
- This structure MUST reflect the actual compiled LangGraph's nodes/edges (introspected from it,
  not hand-duplicated and left to drift) — if the graph's shape ever changes, this endpoint's
  response changes with it automatically.
- No request body/params.

### 7. Run the agent graph

`POST /api/graph/run`

Executes the LangGraph pipeline for a real question end-to-end and returns a full trace of what
each node did, alongside the retrieved chunks and the final generated answer — this is the "how
the agent works, and the chunk + response it produced" view.

Request body:
```json
{
  "question": "What is the recommended tyre pressure?",
  "category": "optional-exact-category-string-or-omit",
  "k": 4
}
```
- `question` (string, required, non-empty)
- `category` (string, optional) — same semantics as `/api/chat`/`/api/search`; unknown category → `422`.
- `k` (integer, optional, default 4, range 1-20) — how many fused chunks reach the `generate` node.

Response `200 OK`:
```json
{
  "nodes": [ "...same shape as GET /api/graph/structure's nodes..." ],
  "edges": [ "...same shape as GET /api/graph/structure's edges..." ],
  "trace": [
    {
      "node_id": "retrieve_vector",
      "order": 0,
      "duration_ms": 42,
      "summary": "Vector search over 74 chunks (filter: none)."
    },
    {
      "node_id": "retrieve_keyword",
      "order": 0,
      "duration_ms": 8,
      "summary": "BM25 search over 74 chunks (filter: none)."
    },
    {
      "node_id": "combine_rank",
      "order": 1,
      "duration_ms": 1,
      "summary": "Fused vector + keyword scores into 4 ranked chunks."
    },
    {
      "node_id": "generate",
      "order": 2,
      "duration_ms": 812,
      "summary": "Groq (openai/gpt-oss-120b) generated a 38-word answer."
    }
  ],
  "chunks": [
    {
      "question": "What fuel type do Royal Enfield motorcycles require?",
      "answer": "...",
      "category": "Mileage, Fuel & Performance",
      "vector_score": 0.81,
      "keyword_score": 0.62,
      "combined_score": 0.74,
      "source_type": "markdown",
      "source": "royal_enfield_faq.md"
    }
  ],
  "answer": "The recommended cold tyre pressure is...",
  "total_duration_ms": 863
}
```
- `nodes`/`edges` are included again here (identical shape/content to `GET /api/graph/structure`)
  so the frontend can render the diagram from this single response without a second round trip.
- `trace` — one entry per node execution, in the order the graph actually ran them. `order` is a
  0-indexed "superstep" number: `retrieve_vector` and `retrieve_keyword` share `order: 0` because
  LangGraph runs them as parallel branches from the start node; `combine_rank` waits for both
  (`order: 1`); `generate` runs last (`order: 2`). The frontend can use `order` to animate/stagger
  nodes that ran in parallel together, then step to the next order. `duration_ms` and `summary`
  must reflect genuine measured execution, not placeholders.
- `chunks` — the fused, ranked chunks that reached the `generate` node, same item shape as
  `/api/search`'s `results` (including `source_type`/`source`), in descending `combined_score` order.
- `answer` — the final LLM-generated answer (same generation logic as `/api/chat`).
- `total_duration_ms` — wall-clock time for the whole graph run.
- Validation error (empty question, `k` out of range, unknown category) → `422 {"error": "..."}`.
  Server error (e.g. Groq failure) → `500 {"error": "..."}` — same shape as every other endpoint.

## Notes for implementers

- Backend: FastAPI, LangChain, ChromaDB (persistent local store), GROQ API via `langchain-groq` for the LLM. Since GROQ does not provide an embeddings endpoint, use a local embedding model (`sentence-transformers/all-MiniLM-L6-v2` via `langchain-huggingface`) for indexing/retrieval. Hybrid search = a keyword/lexical leg (BM25) + the existing vector leg (Chroma), combined into one ranked list; use LangChain's retriever abstractions for this (e.g. `BM25Retriever` + the Chroma retriever, combined via `EnsembleRetriever` and/or manually normalized+weighted scores) — implementer's choice of exact combination method, as long as `/api/search`'s three score fields are all genuinely computed (not stubbed) and `category` metadata filtering actually restricts both legs.
- Agent graph (v4): implement with the real `langgraph` package (`StateGraph`, `START`, `END`), not a hand-rolled imitation. Split the existing `hybrid_search()` internals into a vector-leg function and a keyword-leg function that each write to their own key in a shared graph state (e.g. `vector_scores`, `keyword_scores`) — both must call the exact same scoring code `/api/search`/`/api/chat` rely on (factor shared pieces out rather than reimplementing), so nothing can drift between the plain hybrid-search path and the graph path. `combine_rank` reuses the same min-max-normalize-and-fuse logic already in `hybrid_search.py`. `generate` reuses the same prompt/LLM call `/api/chat` uses. Derive `GET /api/graph/structure`'s nodes/edges by introspecting the compiled graph object (e.g. its `get_graph()`-style API) rather than hand-listing them separately, so the endpoint can't drift from the graph's real shape.
- Multi-document-type ingestion: `backend/data/` holds one file per source type — `royal_enfield_faq.md` (custom Q&A parser, unchanged), `spare_parts_price_list.csv` (LangChain `CSVLoader`, one Document per row), `extended_warranty_terms.txt` (LangChain `TextLoader`, then split into paragraph-sized chunks), `classic_350_service_schedule.pdf` (LangChain `PyPDFLoader`, extracts real text — this PDF is a genuine text-layer PDF, not a scanned image, so no OCR is needed). Every chunk from every loader must end up in the SAME Chroma collection with consistent metadata: `category` (assign CSV/PDF/text chunks to whichever existing category from `GET /api/categories` fits their content — no new categories needed), `question` (a display label, per the v3 changelog above), `source_type`, and `source`. The BM25 keyword leg and its per-category retrievers (built in v2) must be rebuilt over this full multi-type document set, not just the markdown subset.
- Frontend: React + Vite (modern component-based UI, no legacy static-HTML approach), a chat-style UI themed around Royal Enfield branding, calling the above endpoints via `fetch`. **Default theme is LIGHT** — Royal Enfield's maroon/gold/black palette should be adapted for a light background (e.g. cream/off-white surface, deep maroon or brass as primary accent, charcoal text) so the brand colors stay legible instead of muddy-on-dark. The backend base URL should be a single configurable value (Vite env var, e.g. `VITE_API_BASE_URL`, defaulting to `http://localhost:8000`).
- Frontend (v4): a new "Agent Graph" page. On load, call `GET /api/graph/structure` and render the idle pipeline diagram (nodes + edges, left-to-right or top-to-bottom flow, branching/joining visually clear at `combine_rank`). A question input + "Run" button calls `POST /api/graph/run`; use the response's `trace` (grouped by `order`) to animate the diagram through its execution — e.g. highlight `retrieve_vector`/`retrieve_keyword` together first, then `combine_rank`, then `generate` — then reveal the returned `chunks` (with their scores/category/source badges, reusing existing result-row-style display) and the final `answer` as the run's result.
- Both sides should handle the `session_id` round-trip even if the backend's memory feature is minimal — the field must always be present in `/api/chat` requests/responses per this contract.
- The old `frontend/` static site (index.html/app.js/config.js/styles.css) is being fully replaced by the Vite React app — it's fine (expected) to delete those files as part of this rewrite.
