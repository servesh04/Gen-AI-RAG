"""
Shared helpers for the Royal Enfield FAQ RAG backend.

This module contains everything that both `ingest.py` (offline indexing)
and `main.py` (the FastAPI app) need in common:

- Paths / constants (FAQ markdown location, Chroma persist dir, model names).
- A parser that turns the FAQ markdown into one `Document` per Q&A pair,
  tagging each with its "## " section heading as a `category` metadata
  field (and the original question text, used later for the /api/chat
  `sources` list).
- Helpers to build/load the persistent Chroma vector store.

Keeping this logic in one place means `ingest.py` and `main.py` can never
drift out of sync on how documents are chunked or embedded.
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import List, Optional

from langchain_chroma import Chroma
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings

# --------------------------------------------------------------------------
# Constants
# --------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
FAQ_MD_PATH = DATA_DIR / "royal_enfield_faq.md"
FAQ_MD_SOURCE_NAME = FAQ_MD_PATH.name

CHROMA_DIR = BASE_DIR / "chroma_db"
COLLECTION_NAME = "royal_enfield_faq"

EMBEDDING_MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"

# Q: <question text>\nA: <answer text>, ending either at the next "Q:" pair
# (separated by a blank line) or at the end of the section.
_QA_PATTERN = re.compile(r"Q:\s*(.+?)\nA:\s*(.+?)(?=\n\s*\nQ:|\Z)", re.DOTALL)
# "## Section Heading" lines are used to tag chunks with a category.
_SECTION_PATTERN = re.compile(r"^##[ \t]+(.+)$", re.MULTILINE)


# --------------------------------------------------------------------------
# Parsing
# --------------------------------------------------------------------------


def parse_faq_markdown(path: Path = FAQ_MD_PATH) -> List[Document]:
    """Parse the FAQ markdown into one Document per Q&A pair.

    Each "## " heading becomes the `category` metadata for the Q&A pairs
    that follow it, up until the next heading. The original question text
    is also kept in metadata (`question`) so it can be surfaced verbatim
    in the /api/chat `sources` response. Each chunk is also tagged with
    `source_type="markdown"` and `source=<filename>` (v3), so every Document
    produced anywhere in the pipeline carries the same four metadata keys
    regardless of which loader produced it.
    """
    path = Path(path)
    text = path.read_text(encoding="utf-8")
    parts = _SECTION_PATTERN.split(text)

    documents: List[Document] = []
    # parts = [preamble, heading_1, content_1, heading_2, content_2, ...]
    for i in range(1, len(parts), 2):
        category = parts[i].strip()
        section_text = parts[i + 1]

        for match in _QA_PATTERN.finditer(section_text):
            question = " ".join(match.group(1).split())
            answer = " ".join(match.group(2).split())
            if not question or not answer:
                continue
            page_content = f"Q: {question}\nA: {answer}"
            documents.append(
                Document(
                    page_content=page_content,
                    metadata={
                        "category": category,
                        "question": question,
                        "source_type": "markdown",
                        "source": path.name,
                    },
                )
            )

    if not documents:
        raise ValueError(f"No Q&A pairs could be parsed from {path}")

    return documents


def load_all_documents(faq_md_path: Path = FAQ_MD_PATH) -> List[Document]:
    """The full v3 multi-document-type knowledge base: markdown FAQ chunks
    plus the CSV/text/PDF chunks from `multi_loader.py`, concatenated into
    one flat Document list ready for `build_vectorstore()` /
    `build_hybrid_state()`.

    Imported lazily (inside the function body) to avoid a circular import,
    since `multi_loader.py` imports `DATA_DIR` from this module.
    """
    from multi_loader import load_all_extra_documents

    return parse_faq_markdown(faq_md_path) + load_all_extra_documents()


# --------------------------------------------------------------------------
# Embeddings / vector store
# --------------------------------------------------------------------------


def get_embeddings() -> HuggingFaceEmbeddings:
    """Local sentence-transformer embedding model (Groq has no embeddings API)."""
    return HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL_NAME)


def build_vectorstore(
    documents: Optional[List[Document]] = None,
    embeddings: Optional[HuggingFaceEmbeddings] = None,
) -> Chroma:
    """(Re)build the persisted Chroma collection from scratch.

    Wipes any existing persisted collection directory first, so this is
    safe/idempotent to re-run any time the FAQ markdown changes.
    """
    embeddings = embeddings or get_embeddings()
    documents = documents if documents is not None else load_all_documents()

    if CHROMA_DIR.exists():
        shutil.rmtree(CHROMA_DIR)
    CHROMA_DIR.mkdir(parents=True, exist_ok=True)

    vectorstore = Chroma.from_documents(
        documents=documents,
        embedding=embeddings,
        collection_name=COLLECTION_NAME,
        persist_directory=str(CHROMA_DIR),
        # Cosine similarity gives similarity_search_with_relevance_scores
        # a well-behaved 0-1 (higher = more relevant) score.
        collection_metadata={"hnsw:space": "cosine"},
    )
    return vectorstore


def load_vectorstore(embeddings: Optional[HuggingFaceEmbeddings] = None) -> Chroma:
    """Load the already-persisted Chroma collection (no rebuild)."""
    embeddings = embeddings or get_embeddings()
    return Chroma(
        collection_name=COLLECTION_NAME,
        embedding_function=embeddings,
        persist_directory=str(CHROMA_DIR),
        collection_metadata={"hnsw:space": "cosine"},
    )


def get_or_build_vectorstore() -> Chroma:
    """Load the persisted vector store, building it first if it's missing/empty.

    This is what `main.py` calls on startup so that a fresh clone of the
    repo "just works" with a single `uvicorn main:app` run, without
    requiring a manual `python ingest.py` step first.
    """
    embeddings = get_embeddings()

    if CHROMA_DIR.exists() and any(CHROMA_DIR.iterdir()):
        vectorstore = load_vectorstore(embeddings=embeddings)
        try:
            has_data = vectorstore._collection.count() > 0
        except Exception:
            has_data = False
        if has_data:
            return vectorstore

    return build_vectorstore(embeddings=embeddings)
