import { METRIC_COLORS, METRIC_LABELS } from "../../lib/palette.js";
import "./ScoreBars.css";

const METRIC_KEYS = ["vector_score", "keyword_score", "combined_score"];

/**
 * Small grouped-bar comparison of a single search result's three score
 * legs. Bars share one 0-1 scale so vector vs. keyword vs. combined
 * ranking is visible at a glance, not just three numbers.
 *
 * Mark spec follows the dataviz skill: thin bar, 4px rounded data-end,
 * square baseline, value labeled at the tip (also the WARN-contrast
 * relief for the aqua "combined" hue on this light surface).
 */
export default function ScoreBars({ scores }) {
  return (
    <div className="score-bars" role="img" aria-label={describeScores(scores)}>
      {METRIC_KEYS.map((key) => {
        const value = typeof scores[key] === "number" ? scores[key] : 0;
        const pct = Math.max(0, Math.min(1, value)) * 100;
        return (
          <div className="score-bars__row" key={key}>
            <span className="score-bars__label sr-only">{METRIC_LABELS[key]}</span>
            <div className="score-bars__track">
              <div
                className="score-bars__fill"
                style={{ width: `${pct}%`, background: METRIC_COLORS[key] }}
              />
            </div>
            <span className="score-bars__value">{value.toFixed(2)}</span>
          </div>
        );
      })}
    </div>
  );
}

function describeScores(scores) {
  return METRIC_KEYS.map((key) => `${METRIC_LABELS[key]} ${(scores[key] ?? 0).toFixed(2)}`).join(
    ", ",
  );
}

export function ScoreLegend() {
  return (
    <div className="score-legend">
      {METRIC_KEYS.map((key) => (
        <span className="score-legend__item" key={key}>
          <span
            className="score-legend__dot"
            style={{ background: METRIC_COLORS[key] }}
            aria-hidden="true"
          />
          {METRIC_LABELS[key]}
        </span>
      ))}
    </div>
  );
}
