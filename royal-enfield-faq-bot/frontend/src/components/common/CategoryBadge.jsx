import "./CategoryBadge.css";

/**
 * Small pill labeling a FAQ chunk's category. `color`, when provided,
 * comes from the shared categorical palette (src/lib/palette.js) so a
 * category reads the same badge color everywhere it appears (chat
 * sources, search results, vector legend).
 */
export default function CategoryBadge({ category, color }) {
  if (!category) return null;
  return (
    <span
      className="category-badge"
      style={color ? { "--badge-color": color } : undefined}
    >
      <span className="category-badge__dot" aria-hidden="true" />
      {category}
    </span>
  );
}
