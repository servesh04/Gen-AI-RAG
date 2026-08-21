import { useEffect, useMemo, useRef, useState } from "react";
import CategorySelect from "../components/common/CategorySelect.jsx";
import ErrorBanner from "../components/common/ErrorBanner.jsx";
import LoadingDots from "../components/common/LoadingDots.jsx";
import ResultRow from "../components/search/ResultRow.jsx";
import { ScoreLegend } from "../components/search/ScoreBars.jsx";
import GraphDiagram from "../components/graph/GraphDiagram.jsx";
import { getGraphStructure, runGraph, ApiError } from "../api/client.js";
import { buildCategoryColorMap } from "../lib/palette.js";
import "../components/chat/MessageBubble.css";
import "./AgentGraphPage.css";

const STEP_MS = 650; // per-order reveal delay — tuned for a visible but snappy stagger

export default function AgentGraphPage({ categoriesState, backendStatus }) {
  const [structure, setStructure] = useState({ status: "loading", nodes: [], edges: [] });
  const [structureError, setStructureError] = useState(null);

  const [question, setQuestion] = useState("");
  const [category, setCategory] = useState("");
  const [k, setK] = useState(4);

  const [runStatus, setRunStatus] = useState("idle"); // idle | loading | success | error
  const [runResult, setRunResult] = useState(null);
  const [runError, setRunError] = useState(null);
  const [phase, setPhase] = useState(-1);

  const runTokenRef = useRef(0);
  const aliveRef = useRef(true);

  const { categories, status: categoriesStatus } = categoriesState;
  const categoryColorMap = useMemo(() => buildCategoryColorMap(categories), [categories]);

  useEffect(() => {
    aliveRef.current = true;
    getGraphStructure()
      .then((data) => {
        if (!aliveRef.current) return;
        setStructure({
          status: "success",
          nodes: Array.isArray(data?.nodes) ? data.nodes : [],
          edges: Array.isArray(data?.edges) ? data.edges : [],
        });
      })
      .catch((err) => {
        if (!aliveRef.current) return;
        setStructureError(
          err instanceof ApiError
            ? { message: err.message, kind: err.kind }
            : { message: "Something went wrong loading the pipeline diagram.", kind: "http" },
        );
        setStructure((prev) => ({ ...prev, status: "error" }));
      });
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Diagram to render: prefer the run response's nodes/edges (identical
  // shape per the contract) once we have one, so the diagram still draws
  // even if the initial GET /api/graph/structure call failed but a later
  // run succeeded; otherwise fall back to the structure fetch.
  const diagramNodes = runResult?.nodes ?? structure.nodes;
  const diagramEdges = runResult?.edges ?? structure.edges;

  const trace = useMemo(() => runResult?.trace ?? [], [runResult]);
  const traceByNode = useMemo(() => new Map(trace.map((t) => [t.node_id, t])), [trace]);
  const maxOrder = trace.length ? Math.max(...trace.map((t) => t.order)) : -1;
  const isComplete = runStatus === "success" && phase > maxOrder;

  function getStatus(nodeId) {
    if (runStatus !== "success") return "idle";
    if (nodeId === "start") return phase >= 0 ? "done" : "idle";
    if (nodeId === "end") return phase > maxOrder ? "done" : "idle";
    const entry = traceByNode.get(nodeId);
    if (!entry) return "idle";
    if (phase > entry.order) return "done";
    if (phase === entry.order) return "active";
    return "idle";
  }

  function getTrace(nodeId) {
    return traceByNode.get(nodeId);
  }

  function scheduleAnimation(data, token) {
    const orders = (data.trace || []).map((t) => t.order);
    const localMaxOrder = orders.length ? Math.max(...orders) : -1;
    setPhase(0);
    for (let step = 1; step <= localMaxOrder + 1; step++) {
      setTimeout(() => {
        if (!aliveRef.current || runTokenRef.current !== token) return;
        setPhase((prev) => Math.max(prev, step));
      }, step * STEP_MS);
    }
  }

  function handleSkipAnimation() {
    setPhase(maxOrder + 1);
  }

  async function handleRun(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;

    runTokenRef.current += 1;
    const token = runTokenRef.current;

    setRunStatus("loading");
    setRunError(null);
    setPhase(-1);

    try {
      const data = await runGraph({ question: trimmed, category: category || undefined, k });
      if (runTokenRef.current !== token) return;
      setRunResult(data);
      setRunStatus("success");
      scheduleAnimation(data, token);
    } catch (err) {
      if (runTokenRef.current !== token) return;
      setRunError(
        err instanceof ApiError
          ? { message: err.message, kind: err.kind }
          : { message: "Something went wrong running the agent graph.", kind: "http" },
      );
      setRunStatus("error");
    }
  }

  const chunks = Array.isArray(runResult?.chunks) ? runResult.chunks : [];
  const animating = runStatus === "success" && !isComplete;

  return (
    <div className="graph-page">
      <header className="graph-page__intro">
        <h2>Agent Graph</h2>
        <p>
          The RAG pipeline expressed as a LangGraph <code>StateGraph</code>: a query fans out
          into parallel vector and keyword retrieval legs, which join at a fusion/ranking step
          before the answer is generated. Run a question to watch each node execute and see the
          chunks + answer it produced.
        </p>
      </header>

      {backendStatus === "offline" && (
        <ErrorBanner
          kind="network"
          title="Backend offline"
          message="Could not reach the FAQ bot backend. Start the FastAPI server, then run a question to try again."
        />
      )}

      {structure.status === "error" && !runResult && (
        <ErrorBanner
          kind={structureError?.kind}
          title="Couldn't load the pipeline diagram"
          message={structureError?.message}
        />
      )}

      {(structure.status === "success" || runResult) && diagramNodes.length > 0 && (
        <div className="graph-page__diagram-wrap">
          <GraphDiagram nodes={diagramNodes} edges={diagramEdges} getStatus={getStatus} getTrace={getTrace} />
          {animating && (
            <button type="button" className="graph-page__skip" onClick={handleSkipAnimation}>
              Skip animation
            </button>
          )}
        </div>
      )}

      {structure.status === "loading" && !runResult && (
        <div className="graph-page__loading">
          <LoadingDots label="Loading pipeline diagram" /> Loading pipeline diagram…
        </div>
      )}

      <form className="graph-page__form" onSubmit={handleRun}>
        <div className="graph-page__field graph-page__field--question">
          <label htmlFor="graph-question">Question</label>
          <input
            id="graph-question"
            type="text"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="e.g. What is the recommended tyre pressure?"
            maxLength={500}
          />
        </div>

        <CategorySelect
          id="graph-category-filter"
          value={category}
          onChange={setCategory}
          categories={categories}
          status={categoriesStatus}
        />

        <div className="graph-page__field graph-page__field--k">
          <label htmlFor="graph-k">Chunks (k)</label>
          <input
            id="graph-k"
            type="number"
            min={1}
            max={20}
            value={k}
            onChange={(event) => {
              const next = Number(event.target.value);
              setK(Number.isFinite(next) ? Math.min(20, Math.max(1, next)) : 4);
            }}
          />
        </div>

        <button
          type="submit"
          className="graph-page__submit"
          disabled={runStatus === "loading" || !question.trim()}
        >
          {runStatus === "loading" ? <LoadingDots label="Running graph" /> : "Run"}
        </button>
      </form>

      {runStatus === "error" && runError && (
        <ErrorBanner kind={runError.kind} title="Graph run failed" message={runError.message} />
      )}

      {isComplete && runResult && (
        <div className="graph-page__result">
          <div className="chat-message chat-message--assistant">
            <div className="chat-bubble chat-bubble--assistant">
              <p className="graph-page__answer-label">
                Agent's answer
                <span className="graph-page__answer-duration">
                  {" "}
                  · total {runResult.total_duration_ms} ms
                </span>
              </p>
              <p>{runResult.answer}</p>
            </div>
          </div>

          {chunks.length > 0 && (
            <div className="graph-page__chunks">
              <h3>Retrieved chunks</h3>
              <ScoreLegend />
              <ul className="graph-page__result-list">
                {chunks.map((chunk, index) => (
                  <ResultRow
                    key={`${chunk.question}-${index}`}
                    result={chunk}
                    color={categoryColorMap.get(chunk.category)}
                    rank={index + 1}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {runStatus === "idle" && (
        <p className="graph-page__empty">
          Ask a question above to watch it flow through the graph — vector and keyword retrieval
          run in parallel, then fuse into ranked chunks before the final answer is generated.
        </p>
      )}
    </div>
  );
}
