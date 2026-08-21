// Chart data-mark colors.
//
// These come from the `dataviz` skill's validated categorical palette
// (references/palette.md), run through its validator
// (scripts/validate_palette.js) against this app's actual chart surface
// (--surface #fdfaf2) — NOT hand-picked to "look on brand". The UI chrome
// (header, buttons, badges) uses the Royal Enfield maroon/gold tokens in
// src/styles/tokens.css instead; this file is only for data identity.
//
// Fixed hue order, never cycled (see color-formula.md check 1):
export const CATEGORICAL_PALETTE = [
  "#2a78d6", // 1 blue
  "#eb6834", // 2 orange
  "#1baf7a", // 3 aqua
  "#eda100", // 4 yellow
  "#e87ba4", // 5 magenta
  "#008300", // 6 green
  "#4a3aa7", // 7 violet
  "#e34948", // 8 red
];

// Validated (--mode light --surface #fdfaf2, --pairs all): worst CVD ΔE 9.2,
// worst normal-vision ΔE 24.0 — safe for scatter/legend use up to 3 series.
// Past slot 3 the all-pairs floor cannot be met by any ordering of 8 hues
// (see dataviz skill, color-formula.md check 4) — this app has up to ~9
// real FAQ categories, more than that safe cap, so categories beyond the
// 8 named hues fall back to this neutral gray. The trade-off is disclosed
// (not silently shipped): color is never the ONLY channel identifying a
// category here — every point/legend swatch also carries its category as
// text (legend label, tooltip), and the vector-explorer legend supports
// click-to-isolate so a reader can always confirm identity independent of
// hue discrimination.
export const CATEGORY_FALLBACK_COLOR = "#8a8071";

/**
 * Assigns each category name a fixed, stable color from the categorical
 * palette (by first-seen order), regardless of which order the caller's
 * `categories` list happens to arrive in from one call to the next.
 */
export function buildCategoryColorMap(categories) {
  const map = new Map();
  (categories || []).forEach((name, index) => {
    map.set(
      name,
      index < CATEGORICAL_PALETTE.length
        ? CATEGORICAL_PALETTE[index]
        : CATEGORY_FALLBACK_COLOR,
    );
  });
  return map;
}

export function colorForCategory(colorMap, name) {
  return colorMap.get(name) || CATEGORY_FALLBACK_COLOR;
}

// The three /api/search score fields are a fixed set of exactly three
// series (not category-dependent), so they get the first three validated
// slots — which also clear the stricter "all pairs adjacent" bar-chart
// check, not just the adjacent-only one.
export const METRIC_COLORS = {
  vector_score: CATEGORICAL_PALETTE[0], // blue
  keyword_score: CATEGORICAL_PALETTE[1], // orange
  combined_score: CATEGORICAL_PALETTE[2], // aqua
};

export const METRIC_LABELS = {
  vector_score: "Vector score",
  keyword_score: "Keyword score",
  combined_score: "Combined score",
};
