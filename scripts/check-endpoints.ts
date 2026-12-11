// Checks every CoinGecko endpoint Heirloom relies on with the configured key.
// Prints only status, latency and response shape; never the key.
// Usage: node --conditions=react-server --import tsx scripts/check-endpoints.ts

import { existsSync, readFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Public organisation wallet (Grape DAO treasury) and well-known tokens.
const WALLET = "HNT72fiRxX1QoqfWvKUd7a2vCeiJdPfcFdHfyqc7YwvL";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

async function main() {
  loadEnv();
  const { cg, cgMode, CgError } = await import("../src/lib/server/coingecko");
  console.log(`mode: ${cgMode()}`);
  const day = (iso: string) => Math.floor(Date.parse(iso + "T00:00:00Z") / 1000);
  const checks: Array<[string, string, Record<string, string | number | boolean | undefined>, (r: unknown) => string]> = [
    ["wallet balances (Analyst)", `/onchain/wallets/${WALLET}/balances`, { networks: "solana", per_page: 100 }, (r) => {
      const a = (r as { data: { attributes: { total_holdings: number; balances: Array<{ symbol: string; total_reserve_in_usd: string | null; token_type: string }> } } }).data.attributes;
      return `holdings=${a.total_holdings}; symbols=${a.balances.map((b) => `${b.symbol}(${b.token_type})`).join(",")}; reserve field present=${a.balances.some((b) => b.total_reserve_in_usd !== undefined)}`;
    }],
    ["wallet transfers (Analyst)", `/onchain/networks/solana/wallets/${WALLET}/transfers`, { from: "2026-11-15", to: "2026-12-10", per_page: 50 }, (r) => {
      const x = r as { data: unknown[]; meta: { next_cursor: string | null } };
      return `transfers=${x.data.length}; next_cursor=${x.meta?.next_cursor ? "yes" : "no"}`;
    }],
    ["tokens multi + composition", `/onchain/networks/solana/tokens/multi/${BONK},${JUP}`, { include: "top_pools", include_composition: true }, (r) => {
      const x = r as { data: Array<{ attributes: { symbol: string; price_usd: string } }>; included?: Array<{ attributes: Record<string, unknown>; relationships?: Record<string, unknown> }> };
      const p = x.included?.[0];
      return `tokens=${x.data.map((d) => d.attributes.symbol).join(",")}; pool fields: base_token_balance=${p ? p.attributes.base_token_balance !== undefined : "?"} quote_token_liquidity_usd=${p ? p.attributes.quote_token_liquidity_usd !== undefined : "?"} base_token rel=${p ? Boolean(p.relationships?.base_token) : "?"}`;
    }],
    ["token info (security)", `/onchain/networks/solana/tokens/${BONK}/info`, {}, (r) => {
      const a = (r as { data: { attributes: Record<string, unknown> } }).data.attributes;
      return ["gt_score", "gt_verified", "mint_authority", "freeze_authority", "is_honeypot", "is_nsfw", "holders"].map((k) => `${k}=${JSON.stringify(a[k])?.slice(0, 40)}`).join("; ");
    }],
    ["token OHLCV day (Analyst)", `/onchain/networks/solana/tokens/${BONK}/ohlcv/day`, { before_timestamp: day("2026-06-02"), limit: 2, currency: "usd", include_empty_intervals: true }, (r) => {
      const l = (r as { data: { attributes: { ohlcv_list: number[][] } } }).data.attributes.ohlcv_list;
      return `candles=${l.length}; first=${JSON.stringify(l[0])}`;
    }],
    ["coin market_chart/range", "/coins/solana/market_chart/range", { vs_currency: "usd", from: day("2026-06-01"), to: day("2026-06-02") + 3600, precision: "full" }, (r) => {
      const p = (r as { prices: number[][] }).prices;
      return `points=${p.length}; last=${JSON.stringify(p[p.length - 1])}`;
    }],
    ["simple price", "/simple/price", { ids: "solana,usd-coin", vs_currencies: "usd", include_last_updated_at: true }, (r) => JSON.stringify(r).slice(0, 120)],
    ["coins list + platforms", "/coins/list", { include_platform: true }, (r) => {
      const l = r as Array<{ platforms?: Record<string, string> }>;
      return `coins=${l.length}; with solana address=${l.filter((c) => c.platforms?.solana).length}`;
    }],
    ["token list (solana)", "/token_lists/solana/all.json", {}, (r) => `tokens=${(r as { tokens?: unknown[] }).tokens?.length}`],
    ["nfts list (solana)", "/nfts/list", { asset_platform_id: "solana", per_page: 250, page: 1 }, (r) => {
      const l = r as Array<{ contract_address: string | null }>;
      return `collections(page1)=${l.length}; with contract_address=${l.filter((c) => c.contract_address).length}`;
    }],
    ["nft collection", "/nfts/mad-lads", {}, (r) => {
      const x = r as { name: string; floor_price?: { usd?: number }; contract_address?: string };
      return `name=${x.name}; floor_usd=${x.floor_price?.usd}; contract_address=${x.contract_address ?? "-"}`;
    }],
    ["nft floor history (Analyst)", "/nfts/mad-lads/market_chart", { days: 30 }, (r) => `floor points=${(r as { floor_price_usd?: unknown[] }).floor_price_usd?.length}`],
    ["usdc contract lookup", `/coins/solana/contract/${USDC}`, {}, (r) => `id=${(r as { id: string }).id}`],
  ];

  for (const [label, path, params, summarize] of checks) {
    const t0 = Date.now();
    try {
      const r = await cg<unknown>(path, params, { family: `check:${label}`, ttlMs: 1 });
      console.log(`OK   ${label.padEnd(30)} ${String(Date.now() - t0).padStart(5)} ms  ${summarize(r)}`);
    } catch (e) {
      const status = e instanceof CgError ? e.status : "error";
      console.log(`FAIL ${label.padEnd(30)} ${String(Date.now() - t0).padStart(5)} ms  status=${status} ${e instanceof Error ? e.message.slice(0, 80) : ""}`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
