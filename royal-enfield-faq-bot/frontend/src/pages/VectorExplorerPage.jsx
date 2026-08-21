import { useEffect, useMemo, useState } from "react";
import ErrorBanner from "../components/common/ErrorBanner.jsx";
import LoadingDots from "../components/common/LoadingDots.jsx";
import ScatterPlot from "../components/vectors/ScatterPlot.jsx";
import CategoryLegend from "../components/vectors/CategoryLegend.jsx";
import PointsTable from "../components/vectors/PointsTable.jsx";
import { getVectors, ApiError } from "../api/client.js";
import { buildCategoryColorMap } from "../lib/palette.js";
import "./VectorExplorerPage.css";

export default function VectorExplorerPage({ backendStatus }) {
  const [state, setState] = useState({ status: "loading", points: [], categories: [] });
  const [error, setError] = useState(null);
  const [activeCategory, setActiveCategory] = useState(null);
  const [view, setView] = useState("scatter"); // "scatter" | "table"

  useEffect(() => {
    let alive = true;
    setState((prev) => ({ ...prev, status: "loading" }));
    getVectors()
      .then((data) => {
        if (!alive) return;
        setState({
          status: "success",
          points: Array.isArray(data?.points) ? data.points : [],
          categories: Array.isArray(data?.categories) ? data.categories : [],
        });
      })
      .catch((err) => {
        if (!alive) return;
        setError(
          err instanceof ApiError
            ? { message: err.message, kind: err.kind }
            : { message: "Something went wrong loading the vector store.", kind: "http" },
        );
        setState((prev) => ({ ...prev, status: "error" }));
      });
    return () => {
      alive = false;
    };
    // Re-fetch is manual (retry button) rather than on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const colorMap = useMemo(
    () => buildCategoryColorMap(state.categories),
    [state.categories],
  );

  const counts = useMemo(() => {
    const map = new Map();
    for (const point of state.points) {
      map.set(point.category, (map.get(point.category) ?? 0) + 1);
    }
    return map;
  }, [state.points]);

  return (
    <div className="vectors-page">
      <header className="vectors-page__intro">
        <h2>Vector Store Explorer</h2>
        <p>
          Every indexed FAQ chunk, projected from its embedding down to 2D via PCA. Points
          close together were embedded close together — a rough map of how the knowledge base
          clusters by topic. Axes are unitless PCA components, scaled to the data actually
          returned (not pre-normalized).
        </p>
      </header>

      {backendStatus === "offline" && (
        <ErrorBanner
          kind="network"
          title="Backend offline"
          message="Could not reach the FAQ bot backend, so the vector store can't be loaded right now."
        />
      )}

      {state.status === "loading" && (
        <div className="vectors-page__loading">
          <LoadingDots label="Loading vector store" /> Loading vector store…
        </div>
      )}

      {state.status === "error" && error && (
        <ErrorBanner kind={error.kind} title="Couldn't load the vector store" message={error.message} />
      )}

      {state.status === "success" && (
        <>
          <div className="vectors-page__toolbar">
            <CategoryLegend
              categories={state.categories}
              colorMap={colorMap}
              counts={counts}
              activeCategory={activeCategory}
              onToggle={setActiveCategory}
            />
            <div className="vectors-page__view-toggle" role="group" aria-label="Chart view">
              <button
                type="button"
                className={view === "scatter" ? "is-active" : ""}
                onClick={() => setView("scatter")}
              >
                Scatter plot
              </button>
              <button
                type="button"
                className={view === "table" ? "is-active" : ""}
                onClick={() => setView("table")}
              >
                Table view
              </button>
            </div>
          </div>

          <p className="vectors-page__count">
            {state.points.length} chunk{state.points.length === 1 ? "" : "s"} indexed across{" "}
            {state.categories.length} categor{state.categories.length === 1 ? "y" : "ies"}
          </p>

          {view === "scatter" ? (
            <ScatterPlot points={state.points} colorMap={colorMap} activeCategory={activeCategory} />
          ) : (
            <PointsTable
              points={
                activeCategory
                  ? state.points.filter((p) => p.category === activeCategory)
                  : state.points
              }
              colorMap={colorMap}
            />
          )}
        </>
      )}
    </div>
  );
}
