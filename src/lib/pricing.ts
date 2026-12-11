// Shared helpers for picking the price "at the end of a date". Used by the scan and by the
// measurement script, so the measured method is exactly the app's method.

/** The last [timestampMs, price] point at or before `tMs`, or null. */
export function pickAtOrBefore(points: Array<[number, number]>, tMs: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const p of points) if (p[0] <= tMs && (!best || p[0] > best[0])) best = p;
  return best;
}

/** Unix seconds: [start of the UTC day, end of the UTC day] for a YYYY-MM-DD date. */
export function utcDayBounds(iso: string): { start: number; end: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) / 1000;
  return { start, end: start + 86400 - 1 };
}
