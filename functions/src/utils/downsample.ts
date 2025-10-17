// Utilities for downsampling judge slider samples
// - Step changes with min delta 1 point
// - Optional cap around ~10Hz by enforcing min time delta

export type RawSample = { t: number; v: number };
export type RelSample = { t: number; v: number };

// Clamp value to 0..100
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/**
 * Convert absolute samples to relative timeline and reduce by step changes.
 * - Keeps first point at t>=0
 * - Emits a point when |v - lastV| >= 1 OR time since last kept >= minDtMs
 */
export function downsampleStepChanges(
  absSamples: RawSample[],
  startedAtMs: number,
  opts?: { minDtMs?: number; minDeltaV?: number }
): RelSample[] {
  const minDtMs = opts?.minDtMs ?? 100; // ~10Hz cap
  const minDeltaV = opts?.minDeltaV ?? 1; // at least 1 point change

  // Normalize, filter invalid, sort
  const norm = absSamples
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.v))
    .map((s) => ({ t: Math.floor(s.t - startedAtMs), v: clamp(Math.round(s.v)) }))
    .filter((s) => s.t >= 0)
    .sort((a, b) => a.t - b.t);

  if (norm.length === 0) return [];

  const out: RelSample[] = [];
  let lastV = norm[0].v;
  let lastT = norm[0].t;
  out.push({ t: lastT, v: lastV });

  for (let i = 1; i < norm.length; i++) {
    const s = norm[i];
    const dv = Math.abs(s.v - lastV);
    const dt = s.t - lastT;
    if (dv >= minDeltaV || dt >= minDtMs) {
      out.push({ t: s.t, v: s.v });
      lastV = s.v;
      lastT = s.t;
    }
  }
  return out;
}
