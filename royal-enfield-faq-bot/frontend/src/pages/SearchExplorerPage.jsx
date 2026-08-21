import { useMemo, useState } from "react";
import CategorySelect from "../components/common/CategorySelect.jsx";
import ErrorBanner from "../components/common/ErrorBanner.jsx";
import LoadingDots from "../components/common/LoadingDots.jsx";
import ResultRow from "../components/search/ResultRow.jsx";
import { ScoreLegend } from "../components/search/ScoreBars.jsx";
import { hybridSearch, ApiError } from "../api/client.js";
import { buildCategoryColorMap } from "../lib/palette.js";
import "./SearchExplorerPage.css";

export default function SearchExplorerPage({ categoriesState, backendStatus }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [k, setK] = useState(5);
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [results, setResults] = useState([]);
  const [error, setError] = useState(null);

  const { categories, status: categoriesStatus } = categoriesState;
  const categoryColorMap = useMemo(() => buildCategoryColorMap(categories), [categories]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setStatus("loading");
    setError(null);
    try {
      const data = await hybridSearch({ query: trimmed, category: category || undefined, k });
      setResults(Array.isArray(data?.results) ? data.results : []);
      setStatus("success");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? { message: err.message, kind: err.kind }
          : { message: "Something went wrong running that search.", kind: "http" },
      );
      setStatus("error");
    }
  }

  return (
    <div className="search-page">
      <header className="search-page__intro">
        <h2>Hybrid Search Explorer</h2>
        <p>
          Runs the same keyword (BM25) + vector retrieval the chat assistant uses, but shows
          the raw ranked FAQ chunks with a per-leg score breakdown instead of a generated
          answer — a transparent look at how hybrid search and metadata filtering work.
        </p>
      </header>

      {backendStatus === "offline" && (
        <ErrorBanner
          kind="network"
          title="Backend offline"
          message="Could not reach the FAQ bot backend. Start the FastAPI server, then run a search to try again."
        />
      )}

      <form className="search-page__form" onSubmit={handleSubmit}>
        <div className="search-page__field search-page__field--query">
          <label htmlFor="search-query">Query</label>
          <input
            id="search-query"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="e.g. warranty claim process"
            maxLength={500}
          />
        </div>

        <CategorySelect
          id="search-category-filter"
          value={category}
          onChange={setCategory}
          categories={categories}
          status={categoriesStatus}
        />

        <div className="search-page__field search-page__field--k">
          <label htmlFor="search-k">Results (k)</label>
          <input
            id="search-k"
            type="number"
            min={1}
            max={20}
            value={k}
            onChange={(event) => {
              const next = Number(event.target.value);
              setK(Number.isFinite(next) ? Math.min(20, Math.max(1, next)) : 5);
            }}
          />
        </div>

        <button type="submit" className="search-page__submit" disabled={status === "loading" || !query.trim()}>
          {status === "loading" ? <LoadingDots label="Searching" /> : "Search"}
        </button>
      </form>

      {status === "error" && error && (
        <ErrorBanner kind={error.kind} title="Search failed" message={error.message} />
      )}

      {status === "success" && results.length === 0 && (
        <p className="search-page__empty">
          No FAQ chunks matched that query{category ? ` in “${category}”` : ""}. Try a broader
          query or clear the category filter.
        </p>
      )}

      {status === "success" && results.length > 0 && (
        <div className="search-page__results">
          <ScoreLegend />
          <ul className="search-page__result-list">
            {results.map((result, index) => (
              <ResultRow
                key={`${result.question}-${index}`}
                result={result}
                color={categoryColorMap.get(result.category)}
                rank={index + 1}
              />
            ))}
          </ul>
        </div>
      )}

      {status === "idle" && (
        <p className="search-page__empty">
          Enter a query above to see how vector and keyword search rank the FAQ knowledge
          base — try “EMI down payment” or “helmet certification”.
        </p>
      )}
    </div>
  );
}
