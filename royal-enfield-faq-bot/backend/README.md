# Royal Enfield FAQ RAG Bot — Backend

A FastAPI backend implementing a Retrieval-Augmented-Generation (RAG) FAQ chatbot for
Royal Enfield motorcycles.

- **HTTP API:** FastAPI (see `../API_CONTRACT.md` for the exact contract the frontend relies on)
- **LLM:** [Groq](https://groq.com/) via `langchain-groq` (`ChatGroq`), model configurable via
  the `GROQ_MODEL` env var (default: `openai/gpt-oss-120b`). Groq's available model lineup
  changes over time — if you get a `model_not_found` error, check `GET https://api.groq.com/openai/v1/models`
  with your key (or the [Groq console](https://console.groq.com/docs/models)) for currently supported ids.
- **Embeddings:** local `sentence-transformers/all-MiniLM-L6-v2` via `langchain-huggingface`
  (Groq has no embeddings endpoint, so retrieval/indexing embeddings run locally, CPU-only)
- **Vector store:** [ChromaDB](https://www.trychroma.com/), persisted locally under
  `backend/chroma_db`
- **Keyword search:** [`rank_bm25`](https://pypi.org/project/rank-bm25/) via LangChain's
  `BM25Retriever` — the keyword/lexical leg of hybrid search (see below)
- **Agent graph (v4):** the real [`langgraph`](https://pypi.org/project/langgraph/) package
  (`StateGraph`/`START`/`END`) expresses the same retrieval+generation pipeline as an explicit,
  introspectable graph (`agent_graph.py`), powering `GET /api/graph/structure` and
  `POST /api/graph/run` (see below)
- **Knowledge base (v3: multi-document-type):** `backend/data/` holds four source files, each
  ingested by a dedicated LangChain document loader (see "Multi-document-type ingestion" below)
  and merged into one flat `Document` list before embedding:
  - `royal_enfield_faq.md` — custom `Q:`/`A:` markdown parser (`faq_loader.parse_faq_markdown`)
  - `spare_parts_price_list.csv` — `CSVLoader`, one Document per part row
  - `extended_warranty_terms.txt` — `TextLoader` + `RecursiveCharacterTextSplitter`
  - `classic_350_service_schedule.pdf` — `PyPDFLoader` + `RecursiveCharacterTextSplitter`

## How it works

1. `ingest.py` calls `faq_loader.load_all_documents()`, which parses `data/royal_enfield_faq.md`
   into one chunk per `Q: ... / A: ...` pair (tagging each with its `## ` section heading as a
   `category`) **and** loads the CSV/text/PDF files via `multi_loader.py` (see "Multi-document-type
   ingestion" below), concatenates everything into one flat `Document` list, embeds each chunk
   with the local MiniLM model, and persists the result into a Chroma collection under
   `chroma_db/`.
2. `main.py` (FastAPI app) loads that persisted Chroma collection on startup — automatically
   running the same ingestion logic first if `chroma_db/` doesn't exist yet, so a fresh clone
   works with no manual step required. It also builds the hybrid retrieval state described below
   (`hybrid_search.build_hybrid_state`) once at startup, from that same combined document list.
3. On each `POST /api/chat`, the app runs **hybrid search** (see below) — optionally restricted
   to a `category` — to retrieve the most relevant chunks *across all four document types*, and
   asks Groq's LLM to answer the question **using only that retrieved context**. If the context
   doesn't cover the question (or a `category` filter excludes the relevant chunk), the model is
   instructed to say so politely and point the user to an authorised Royal Enfield dealer or
   customer care instead of guessing.
4. The response includes each retrieved source's display `question` label, `category`,
   `source_type` (`"markdown"` / `"csv"` / `"text"` / `"pdf"`), originating `source` filename, and
   a combined relevance score (0-1, higher = more relevant), alongside the generated answer and
   the session id.
5. `POST /api/search` and `GET /api/vectors` expose that same hybrid retrieval / vector store
   directly (no LLM call) for a "search explorer" / vector-space-visualization UI — again across
   all four document types.
6. (v4) `agent_graph.py` wires the *same* retrieval+generation logic used above into an explicit
   `langgraph` `StateGraph`, so the pipeline's execution can be introspected and visualized step
   by step. `GET /api/graph/structure` returns the static node/edge layout; `POST /api/graph/run`
   executes the graph for a real question and returns a per-node trace plus the retrieved chunks
   and generated answer. See "LangGraph agent pipeline (v4)" below.

### Multi-document-type ingestion (v3): `multi_loader.py`

`backend/data/` holds one file per source type. Every chunk produced by any loader carries the
same four metadata keys — `category`, `question`, `source_type`, `source` — so the rest of the
pipeline (Chroma, BM25, `/api/chat`, `/api/search`, `/api/vectors`) can treat all four sources
uniformly:

| File | Loader | `source_type` | `category` | `question` (display label) |
|---|---|---|---|---|
| `royal_enfield_faq.md` | custom regex Q&A parser (`faq_loader.parse_faq_markdown`, unchanged) | `"markdown"` | the `## ` section heading the pair falls under | the literal FAQ question text |
| `spare_parts_price_list.csv` | `CSVLoader` (used to verify the file loads cleanly; final Documents are built from `csv.DictReader` rows for a clean natural-language `page_content`, e.g. *"The Clutch Plate Kit (for Classic 350, Bullet 350, Meteor 350) costs ₹2200. Part warranty: 6 months."*, rather than CSVLoader's raw `column: value` dump) | `"csv"` | the row's own `category` column value (already one of the 9 existing categories — `"Spare Parts, Accessories & Customisation"` for every row) | `f"Spare part: {part_name}"` |
| `extended_warranty_terms.txt` | `TextLoader` + `RecursiveCharacterTextSplitter` (chunk_size 600 / overlap 80) | `"text"` | `"Warranty & Service"` (fixed — the whole document is warranty terms) | the chunk's leading numbered section heading if present (e.g. `"4. HOW TO CLAIM"`), else the first ~60 characters |
| `classic_350_service_schedule.pdf` | `PyPDFLoader` (one Document per page) + `RecursiveCharacterTextSplitter` (chunk_size 500 / overlap 60) | `"pdf"` | `"Warranty & Service"` (fixed — a service/maintenance document) | same heading-or-first-60-chars rule as the text loader |

No new categories were introduced — CSV/text/PDF chunks are all tagged with one of the 9 existing
categories that already fits their content. `multi_loader.load_all_extra_documents()`
concatenates the CSV + text + PDF document lists; `faq_loader.load_all_documents()` (used by both
`ingest.py` and `hybrid_search.build_hybrid_state`) concatenates that with the markdown Q&A
documents to produce the single list that gets embedded/indexed.

A real re-ingest of the current data files produces **74 total chunks**: 40 markdown Q&A pairs +
20 CSV part rows + 9 extended-warranty text chunks + 5 service-schedule PDF chunks.

### Hybrid search design (`hybrid_search.py`)

`/api/chat` and `/api/search` both call the **same** `hybrid_search()` function so their ranking
can never diverge. For a query (optionally restricted to one `category`):

- **Vector leg** — Chroma similarity search (`similarity_search_with_relevance_scores`) over the
  local MiniLM embeddings, with `filter={"category": ...}` passed straight through to Chroma when
  a category is given.
- **Keyword leg** — BM25 lexical search (`rank_bm25`, wrapped by LangChain's
  `BM25Retriever`). Since a `BM25Retriever` is built over a fixed in-memory document list and has
  no notion of a Chroma-style metadata filter, one `BM25Retriever` is precomputed **per category**
  (9 total) plus one global unfiltered retriever, at startup — built from the full v3 document
  list (`faq_loader.load_all_documents()`), so CSV/text/PDF chunks are included in whichever
  category's retriever they belong to, not just the markdown chunks. The retriever matching the
  request's `category` (or the global one) is selected per request, so category filtering applies
  to the keyword leg exactly as it does to the vector leg — both legs only ever see documents from
  that category, regardless of source type.
- **Combine** — both legs are scored over the *same* category-filtered document set, each leg's
  raw scores are independently min-max normalized into `[0, 1]`, and
  `combined_score = 0.5 * vector_score + 0.5 * keyword_score`. Results are sorted by
  `combined_score` descending. `/api/search` returns all three scores per result; `/api/chat` uses
  the same ranked list to build the LLM's context and surfaces `combined_score` as each source's
  `score`.

### LangGraph agent pipeline (v4: `agent_graph.py`)

The same retrieval+generation pipeline described above is also expressed as a real
[`langgraph`](https://pypi.org/project/langgraph/) `StateGraph`, so its execution can be
introspected and visualized node-by-node, e.g. for the frontend's "Agent Graph" page:

```
START --> retrieve_vector   -----> combine_rank --> generate --> END
START --> retrieve_keyword -----^
```

- `retrieve_vector` and `retrieve_keyword` fan out from `START` and run in the same LangGraph
  superstep (`order: 0` in the trace).
- `combine_rank` waits for both branches to finish (`order: 1`), then `generate` runs last
  (`order: 2`).
- **No logic is duplicated.** `hybrid_search()` (in `hybrid_search.py`) was split into three
  reusable helpers — `resolve_candidate_universe()`, `vector_leg_scores()` /
  `keyword_leg_scores()`, and `fuse_and_rank()` — and `hybrid_search()` itself is now just a thin
  wrapper calling those same three helpers in sequence. `agent_graph.py`'s `retrieve_vector` /
  `retrieve_keyword` / `combine_rank` nodes call the *exact same* helpers, just one (or two) per
  graph node/superstep instead of all in one function body — so `/api/chat`, `/api/search`, and
  the graph path can never diverge in their scoring. Likewise, `generate` invokes the exact same
  `prompt | llm | StrOutputParser()` LCEL chain `/api/chat` uses (built once in `main.py`'s
  lifespan and passed into `build_agent_graph()` — nothing is rebuilt a second time).
- The graph is compiled once at startup (`main.py`'s lifespan calls
  `agent_graph.build_agent_graph(hybrid_state, chain, GROQ_MODEL)`).
- `GET /api/graph/structure`'s nodes/edges are derived by **introspecting** the compiled graph via
  its `get_graph()` method (a `langchain_core.runnables.graph.Graph`, exposing `.nodes` / `.edges`)
  — never hand-listed a second time — so the endpoint can't drift from the graph's real shape.
  LangGraph's implicit `__start__`/`__end__` node ids are remapped to the contract's `"start"` /
  `"end"` ids; each node id is given a `{"label", "kind"}` per API_CONTRACT.md's example (a purely
  cosmetic lookup table, not a re-derivation of the graph's topology).
- `POST /api/graph/run` runs the compiled graph with `.ainvoke()` for the given
  `question`/`category`/`k`, measuring each node's own wall-clock duration with
  `time.perf_counter()` and appending one trace entry per node execution (an additive
  `operator.add` reducer on the graph state's `trace` field, since `retrieve_vector` and
  `retrieve_keyword` both write to it in the same superstep), plus the whole run's
  `total_duration_ms`.

### Vector store visualization (`vector_viz.py`, `GET /api/vectors`)

Pulls every stored id/embedding/metadata triple out of the Chroma collection
(`collection.get(include=["embeddings", "metadatas", "documents"])`) and projects the embedding
matrix (384-dim MiniLM vectors) down to 2D with **PCA implemented from scratch in plain numpy** —
no scikit-learn: mean-center the matrix, take its SVD (`numpy.linalg.svd`), and project onto the
top-2 right singular vectors (`Vt[:2]`). This is mathematically the same PCA scikit-learn's `PCA`
class computes internally, just done directly since numpy is already a transitive dependency
(via torch/sentence-transformers).

## Setup

```bash
cd backend

# 1. Create and activate a virtual environment
python -m venv venv
venv\Scripts\activate            # Windows
# source venv/bin/activate       # macOS/Linux

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure your Groq API key
copy .env.example .env           # Windows
# cp .env.example .env           # macOS/Linux
# then edit .env and set GROQ_API_KEY to a real key from https://console.groq.com/keys

# 4. Build the vector store (one-time; re-run any time any file under data/ changes)
python ingest.py

# 5. Run the API server
uvicorn main:app --reload --port 8000
```

The server starts at `http://localhost:8000`. Step 4 is optional in practice — `main.py` will
run the same ingestion automatically on startup if `chroma_db/` doesn't exist yet — but running
it explicitly first lets you verify indexing works (no Groq API key needed for this step, since
embeddings are local) before spending an API call.

## API

Full contract: [`../API_CONTRACT.md`](../API_CONTRACT.md). Quick reference:

### `GET /api/health`

```bash
curl http://localhost:8000/api/health
```

```json
{ "status": "ok" }
```

### `GET /api/categories`

```bash
curl http://localhost:8000/api/categories
```

```json
{
  "categories": [
    "Customer Support",
    "Financing & Insurance",
    "Mileage, Fuel & Performance",
    "Models & Range",
    "Ownership, Registration & Resale",
    "Pricing, Booking & Delivery",
    "Riding Gear, Safety & Community",
    "Spare Parts, Accessories & Customisation",
    "Warranty & Service"
  ]
}
```

### `POST /api/chat`

```bash
curl -X POST http://localhost:8000/api/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"What is the warranty on a new Royal Enfield?\"}"
```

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
  "session_id": "b3b1a2e4-....(generated uuid)"
}
```

A CSV- or PDF-answerable question surfaces sources from those loaders instead, e.g. asking "How
much does a spare battery cost?" returns a source like
`{"question": "Spare part: Battery (12V)", "category": "Spare Parts, Accessories & Customisation", "score": 0.5, "source_type": "csv", "source": "spare_parts_price_list.csv"}`.

With an existing session id (round-tripped, not required for the answer to work):

```bash
curl -X POST http://localhost:8000/api/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"Can I extend it?\", \"session_id\": \"b3b1a2e4-....\"}"
```

Restricted to one category (must exactly match a value from `GET /api/categories`) — retrieval
(both hybrid search legs) is limited to FAQ chunks tagged with that category:

```bash
curl -X POST http://localhost:8000/api/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"What is the warranty on a new Royal Enfield?\", \"category\": \"Warranty & Service\"}"
```

Validation error (empty/missing `question`, or unknown `category`) — `422 Unprocessable Entity`:

```bash
curl -X POST http://localhost:8000/api/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"\"}"
```

```json
{ "error": "question must not be empty" }
```

Any unhandled server-side error (e.g. Groq/LLM failure) responds `500 Internal Server Error`
with the same `{ "error": "..." }` shape.

### `POST /api/search`

A transparent, non-generative endpoint: runs the exact same hybrid retrieval `/api/chat` uses
internally, but returns the raw ranked chunks with a per-leg score breakdown instead of an
LLM-generated answer.

```bash
curl -X POST http://localhost:8000/api/search \
  -H "Content-Type: application/json" \
  -d "{\"query\": \"warranty claim process\", \"k\": 5}"
```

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

Restricted to one category:

```bash
curl -X POST http://localhost:8000/api/search \
  -H "Content-Type: application/json" \
  -d "{\"query\": \"warranty claim process\", \"category\": \"Warranty & Service\", \"k\": 5}"
```

Validation error (empty `query`, `k` outside 1-20, or unknown `category`) — `422`:

```bash
curl -X POST http://localhost:8000/api/search \
  -H "Content-Type: application/json" \
  -d "{\"query\": \"\"}"
```

```json
{ "error": "query must not be empty" }
```

### `GET /api/vectors`

Every indexed FAQ chunk's embedding, projected to 2D via PCA, for a scatter-plot visualization of
the whole knowledge base:

```bash
curl http://localhost:8000/api/vectors
```

```json
{
  "points": [
    {
      "id": "65a139ba-5a5f-4707-b598-739211b48f5c",
      "question": "What is the standard warranty period on a new Royal Enfield?",
      "category": "Warranty & Service",
      "x": 0.42,
      "y": -1.13,
      "source_type": "markdown",
      "source": "royal_enfield_faq.md"
    }
  ],
  "categories": ["Customer Support", "Financing & Insurance", "..."]
}
```

`x`/`y` are unbounded floats (not normalized to 0-1) — compute your own axis domain from the
returned data.

### `GET /api/graph/structure`

The static LangGraph node/edge layout — no execution, no LLM call — so the frontend can render
the pipeline diagram immediately on page load:

```bash
curl http://localhost:8000/api/graph/structure
```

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

### `POST /api/graph/run`

Executes the LangGraph pipeline end-to-end for a real question and returns a full per-node
execution trace alongside the retrieved chunks and final answer:

```bash
curl -X POST http://localhost:8000/api/graph/run \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"What is the recommended tyre pressure?\"}"
```

```json
{
  "nodes": [ "...same shape as GET /api/graph/structure's nodes..." ],
  "edges": [ "...same shape as GET /api/graph/structure's edges..." ],
  "trace": [
    { "node_id": "retrieve_vector", "order": 0, "duration_ms": 40, "summary": "Vector search over 74 chunks (filter: none)." },
    { "node_id": "retrieve_keyword", "order": 0, "duration_ms": 1, "summary": "BM25 search over 74 chunks (filter: none)." },
    { "node_id": "combine_rank", "order": 1, "duration_ms": 0, "summary": "Fused vector + keyword scores into 4 ranked chunks." },
    { "node_id": "generate", "order": 2, "duration_ms": 869, "summary": "Groq (openai/gpt-oss-120b) generated a 52-word answer." }
  ],
  "chunks": [
    {
      "question": "Front axle nut 55-60 Nm Rear axle nut 80-90 Nm Front brake c...",
      "answer": "...4. Tyre Pressure\nRecommended cold tyre pressure: Front 20-22 psi (solo rider)...",
      "category": "Warranty & Service",
      "vector_score": 1.0,
      "keyword_score": 0.5784,
      "combined_score": 0.7892,
      "source_type": "pdf",
      "source": "classic_350_service_schedule.pdf"
    }
  ],
  "answer": "The recommended cold tyre pressures are: Front tyre 20-22 psi (solo rider)...",
  "total_duration_ms": 933
}
```

Restricted to a `category` that excludes the relevant chunk — `chunks` genuinely narrows to that
category and the model politely reports it lacks the information instead of guessing:

```bash
curl -X POST http://localhost:8000/api/graph/run \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"What is the recommended tyre pressure?\", \"category\": \"Customer Support\"}"
```

Validation error (empty `question`, `k` outside 1-20, or unknown `category`) — `422`:

```bash
curl -X POST http://localhost:8000/api/graph/run \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"\"}"
```

```json
{ "error": "question must not be empty" }
```

## Notes

- CORS is wide open (`allow_origins=["*"]`) — intentional for local dev per the API contract, not
  meant for production.
- `session_id` is honored on the request/response round-trip per the contract, but this backend
  does not keep real multi-turn conversation memory — each question is answered independently
  against the FAQ knowledge base.
- Re-run `python ingest.py` any time any file under `data/` changes (markdown, CSV, text, or PDF);
  it wipes and rebuilds the `chroma_db/` collection cleanly from all four sources (the in-memory
  BM25 retrievers rebuild automatically the next time the app starts, since they're derived from
  the same combined document list at startup via `faq_loader.load_all_documents()`).
- The sample `data/spare_parts_price_list.csv` had one malformed row (`Engine Oil (Genuine, 2.5L)`
  — a comma inside an unquoted field, unlike every other multi-value field in the file, which is
  consistently double-quoted). This was corrected to `"Engine Oil (Genuine, 2.5L)"` so the row
  parses with its intended column alignment; no other content was changed.
