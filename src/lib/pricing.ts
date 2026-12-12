// Shared helpers for picking the price "at the end of a date". Used by the scan and by the
// measurement script, so the measured method is exactly the app's method.

/** The last [timestampMs, price] point at or before `tMs`, or null. */
export function pickAtOrBefore(points: Array<[number, number]>, tMs: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const p of points) if (p[0] <= tMs && (!best || p[0] > best[0])) best = p;
  return best;
}

export interface DatePriceChoice {
  usd: number;
  /** Which source was chosen. */
  from: "aggregated" | "onchain";
  /** Absolute difference between the two sources, in percent, when both exist. */
  diffPct: number | null;
}

/**
 * Choose the price for a date from CoinGecko's aggregated price and the on-chain close at the end of it.
 * The aggregated price is used unless the on-chain close differs from it by more than
 * `thresholdPct`; then the on-chain close (actual trades on Solana that day) is used and the
 * disagreement is reported. Checked against Coinbase and Kraken closes in data/measure/valuation.
 */
export function reconcileDatePrice(aggregated: number | null, onchain: number | null, thresholdPct = 5): DatePriceChoice | null {
  if (aggregated === null && onchain === null) return null;
  if (aggregated === null) return { usd: onchain as number, from: "onchain", diffPct: null };
  if (onchain === null || !(onchain > 0)) return { usd: aggregated, from: "aggregated", diffPct: null };
  const diffPct = (Math.abs(aggregated - onchain) / onchain) * 100;
  return diffPct > thresholdPct ? { usd: onchain, from: "onchain", diffPct } : { usd: aggregated, from: "aggregated", diffPct };
}

/**
 * Start (Unix seconds) of the last on-chain candle that had closed by `endUnix`. Candles start on whole
 * steps of `stepSec` in UTC, so a day that ends at half past (India) uses the hour that closed before it.
 */
export function lastClosedCandleStart(endUnix: number, stepSec: number): number {
  return Math.floor(endUnix / stepSec) * stepSec - stepSec;
}

/** Unix seconds: [start of the UTC day, end of the UTC day] for a YYYY-MM-DD date. */
export function utcDayBounds(iso: string): { start: number; end: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) / 1000;
  return { start, end: start + 86400 - 1 };
}
