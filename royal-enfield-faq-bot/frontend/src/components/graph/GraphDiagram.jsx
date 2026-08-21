import { useState } from "react";
import { computeGraphLayout } from "../../lib/graphLayout.js";
import "./GraphDiagram.css";

const VIEW_W = 900;
const VIEW_H = 360;
const BOX_W = 172;
const BOX_H = 60;
const MAX_LINE_CHARS = 20;

const KIND_LABELS = {
  control: "Control",
  retrieval: "Retrieval",
  fusion: "Fusion",
  generation: "Generation",
};

/**
 * Plain-SVG pipeline diagram, same no-library technique as
 * ../vectors/ScatterPlot.jsx (manual scales/positions, hover+focus+click-
 * pin tooltip). Node positions come from computeGraphLayout (a generic
 * layered layout, not hand-placed per node id) so the fan-out at
 * retrieve_vector/retrieve_keyword and fan-in at combine_rank always land
 * in their own columns without edges crossing a box.
 *
 * `getStatus(nodeId)` -> "idle" | "active" | "done"
 * `getTrace(nodeId)` -> { order, duration_ms, summary } | undefined
 */
export default function GraphDiagram({ nodes, edges, getStatus, getTrace }) {
  const [hoverId, setHoverId] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);

  const positions = computeGraphLayout(nodes, edges, { width: VIEW_W, height: VIEW_H });
  const shownId = pinnedId ?? hoverId;
  const shownNode = shownId != null ? nodes.find((n) => n.id === shownId) : null;
  const shownTrace = shownId != null ? getTrace(shownId) : null;
  const shownPos = shownId != null ? positions.get(shownId) : null;

  return (
    <div className="graph-diagram" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
      <svg
        className="graph-diagram__svg"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`Agent pipeline diagram with ${nodes.length} steps`}
      >
        <defs>
          <marker
            id="graph-arrow-idle"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="graph-diagram__arrow-fill--idle" />
          </marker>
          <marker
            id="graph-arrow-flow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="graph-diagram__arrow-fill--flow" />
          </marker>
        </defs>

        {edges.map((edge, index) => {
          const from = positions.get(edge.from);
          const to = positions.get(edge.to);
          if (!from || !to) return null;
          const x1 = from.x + BOX_W / 2;
          const y1 = from.y;
          const x2 = to.x - BOX_W / 2;
          const y2 = to.y;
          const cx = x1 + (x2 - x1) / 2;
          const targetStatus = getStatus(edge.to);
          const sourceStatus = getStatus(edge.from);
          const flowing =
            targetStatus !== "idle" && (sourceStatus === "done" || sourceStatus === "active");
          return (
            <path
              key={`${edge.from}-${edge.to}-${index}`}
              d={`M${x1},${y1} C${cx},${y1} ${cx},${y2} ${x2},${y2}`}
              className={`graph-diagram__edge${flowing ? " is-flowing" : ""}`}
              markerEnd={`url(#graph-arrow-${flowing ? "flow" : "idle"})`}
            />
          );
        })}

        {nodes.map((node) => {
          const pos = positions.get(node.id);
          if (!pos) return null;
          const status = getStatus(node.id);
          const trace = getTrace(node.id);
          const isShown = shownId === node.id;
          const lines = wrapLabel(node.label);
          return (
            <g
              key={node.id}
              className={`graph-diagram__node graph-diagram__node--${node.kind} is-${status}${
                isShown ? " is-shown" : ""
              }`}
              tabIndex={0}
              role="button"
              aria-label={describeNode(node, status, trace)}
              transform={`translate(${pos.x - BOX_W / 2}, ${pos.y - BOX_H / 2})`}
              onMouseEnter={() => setHoverId(node.id)}
              onMouseLeave={() => setHoverId(null)}
              onFocus={() => setHoverId(node.id)}
              onBlur={() => setHoverId(null)}
              onClick={() => setPinnedId((current) => (current === node.id ? null : node.id))}
            >
              <rect
                className="graph-diagram__box"
                width={BOX_W}
                height={BOX_H}
                rx={14}
              />
              <text className="graph-diagram__label" x={BOX_W / 2} y={BOX_H / 2 - (lines.length > 1 ? 6 : 0)}>
                {lines.map((line, i) => (
                  <tspan key={i} x={BOX_W / 2} dy={i === 0 ? 0 : 15}>
                    {line}
                  </tspan>
                ))}
              </text>
              {status === "active" && (
                <text className="graph-diagram__status" x={BOX_W / 2} y={BOX_H - 9}>
                  running…
                </text>
              )}
              {status === "done" && trace && (
                <text className="graph-diagram__status graph-diagram__status--done" x={BOX_W / 2} y={BOX_H - 9}>
                  ✓ {trace.duration_ms} ms
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {shownNode && (
        <div
          className="graph-diagram__tooltip"
          style={{
            left: `${(shownPos.x / VIEW_W) * 100}%`,
            top: `${((shownPos.y - BOX_H / 2) / VIEW_H) * 100}%`,
          }}
        >
          <span className="graph-diagram__tooltip-title">{shownNode.label}</span>
          <span className="graph-diagram__tooltip-kind">{KIND_LABELS[shownNode.kind] || shownNode.kind}</span>
          {shownTrace && (
            <>
              <span className="graph-diagram__tooltip-summary">{shownTrace.summary}</span>
              <span className="graph-diagram__tooltip-duration">{shownTrace.duration_ms} ms · order {shownTrace.order}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function wrapLabel(label) {
  const words = String(label ?? "").split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > MAX_LINE_CHARS && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

function describeNode(node, status, trace) {
  const base = `${node.label} — ${KIND_LABELS[node.kind] || node.kind} step, ${status}`;
  return trace ? `${base}, took ${trace.duration_ms} ms: ${trace.summary}` : base;
}
