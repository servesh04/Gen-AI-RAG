"""
Standalone ingestion script for the Royal Enfield FAQ knowledge base (v3).

Loads ALL four document sources under backend/data/:
  - royal_enfield_faq.md               (custom Q&A markdown parser)
  - spare_parts_price_list.csv         (LangChain CSVLoader)
  - extended_warranty_terms.txt        (LangChain TextLoader + splitter)
  - classic_350_service_schedule.pdf   (LangChain PyPDFLoader + splitter)

concatenates them into one flat Document list (`faq_loader.load_all_documents`),
embeds each chunk locally with a HuggingFace sentence-transformer model (Groq
has no embeddings endpoint), and persists the result into a local Chroma
collection under backend/chroma_db.

This script is idempotent / safely re-runnable: every run wipes the
existing persisted collection and rebuilds it from the current contents of
all four data files, so it can be re-run any time any of them change.

Usage:
    python ingest.py
"""

from collections import Counter

from faq_loader import CHROMA_DIR, DATA_DIR, build_vectorstore, load_all_documents


def main() -> None:
    print(f"Loading full multi-document-type knowledge base from: {DATA_DIR}")
    documents = load_all_documents()

    counts = Counter(doc.metadata.get("source_type", "unknown") for doc in documents)
    print(f"Parsed {len(documents)} total chunks:")
    for source_type in ("markdown", "csv", "text", "pdf"):
        print(f"  - {source_type}: {counts.get(source_type, 0)} chunks")
    other = sum(v for k, v in counts.items() if k not in {"markdown", "csv", "text", "pdf"})
    if other:
        print(f"  - other/unknown: {other} chunks")

    print("\nSample chunks:")
    for doc in documents[:3]:
        preview = doc.page_content.replace("\n", " ")
        if len(preview) > 90:
            preview = preview[:90] + "..."
        print(f"  [{doc.metadata['source_type']}/{doc.metadata['category']}] {preview}")
    if len(documents) > 3:
        print(f"  ... and {len(documents) - 3} more.")

    print(f"\nEmbedding with sentence-transformers and persisting to: {CHROMA_DIR}")
    vectorstore = build_vectorstore(documents=documents)
    count = vectorstore._collection.count()
    print(f"Done. Chroma collection '{vectorstore._collection.name}' now contains {count} vectors.")


if __name__ == "__main__":
    main()
