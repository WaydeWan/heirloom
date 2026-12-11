// Measurement 1: are Heirloom's date-of-death prices right?
//
// For Solana tokens that also trade on Coinbase and/or Kraken, compare the price Heirloom uses for
// "the end of a date" with each exchange's daily close for that UTC day. Heirloom's price is
// CoinGecko's aggregated price (/coins/{id}/market_chart/range, last hourly point at or before
// 00:00 UTC of the next day), replaced by GeckoTerminal's on-chain daily close
// (/onchain/networks/solana/tokens/{mint}/ohlcv/day) when the two differ by more than 5%: the
// same functions as the app (pickAtOrBefore, reconcileDatePrice). Both the aggregated-only and
// the cross-checked numbers are reported. Writes inputs and every observed value to
// data/measure/valuation/.
//
// Usage: node --conditions=react-server --import tsx scripts/measure/valuation-check.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Solana tokens with a USD market on Coinbase and/or Kraken (checked 2026-12-10), with their Solana mints.
const TOKENS: Array<{ symbol: string; mint: string }> = [
  { symbol: "SOL", mint: "So11111111111111111111111111111111111111112" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "PYTH", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  { symbol: "JTO", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "ORCA", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { symbol: "RENDER", mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof" },
  { symbol: "HNT", mint: "hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux" },
  { symbol: "JITOSOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" },
  { symbol: "MSOL", mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So" },
  { symbol: "W", mint: "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ" },
  { symbol: "TRUMP", mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN" },
  { symbol: "POPCAT", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" },
  { symbol: "MEW", mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5" },
  { symbol: "KMNO", mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS" },
  { symbol: "DRIFT", mint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7" },
  { symbol: "TNSR", mint: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6" },
  { symbol: "ZEUS", mint: "ZEUS1aR7aX8DFFJf5QjWj2ftDDdNTroMNGo8YoQm3Gq" },
  { symbol: "FIDA", mint: "EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp" },
];

// The 1st and 15th of each month, 15 Jan 2025 to 15 Nov 2026.
function dates(): string[] {
  const out: string[] = [];
  for (let y = 2025; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      for (const d of [1, 15]) {
        const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        if (iso >= "2025-01-15" && iso <= "2026-11-15") out.push(iso);
      }
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(url: string): Promise<T> {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url, { headers: { "user-agent": "heirloom-measure/1.0", accept: "application/json" } });
    if (r.status === 429 || r.status >= 500) {
      await sleep(1500 * (i + 1));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}`);
    return (await r.json()) as T;
  }
  throw new Error(`gave up on ${new URL(url).host}`);
}

/** Coinbase Exchange daily candles: [time, low, high, open, close, volume], time = UTC day start. */
async function coinbaseCloses(product: string, fromIso: string, toIso: string): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  let start = Date.parse(fromIso + "T00:00:00Z");
  const end = Date.parse(toIso + "T00:00:00Z") + 86400_000;
  while (start < end) {
    const stop = Math.min(end, start + 290 * 86400_000);
    const url = `https://api.exchange.coinbase.com/products/${product}/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(stop).toISOString()}`;
    try {
      const rows = await getJson<number[][]>(url);
      for (const r of rows) out.set(r[0], r[4]);
    } catch {
      return out;
    }
    start = stop;
    await sleep(350);
  }
  return out;
}

/** Kraken daily OHLC: [time, open, high, low, close, vwap, volume, count], time = UTC day start. */
async function krakenCloses(pair: string, fromIso: string): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const since = Date.parse(fromIso + "T00:00:00Z") / 1000 - 1;
  const res = await getJson<{ error: string[]; result: Record<string, unknown> }>(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=1440&since=${since}`);
  if (res.error?.length) return out;
  for (const [k, v] of Object.entries(res.result)) {
    if (k === "last" || !Array.isArray(v)) continue;
    const rows = v as Array<[number, string, string, string, string]>;
    rows.slice(0, -1).forEach((r) => out.set(r[0], Number(r[4]))); // drop the still-open last candle
  }
  return out;
}

function pct(a: number, b: number) {
  return (Math.abs(a - b) / b) * 100;
}
function quantile(xs: number[], q: number) {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return NaN;
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

async function main() {
  loadEnv();
  const { coinChartRange, coinsListSolana, cgMode, tokenOhlcvDay } = await import("../../src/lib/server/coingecko");
  const { pickAtOrBefore, reconcileDatePrice, utcDayBounds } = await import("../../src/lib/pricing");
  // All on-chain daily closes for a token over the period (the endpoint returns at most 6 months per call).
  const onchainCloses = async (mint: string): Promise<Map<number, number>> => {
    const out = new Map<number, number>();
    let before = utcDayBounds(ds[ds.length - 1]).end + 1 + 86400;
    const stop = utcDayBounds(ds[0]).start;
    for (let i = 0; i < 6 && before > stop; i++) {
      let candles: Array<[number, number, number, number, number, number]> = [];
      try {
        candles = await tokenOhlcvDay(mint, before, 180);
      } catch {
        break;
      }
      if (candles.length === 0) break;
      for (const c of candles) out.set(c[0], c[4]);
      before = Math.min(...candles.map((c) => c[0])) - 1;
    }
    return out;
  };
  if (cgMode() !== "pro") console.warn("Warning: no CoinGecko Analyst key; this will be slow.");

  const outDir = "data/measure/valuation";
  mkdirSync(outDir, { recursive: true });
  const ds = dates();

  // CoinGecko ids by Solana mint (the same lookup the app uses).
  const list = await coinsListSolana();
  const idByMint = new Map(list.map((c) => [c.mint, c.id]));
  const solanaId = "solana";

  // Exchange markets.
  const cbProducts = new Set(
    (await getJson<Array<{ id: string; base_currency: string; quote_currency: string; status: string }>>("https://api.exchange.coinbase.com/products"))
      .filter((p) => p.quote_currency === "USD" && p.status === "online")
      .map((p) => p.base_currency),
  );
  const krPairs = new Map<string, string>();
  for (const [key, v] of Object.entries((await getJson<{ result: Record<string, { wsname?: string; altname: string }> }>("https://api.kraken.com/0/public/AssetPairs")).result)) {
    if (v.wsname?.endsWith("/USD")) krPairs.set(v.wsname.split("/")[0], key);
  }

  type Row = {
    date: string;
    symbol: string;
    coingecko_id: string;
    aggregated_price: number | null;
    aggregated_price_time: string | null;
    onchain_close: number | null;
    heirloom_price: number | null;
    heirloom_source: "aggregated" | "onchain" | "";
    coinbase_close: number | null;
    kraken_close: number | null;
  };
  const rows: Row[] = [];

  for (const t of TOKENS) {
    const id = t.symbol === "SOL" ? solanaId : idByMint.get(t.mint);
    if (!id) {
      console.log(`skip ${t.symbol}: no CoinGecko id for its mint`);
      continue;
    }
    const cb = cbProducts.has(t.symbol) ? await coinbaseCloses(`${t.symbol}-USD`, ds[0], ds[ds.length - 1]) : new Map<number, number>();
    const kr = krPairs.has(t.symbol) ? await krakenCloses(krPairs.get(t.symbol)!, ds[0]) : new Map<number, number>();
    // SOL itself is not cross-checked in the app (wrapped SOL has no on-chain daily series).
    const oc = t.symbol === "SOL" ? new Map<number, number>() : await onchainCloses(t.mint);
    let n = 0;
    for (const d of ds) {
      const { start, end } = utcDayBounds(d);
      const cbClose = cb.get(start) ?? null;
      const krClose = kr.get(start) ?? null;
      if (cbClose === null && krClose === null) continue;
      // Heirloom's method, exactly as in the scan: hourly CoinGecko prices for that day, last point at or before 00:00 UTC next day.
      let hp: [number, number] | null = null;
      try {
        hp = pickAtOrBefore(await coinChartRange(id, start, end + 3600), (end + 1) * 1000);
      } catch {
        hp = null;
      }
      const onchain = oc.get(start) ?? null;
      const choice = reconcileDatePrice(hp ? hp[1] : null, onchain);
      rows.push({
        date: d,
        symbol: t.symbol,
        coingecko_id: id,
        aggregated_price: hp ? hp[1] : null,
        aggregated_price_time: hp ? new Date(hp[0]).toISOString() : null,
        onchain_close: onchain,
        heirloom_price: choice ? choice.usd : null,
        heirloom_source: choice ? choice.from : "",
        coinbase_close: cbClose,
        kraken_close: krClose,
      });
      n++;
    }
    console.log(`${t.symbol.padEnd(8)} ${id.padEnd(26)} pairs=${n} coinbase=${cb.size > 0} kraken=${kr.size > 0}`);
  }

  // Results.
  const header =
    "date,symbol,coingecko_id,aggregated_price_usd,aggregated_price_time_utc,onchain_close_usd,heirloom_price_usd,heirloom_source,coinbase_close_usd,kraken_close_usd,heirloom_diff_vs_coinbase_pct,heirloom_diff_vs_kraken_pct,aggregated_diff_vs_reference_pct";
  const csv = [header];
  const diffs: number[] = [];
  const aggDiffs: number[] = [];
  const perToken = new Map<string, number[]>();
  for (const r of rows) {
    const ref = r.coinbase_close ?? r.kraken_close; // one reference per (token, date): Coinbase when listed, else Kraken
    const dc = r.heirloom_price !== null && r.coinbase_close ? pct(r.heirloom_price, r.coinbase_close) : null;
    const dk = r.heirloom_price !== null && r.kraken_close ? pct(r.heirloom_price, r.kraken_close) : null;
    const da = r.aggregated_price !== null && ref ? pct(r.aggregated_price, ref) : null;
    csv.push(
      [r.date, r.symbol, r.coingecko_id, r.aggregated_price ?? "", r.aggregated_price_time ?? "", r.onchain_close ?? "", r.heirloom_price ?? "", r.heirloom_source, r.coinbase_close ?? "", r.kraken_close ?? "", dc?.toFixed(4) ?? "", dk?.toFixed(4) ?? "", da?.toFixed(4) ?? ""].join(","),
    );
    const d = dc ?? dk;
    if (d !== null) {
      diffs.push(d);
      perToken.set(r.symbol, [...(perToken.get(r.symbol) ?? []), d]);
    }
    if (da !== null) aggDiffs.push(da);
  }
  writeFileSync(`${outDir}/results.csv`, csv.join("\n") + "\n");
  const stats = (xs: number[]) => ({
    comparisons: xs.length,
    abs_diff_pct: { median: quantile(xs, 0.5), p90: quantile(xs, 0.9), p99: quantile(xs, 0.99), max: Math.max(...xs) },
    share_within: Object.fromEntries([0.5, 1, 2, 5].map((x) => [`${x}%`, xs.filter((d) => d <= x).length / xs.length])),
  });
  const summary = {
    generated_at: new Date().toISOString(),
    method:
      "Heirloom price = CoinGecko aggregated price (/coins/{id}/market_chart/range, last hourly point at or before 00:00 UTC of the next day), replaced by GeckoTerminal's on-chain daily close (/onchain/networks/solana/tokens/{mint}/ohlcv/day) when they differ by more than 5% (the app's reconcileDatePrice). Reference = the exchange's daily close for that UTC day (Coinbase if listed, else Kraken).",
    tokens: perToken.size,
    dates: ds.length,
    missing_heirloom_price: rows.filter((r) => r.heirloom_price === null).length,
    onchain_used: rows.filter((r) => r.heirloom_source === "onchain").length,
    heirloom_with_crosscheck: stats(diffs),
    aggregated_only: stats(aggDiffs),
    per_token_median_abs_diff_pct: Object.fromEntries([...perToken].map(([k, v]) => [k, Number(quantile(v, 0.5).toFixed(3))])),
  };
  writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 2) + "\n");
  writeFileSync(`${outDir}/inputs.json`, JSON.stringify({ tokens: TOKENS, dates: ds }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().then(
  () => process.exit(0), // open keep-alive sockets would otherwise keep the process running
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
