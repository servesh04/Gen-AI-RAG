import "./CategoryLegend.css";

/**
 * Legend doubling as a filter: click a category to isolate it (dim every
 * other point/legend row); click the active one again (or "Show all") to
 * reset. This is the identity-confirmation channel required whenever
 * color alone can't carry it — every swatch is also a text label, and a
 * reader can isolate a category to confirm which points belong to it
 * independent of hue discrimination.
 */
export default function CategoryLegend({ categories, colorMap, counts, activeCategory, onToggle }) {
  return (
    <div className="category-legend">
      <button
        type="button"
        className={`category-legend__item category-legend__item--reset${
          activeCategory ? "" : " is-active"
        }`}
        onClick={() => onToggle(null)}
      >
        Show all
      </button>
      {categories.map((category) => {
        const isActive = activeCategory === category;
        const isDimmed = activeCategory && !isActive;
        return (
          <button
            key={category}
            type="button"
            className={`category-legend__item${isActive ? " is-active" : ""}${
              isDimmed ? " is-dimmed" : ""
            }`}
            onClick={() => onToggle(isActive ? null : category)}
            aria-pressed={isActive}
          >
            <span
              className="category-legend__dot"
              style={{ background: colorMap.get(category) }}
              aria-hidden="true"
            />
            {category}
            <span className="category-legend__count">{counts.get(category) ?? 0}</span>
          </button>
        );
      })}
    </div>
  );
}
