import "./CategorySelect.css";

/**
 * Category filter dropdown shared by the Chat and Search Explorer pages.
 * `value` of "" means "All categories" (no `category` field sent to the API).
 */
export default function CategorySelect({
  id,
  label = "Category",
  value,
  onChange,
  categories,
  status,
  disabled,
}) {
  const isLoading = status === "loading";
  const isError = status === "error";

  return (
    <div className="category-select">
      <label htmlFor={id} className="category-select__label">
        {label}
      </label>
      <select
        id={id}
        className="category-select__control"
        value={value}
        disabled={disabled || isLoading || isError}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">All categories</option>
        {categories.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
      </select>
      {isLoading && <span className="category-select__hint">Loading categories…</span>}
      {isError && (
        <span className="category-select__hint category-select__hint--error">
          Categories unavailable
        </span>
      )}
    </div>
  );
}
