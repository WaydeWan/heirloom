import "server-only";
import { PublicKey } from "@solana/web3.js";

// Input validation and per-IP rate limiting for the public API routes,
// so a public demo cannot be used to burn the CoinGecko or RPC quota.

export function isValidAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    return new PublicKey(s).toBytes().length === 32;
  } catch {
    return false;
  }
}

export function isSolName(s: string): boolean {
  return /^[a-z0-9-_]{1,63}\.sol$/i.test(s.trim());
}

const hits = new Map<string, number[]>();

/** Sliding-window limiter: at most `max` calls per `windowMs` per key. Not applied in local development. */
export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  if (process.env.NODE_ENV !== "production") return { ok: true, retryAfterSec: 0 };
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return { ok: false, retryAfterSec: Math.ceil((windowMs - (now - list[0])) / 1000) };
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= windowMs)) hits.delete(k);
  }
  return { ok: true, retryAfterSec: 0 };
}

/**
 * The client's IP for rate limiting. On Vercel these headers are set by the platform's edge
 * (client-supplied values are overwritten); behind another proxy, make sure it does the same.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "local";
}

let running = 0;
export const MAX_CONCURRENT_SCANS = 4;
export function tryStartScan(): boolean {
  if (running >= MAX_CONCURRENT_SCANS) return false;
  running++;
  return true;
}
export function endScan() {
  running = Math.max(0, running - 1);
}
