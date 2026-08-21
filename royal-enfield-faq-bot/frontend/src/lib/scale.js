// Minimal linear-scale + "nice tick" helpers for the vector-store scatter
// plot (no charting library — plain SVG per the brief).

/** Maps a value from a domain [d0, d1] to a range [r0, r1]. */
export function makeLinearScale([d0, d1], [r0, r1]) {
  const span = d1 - d0 || 1; // avoid divide-by-zero when all points share a value
  return (value) => r0 + ((value - d0) / span) * (r1 - r0);
}

/**
 * Pads a [min, max] domain by a fraction of its span on each side so
 * points never sit flush against the plot edge. Falls back to a small
 * fixed window when every value is identical.
 */
export function paddedDomain(min, max, paddingFraction = 0.12) {
  if (min === max) {
    return [min - 1, max + 1];
  }
  const span = max - min;
  const pad = span * paddingFraction;
  return [min - pad, max + pad];
}

/** Evenly spaced "nice-ish" tick values across a domain. */
export function ticksFor([d0, d1], count = 5) {
  const span = d1 - d0;
  if (span === 0) return [d0];
  const rawStep = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.abs(rawStep))));
  const residual = rawStep / magnitude;
  let niceResidual;
  if (residual >= 7.5) niceResidual = 10;
  else if (residual >= 3.5) niceResidual = 5;
  else if (residual >= 1.5) niceResidual = 2;
  else niceResidual = 1;
  const step = niceResidual * magnitude;

  const start = Math.ceil(d0 / step) * step;
  const ticks = [];
  for (let value = start; value <= d1 + step * 0.001; value += step) {
    ticks.push(Math.round(value * 1000) / 1000);
  }
  return ticks;
}
