import "./SourceTypeBadge.css";

// Short display label + tooltip text per v3 `source_type` value.
const LABELS = {
  markdown: "FAQ",
  csv: "CSV",
  text: "TXT",
  pdf: "PDF",
};

/**
 * Small neutral tag identifying which document type/file a retrieved
 * chunk came from (v3: every source/result/point carries `source_type` +
 * `source`). Deliberately monochrome and text-only — distinct from the
 * colorful, data-identity CategoryBadge — since this is UI chrome, not a
 * chart mark.
 */
export default function SourceTypeBadge({ sourceType, source }) {
  if (!sourceType) return null;
  const label = LABELS[sourceType] || sourceType.toUpperCase();
  return (
    <span className="source-type-badge" title={source || sourceType}>
      {label}
    </span>
  );
}
