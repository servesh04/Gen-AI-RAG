import { useState } from "react";
import { makeLinearScale, paddedDomain, ticksFor } from "../../lib/scale.js";
import "./ScatterPlot.css";

const VIEW_W = 860;
const VIEW_H = 480;
const MARGIN = { top: 24, right: 24, bottom: 44, left: 56 };

const SOURCE_TYPE_LABELS = { markdown: "FAQ", csv: "CSV", text: "TXT", pdf: "PDF" };

/**
 * Plain-SVG scatter plot of every FAQ chunk's 2D PCA projection, colored
 * by category. No charting library — per the brief.
 *
 * Mark spec (dataviz skill): markers >= 8px diameter with a transparent
 * hit area >= 24px (per-point, since the crosshair pattern doesn't apply
 * to scatter); hover AND focus show the same tooltip; a legend is always
 * present since there are >= 2 series and it doubles as the isolate
 * filter; recessive hairline gridlines/axes.
 */
export default function ScatterPlot({ points, colorMap, activeCategory }) {
  const [activeId, setActiveId] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [xMin, xMax] = paddedDomain(Math.min(...xs), Math.max(...xs));
  const [yMin, yMax] = paddedDomain(Math.min(...ys), Math.max(...ys));

  const scaleX = makeLinearScale([xMin, xMax], [MARGIN.left, VIEW_W - MARGIN.right]);
  const scaleY = makeLinearScale([yMin, yMax], [VIEW_H - MARGIN.bottom, MARGIN.top]);

  const xTicks = ticksFor([xMin, xMax], 6);
  const yTicks = ticksFor([yMin, yMax], 5);

  const shownId = pinnedId ?? activeId;
  const shownPoint = shownId != null ? points.find((p) => p.id === shownId) : null;

  function isDimmed(point) {
    return Boolean(activeCategory) && point.category !== activeCategory;
  }

  return (
    <div className="scatter-plot" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
      <svg
        className="scatter-plot__svg"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`Scatter plot of ${points.length} FAQ chunks projected to two dimensions, colored by category`}
      >
        {/* Gridlines */}
        {yTicks.map((tick) => (
          <line
            key={`gy-${tick}`}
            x1={MARGIN.left}
            x2={VIEW_W - MARGIN.right}
            y1={scaleY(tick)}
            y2={scaleY(tick)}
            className="scatter-plot__grid"
          />
        ))}
        {xTicks.map((tick) => (
          <line
            key={`gx-${tick}`}
            x1={scaleX(tick)}
            x2={scaleX(tick)}
            y1={MARGIN.top}
            y2={VIEW_H - MARGIN.bottom}
            className="scatter-plot__grid"
          />
        ))}

        {/* Axes */}
        <line
          x1={MARGIN.left}
          x2={VIEW_W - MARGIN.right}
          y1={VIEW_H - MARGIN.bottom}
          y2={VIEW_H - MARGIN.bottom}
          className="scatter-plot__axis"
        />
        <line
          x1={MARGIN.left}
          x2={MARGIN.left}
          y1={MARGIN.top}
          y2={VIEW_H - MARGIN.bottom}
          className="scatter-plot__axis"
        />

        {xTicks.map((tick) => (
          <text
            key={`xt-${tick}`}
            x={scaleX(tick)}
            y={VIEW_H - MARGIN.bottom + 18}
            textAnchor="middle"
            className="scatter-plot__tick-label"
          >
            {tick}
          </text>
        ))}
        {yTicks.map((tick) => (
          <text
            key={`yt-${tick}`}
            x={MARGIN.left - 10}
            y={scaleY(tick) + 4}
            textAnchor="end"
            className="scatter-plot__tick-label"
          >
            {tick}
          </text>
        ))}

        <text
          x={(MARGIN.left + VIEW_W - MARGIN.right) / 2}
          y={VIEW_H - 6}
          textAnchor="middle"
          className="scatter-plot__axis-label"
        >
          PCA dimension 1
        </text>
        <text
          x={-((MARGIN.top + VIEW_H - MARGIN.bottom) / 2)}
          y={16}
          textAnchor="middle"
          transform="rotate(-90)"
          className="scatter-plot__axis-label"
        >
          PCA dimension 2
        </text>

        {/* Points, dimmed ones drawn first so the highlighted set stays on top */}
        {points
          .slice()
          .sort((a, b) => Number(isDimmed(a)) - Number(isDimmed(b)))
          .map((point) => {
            const cx = scaleX(point.x);
            const cy = scaleY(point.y);
            const color = colorMap.get(point.category) || "#8a8071";
            const dimmed = isDimmed(point);
            const isShown = shownId === point.id;
            return (
              <g
                key={point.id}
                className={`scatter-plot__point${dimmed ? " is-dimmed" : ""}${
                  isShown ? " is-active" : ""
                }`}
                tabIndex={0}
                role="button"
                aria-label={`${point.question} — ${point.category}`}
                onMouseEnter={() => setActiveId(point.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(point.id)}
                onBlur={() => setActiveId(null)}
                onClick={() => setPinnedId((current) => (current === point.id ? null : point.id))}
              >
                {/* Transparent, oversized hit area (>=24px) */}
                <circle cx={cx} cy={cy} r={14} className="scatter-plot__hit" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isShown ? 7 : 5}
                  fill={color}
                  stroke={isShown ? "#430e15" : "rgba(11,11,11,0.35)"}
                  strokeWidth={isShown ? 2.5 : 1}
                />
              </g>
            );
          })}
      </svg>

      {shownPoint && (
        <div
          className="scatter-plot__tooltip"
          style={{
            left: `${(scaleX(shownPoint.x) / VIEW_W) * 100}%`,
            top: `${(scaleY(shownPoint.y) / VIEW_H) * 100}%`,
          }}
        >
          <span className="scatter-plot__tooltip-question">{shownPoint.question}</span>
          <span className="scatter-plot__tooltip-meta">
            <span
              className="scatter-plot__tooltip-dot"
              style={{ background: colorMap.get(shownPoint.category) || "#8a8071" }}
            />
            {shownPoint.category}
          </span>
          {shownPoint.source_type && (
            <span className="scatter-plot__tooltip-source">
              {SOURCE_TYPE_LABELS[shownPoint.source_type] || shownPoint.source_type} · {shownPoint.source}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
