import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { redact } from "./env";

/**
 * When the current request must be finished (ms since epoch). API routes that run inside a
 * serverless time limit set it; every request started under it gets a shorter timeout and no
 * retry that would run past it, so the route can always send its answer in time.
 */
export const requestDeadline = new AsyncLocalStorage<number>();

export class DeadlineError extends Error {
  constructor() {
    super("Skipped: the lookup ran out of time.");
    this.name = "DeadlineError";
  }
}

/** Milliseconds left before the current request's deadline, or null when there is none. */
export function timeLeftMs(): number | null {
  const d = requestDeadline.getStore();
  return d === undefined ? null : d - Date.now();
}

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
  // A retry is worth starting only if it can finish before the request's deadline.
  const canWait = (waitMs: number) => {
    const left = timeLeftMs();
    return left === null || left - waitMs > 2000;
  };
  for (;;) {
    const left = timeLeftMs();
    if (left !== null && left < 1000) throw new DeadlineError();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), left === null ? timeoutMs : Math.min(timeoutMs, left - 500));
    try {
      const res = await fetch(url, { ...rest, signal: ctrl.signal, cache: "no-store" });
      const text = await res.text();
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const wait = Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 600 * 2 ** attempt, 8000);
        if (attempt < retries && canWait(wait)) {
          attempt++;
          await sleep(wait);
          continue;
        }
      }
      if (!res.ok) {
        // No part of the URL goes into the message: some providers put the key in the host or path.
        throw new HttpError(res.status, `HTTP ${res.status}`, text.slice(0, 500));
      }
      return JSON.parse(text) as T;
    } catch (e) {
      if (e instanceof HttpError || e instanceof DeadlineError) throw e;
      if (attempt < retries && canWait(500 * 2 ** (attempt + 1))) {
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
