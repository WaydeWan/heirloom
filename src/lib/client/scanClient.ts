"use client";

import type { ScanEvent, ScanResult } from "../types";

const KEY = (address: string, date: string, tz: string) => `heirloom:scan:${address}|${date}|${tz}`;

export function loadCached(address: string, date: string, tz = "UTC"): ScanResult | null {
  try {
    const raw = sessionStorage.getItem(KEY(address, date, tz));
    if (!raw) return null;
    const r = JSON.parse(raw) as ScanResult;
    // Keep cached results for 15 minutes.
    if (Date.now() - new Date(r.generatedAt).getTime() > 15 * 60_000) return null;
    return r;
  } catch {
    return null;
  }
}

export function saveCached(address: string, date: string, r: ScanResult, tz = "UTC") {
  // Keep only results a retry would not improve.
  if (r.pricesIncomplete || r.rebuild.reason === "lookup-failed" || r.rebuild.reason === "time-limit") return;
  try {
    sessionStorage.setItem(KEY(address, date, tz), JSON.stringify(r));
  } catch {
    /* storage full or disabled: fine */
  }
}

/** POST /api/scan and stream NDJSON events to `onEvent`. */
export async function runScan(address: string, date: string, onEvent: (ev: ScanEvent) => void, signal?: AbortSignal, tz = "UTC"): Promise<void> {
  const res = await fetch("/api/scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, date, tz }),
    signal,
  });
  if (!res.body) {
    onEvent({ type: "error", message: "No response from the server." });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let sawEnd = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const ev = JSON.parse(line) as ScanEvent;
        if (ev.type !== "progress") sawEnd = true;
        onEvent(ev);
      } catch {
        /* ignore partial lines */
      }
    }
  }
  let finished = false;
  if (buf.trim()) {
    try {
      const ev = JSON.parse(buf.trim()) as ScanEvent;
      onEvent(ev);
      finished = ev.type !== "progress";
    } catch {
      /* ignore */
    }
  }
  if (!finished && !sawEnd) onEvent({ type: "error", message: "The lookup stopped before it finished (it may have taken too long). Please try again." });
}
