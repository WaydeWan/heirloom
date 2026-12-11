import "server-only";
import { redact } from "./env";

/** A small in-memory TTL cache. Lives as long as the server instance. */
export class TtlCache<V> {
  private map = new Map<string, { v: V; exp: number }>();
  constructor(private maxEntries = 2000) {}
  get(k: string): V | undefined {
    const e = this.map.get(k);
    if (!e) return undefined;
    if (Date.now() > e.exp) {
      this.map.delete(k);
      return undefined;
    }
    return e.v;
  }
  set(k: string, v: V, ttlMs: number) {
    if (this.map.size >= this.maxEntries) {
      const first = this.map.keys().next().value;
      if (first !== undefined) this.map.delete(first);
    }
    this.map.set(k, { v, exp: Date.now() + ttlMs });
  }
}

/** Limit how many async jobs run at once. */
export function limiter(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= concurrency) return;
    const run = queue.shift();
    if (run) {
      active++;
      run();
    }
  };
  return function limit<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
  };
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch() with a timeout and a few retries on 429 / 5xx.
 * Error messages are redacted so a key in a URL can never leak into logs or responses.
 */
export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const { timeoutMs = 20000, retries = 3, ...rest } = init;
  let attempt = 0;
  for (;;) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...rest, signal: ctrl.signal, cache: "no-store" });
      const text = await res.text();
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const retryAfter = Number(res.headers.get("retry-after"));
          const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 600 * 2 ** attempt;
          attempt++;
          await sleep(Math.min(wait, 8000));
          continue;
        }
      }
      if (!res.ok) {
        // No part of the URL goes into the message: some providers put the key in the host or path.
        throw new HttpError(res.status, `HTTP ${res.status}`, text.slice(0, 500));
      }
      return JSON.parse(text) as T;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (attempt < retries) {
        attempt++;
        await sleep(500 * 2 ** attempt);
        continue;
      }
      const name = e instanceof Error ? e.name : "Error";
      throw new Error(redact(`Request failed (${name === "AbortError" ? "timed out" : "network error"})`));
    } finally {
      clearTimeout(timer);
    }
  }
}
