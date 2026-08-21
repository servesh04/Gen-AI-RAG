"""
Loaders for the non-markdown document types in `backend/data/` (v3).

Each function here returns a `List[Document]` with fully-populated metadata
(`category`, `question`, `source_type`, `source`), matching the shape
`faq_loader.parse_faq_markdown()` already produces for the markdown FAQ, so
all four sources can be concatenated into one flat document list and fed
into the same `build_vectorstore()` / `build_hybrid_state()` pipeline.

Sources handled here:
  - `spare_parts_price_list.csv`  -> `load_spare_parts_csv()`   (CSVLoader)
  - `extended_warranty_terms.txt` -> `load_extended_warranty_text()` (TextLoader + splitter)
  - `classic_350_service_schedule.pdf` -> `load_service_schedule_pdf()` (PyPDFLoader + splitter)

`load_all_extra_documents()` concatenates the three.
"""

from __future__ import annotations

import csv
import re
from pathlib import Path
from typing import List, Optional

from langchain_community.document_loaders import CSVLoader, PyPDFLoader, TextLoader
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from faq_loader import DATA_DIR

# --------------------------------------------------------------------------
# Constants
# --------------------------------------------------------------------------

SPARE_PARTS_CSV_PATH = DATA_DIR / "spare_parts_price_list.csv"
EXTENDED_WARRANTY_TXT_PATH = DATA_DIR / "extended_warranty_terms.txt"
SERVICE_SCHEDULE_PDF_PATH = DATA_DIR / "classic_350_service_schedule.pdf"

# The CSV already carries a `category` column with an existing category
# value in every row; this constant is only a fallback if a row is somehow
# missing it.
_FALLBACK_SPARE_PARTS_CATEGORY = "Spare Parts, Accessories & Customisation"

# The whole extended-warranty text file and the whole service-schedule PDF
# are single-topic documents that both fit an existing category cleanly.
WARRANTY_TEXT_CATEGORY = "Warranty & Service"
SERVICE_SCHEDULE_PDF_CATEGORY = "Warranty & Service"

# Matches a leading numbered section heading, e.g. "1. ELIGIBILITY" or
# "3. Key Torque Specifications", at the start of a chunk.
_SECTION_HEADING_PATTERN = re.compile(r"^\s*(\d+)\.\s+([A-Za-z][^\n]*)")


def _short_label_for_chunk(text: str, fallback_len: int = 60) -> str:
    """Synthesize a display `question` label for a text/PDF chunk.

    Prefers a leading numbered section heading ("1. ELIGIBILITY", "3. Key
    Torque Specifications"); falls back to the first `fallback_len`
    characters of the chunk otherwise.
    """
    match = _SECTION_HEADING_PATTERN.match(text)
    if match:
        heading = " ".join(match.group(2).split())
        # Trim an over-long "heading" line (e.g. a numbered heading that
        # runs straight into prose with no line break) down to something
        # label-sized.
        if len(heading) > fallback_len:
            heading = heading[:fallback_len].rstrip() + "..."
        return f"{match.group(1)}. {heading}"

    flat = " ".join(text.split())
    if len(flat) <= fallback_len:
        return flat
    return flat[:fallback_len].rstrip() + "..."


# --------------------------------------------------------------------------
# CSV: spare parts price list
# --------------------------------------------------------------------------


def load_spare_parts_csv(path: Path = SPARE_PARTS_CSV_PATH) -> List[Document]:
    """Load `spare_parts_price_list.csv` into one Document per row.

    Uses `CSVLoader` to confirm/verify the file parses correctly via the
    LangChain loader API, but builds the final `page_content` directly from
    `csv.DictReader` rows so we get a clean, natural-language sentence per
    part instead of CSVLoader's raw "column: value" dump -- much friendlier
    for retrieval and generation.
    """
    path = Path(path)

    # Verify the file loads cleanly via the required LangChain loader.
    csv_loader_docs = CSVLoader(file_path=str(path), encoding="utf-8").load()
    if not csv_loader_docs:
        raise ValueError(f"CSVLoader returned no rows for {path}")

    documents: List[Document] = []
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            part_name = (row.get("part_name") or "").strip()
            applicable_models = (row.get("applicable_models") or "").strip()
            category = (row.get("category") or "").strip() or _FALLBACK_SPARE_PARTS_CATEGORY
            price_inr = (row.get("price_inr") or "").strip()
            part_warranty = (row.get("part_warranty") or "").strip()

            if not part_name:
                continue

            page_content = (
                f"The {part_name} (for {applicable_models}) costs ₹{price_inr}. "
                f"Part warranty: {part_warranty}."
            )

            documents.append(
                Document(
                    page_content=page_content,
                    metadata={
                        "category": category,
                        "question": f"Spare part: {part_name}",
                        "source_type": "csv",
                        "source": path.name,
                    },
                )
            )

    if len(documents) != len(csv_loader_docs):
        raise ValueError(
            f"Row count mismatch between CSVLoader ({len(csv_loader_docs)}) and "
            f"csv.DictReader ({len(documents)}) for {path}"
        )

    if not documents:
        raise ValueError(f"No spare-part rows could be parsed from {path}")

    return documents


# --------------------------------------------------------------------------
# Text: extended warranty terms
# --------------------------------------------------------------------------


def load_extended_warranty_text(path: Path = EXTENDED_WARRANTY_TXT_PATH) -> List[Document]:
    """Load + chunk `extended_warranty_terms.txt` via TextLoader + splitter."""
    path = Path(path)
    raw_docs = TextLoader(str(path), encoding="utf-8").load()

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=600,
        chunk_overlap=80,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    chunks = splitter.split_documents(raw_docs)

    documents: List[Document] = []
    for chunk in chunks:
        text = chunk.page_content.strip()
        if not text:
            continue
        documents.append(
            Document(
                page_content=text,
                metadata={
                    "category": WARRANTY_TEXT_CATEGORY,
                    "question": _short_label_for_chunk(text),
                    "source_type": "text",
                    "source": path.name,
                },
            )
        )

    if not documents:
        raise ValueError(f"No chunks could be produced from {path}")

    return documents


# --------------------------------------------------------------------------
# PDF: Classic 350 service schedule
# --------------------------------------------------------------------------


def load_service_schedule_pdf(path: Path = SERVICE_SCHEDULE_PDF_PATH) -> List[Document]:
    """Load + chunk `classic_350_service_schedule.pdf` via PyPDFLoader + splitter."""
    path = Path(path)
    pages = PyPDFLoader(str(path)).load()
    if not pages:
        raise ValueError(f"PyPDFLoader returned no pages for {path}")

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=500,
        chunk_overlap=60,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    chunks = splitter.split_documents(pages)

    documents: List[Document] = []
    for chunk in chunks:
        text = chunk.page_content.strip()
        if not text:
            continue
        documents.append(
            Document(
                page_content=text,
                metadata={
                    "category": SERVICE_SCHEDULE_PDF_CATEGORY,
                    "question": _short_label_for_chunk(text),
                    "source_type": "pdf",
                    "source": path.name,
                },
            )
        )

    if not documents:
        raise ValueError(f"No chunks could be produced from {path}")

    return documents


# --------------------------------------------------------------------------
# Orchestration
# --------------------------------------------------------------------------


def load_all_extra_documents() -> List[Document]:
    """Concatenate the CSV + text + PDF document lists (non-markdown)."""
    return (
        load_spare_parts_csv()
        + load_extended_warranty_text()
        + load_service_schedule_pdf()
    )
