import "server-only";
import { serverConfig } from "./env";
import { fetchJson, HttpError, limiter, TtlCache } from "./http";

// CoinGecko API client.
// - With a key (Analyst plan or any paid plan): https://pro-api.coingecko.com/api/v3, header x-cg-pro-api-key.
// - With a Demo key: https://api.coingecko.com/api/v3, header x-cg-demo-api-key.
// - Without a key (local development only): the keyless CoinGecko API for /coins, /simple and /nfts,
//   and GeckoTerminal's public API (CoinGecko's on-chain data) for /onchain paths.
// The key is only ever placed in a request header on the server. It is never logged or returned.

const PRO = "https://pro-api.coingecko.com/api/v3";
const PUBLIC = "https://api.coingecko.com/api/v3";
const GT_PUBLIC = "https://api.geckoterminal.com/api/v2";

export type CgMode = "pro" | "demo" | "keyless";

// A free Demo key used with COINGECKO_API_TIER=pro (the .env.example default) is detected on the
// first refusal, and the client switches to the Demo API for the rest of the process.
let demoDetected = false;

export function cgMode(): CgMode {
  const cfg = serverConfig();
  if (!cfg.coingecko.key) return "keyless";
  if (demoDetected) return "demo";
  return cfg.coingecko.tier === "demo" ? "demo" : "pro";
}

const cache = new TtlCache<unknown>(5000);
const proLimit = limiter(6);
const freeLimit = limiter(1);

// Keep request starts under the plan's per-minute limit (Analyst: 500 calls a minute).
let nextStart = 0;
async function pace(): Promise<void> {
  const gap = cgMode() === "pro" ? 1000 / 7 : 2500;
  const now = Date.now();
  const slot = Math.max(now, nextStart);
  nextStart = slot + gap;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

/** Endpoint families the current key was refused for (401/403), so callers can fall back and the report can say so. */
const refused = new Set<string>();
export function wasRefused(family: string): boolean {
  return refused.has(family);
}
export function refusedFamilies(): string[] {
  return [...refused];
}

export class CgError extends Error {
  constructor(
    public status: number,
    public family: string,
    message: string,
  ) {
    super(message);
  }
}

function buildUrl(path: string, params: Record<string, string | number | boolean | undefined>): { url: string; headers: Record<string, string> } {
  const mode = cgMode();
  const cfg = serverConfig();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const q = qs.toString() ? `?${qs.toString()}` : "";
  const headers: Record<string, string> = { accept: "application/json", "user-agent": "heirloom/0.1" };
  if (mode === "pro") {
    headers["x-cg-pro-api-key"] = cfg.coingecko.key as string;
    return { url: `${PRO}${path}${q}`, headers };
  }
  if (mode === "demo") {
    headers["x-cg-demo-api-key"] = cfg.coingecko.key as string;
    return { url: `${PUBLIC}${path}${q}`, headers };
  }
  if (path.startsWith("/onchain/")) {
    headers.accept = "application/json;version=20230203";
    return { url: `${GT_PUBLIC}${path.slice("/onchain".length)}${q}`, headers };
  }
  return { url: `${PUBLIC}${path}${q}`, headers };
}

/**
 * GET a CoinGecko path, e.g. cg("/simple/price", {ids: "solana", vs_currencies: "usd"}).
 * `family` groups endpoints for refusal tracking ("wallet-balances", "token-ohlcv", ...).
 */
export async function cg<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  opts: { family: string; ttlMs: number },
): Promise<T> {
  const sentAs = cgMode();
  const { url, headers } = buildUrl(path, params);
  const cacheKey = `${sentAs}|${path}|${JSON.stringify(params)}`;
  const hit = cache.get(cacheKey);
  if (hit !== undefined) return hit as T;
  if (refused.has(opts.family)) throw new CgError(403, opts.family, `CoinGecko refused ${opts.family} earlier in this session`);
  const limit = cgMode() === "pro" ? proLimit : freeLimit;
  try {
    const data = await limit(async () => {
      await pace();
      return fetchJson<T>(url, { headers, timeoutMs: 20000, retries: cgMode() === "pro" ? 3 : 5 });
    });
    cache.set(cacheKey, data, opts.ttlMs);
    return data;
  } catch (e) {
    if (e instanceof HttpError) {
      // CoinGecko tells Demo keys sent to the Pro server to use the public server instead.
      if (sentAs === "pro" && (e.status === 400 || e.status === 401) && /demo/i.test(e.body ?? "")) {
        demoDetected = true; // other requests in flight may have set it already
        return cg<T>(path, params, opts);
      }
      if (e.status === 401 || e.status === 403) refused.add(opts.family);
      throw new CgError(e.status, opts.family, `CoinGecko ${opts.family} answered HTTP ${e.status}`);
    }
    throw e;
  }
}

// ---------------- typed endpoint wrappers ----------------

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export interface WalletBalance {
  network: string;
  address: string;
  token_type: string;
  name: string;
  symbol: string;
  decimals: number;
  coingecko_coin_id: string | null;
  balance_raw: string;
  balance: string | null;
  price_usd: string | null;
  value_usd: string | null;
  total_reserve_in_usd: string | null;
}

/** Analyst-plan endpoint: every token a Solana wallet holds, with USD value and liquidity. */
export async function walletBalances(address: string): Promise<WalletBalance[]> {
  const out: WalletBalance[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await cg<{ data: { attributes: { balances: WalletBalance[]; total_holdings: number } } }>(
      `/onchain/wallets/${address}/balances`,
      { networks: "solana", per_page: 100, page },
      { family: "wallet-balances", ttlMs: 5 * MIN },
    );
    const b = res.data.attributes.balances ?? [];
    out.push(...b);
    if (b.length < 100 || out.length >= res.data.attributes.total_holdings) break;
  }
  return out;
}

export interface OnchainToken {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  image_url: string | null;
  coingecko_coin_id: string | null;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
  volume_usd?: { h24?: string | null };
  last_trade_timestamp?: string | null;
  topPool?: OnchainPool | null;
}

export interface OnchainPool {
  address: string;
  name: string;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  baseBalance: number | null;
  quoteBalance: number | null;
  baseLiquidityUsd: number | null;
  quoteLiquidityUsd: number | null;
  reserveUsd: number | null;
  poolCreatedAt: string | null;
}

interface JsonApiResource {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  relationships?: Record<string, { data: { id: string; type: string } | Array<{ id: string; type: string }> | null }>;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function idToAddress(id: string | undefined | null): string | null {
  if (!id) return null;
  const i = id.indexOf("_");
  return i >= 0 ? id.slice(i + 1) : id;
}

/**
 * Price, liquidity and the most liquid pool for up to 50 tokens per call (30 on the keyless API).
 * Mints whose batch could not be fetched are returned in `failed`, so callers can tell
 * "no market" apart from "lookup failed".
 */
export async function onchainTokens(mints: string[]): Promise<{ tokens: Map<string, OnchainToken>; failed: Set<string> }> {
  const out = new Map<string, OnchainToken>();
  const failed = new Set<string>();
  const batch = cgMode() === "pro" ? 50 : 30;
  for (let i = 0; i < mints.length; i += batch) {
    const chunk = mints.slice(i, i + batch);
    let res: { data: JsonApiResource[]; included?: JsonApiResource[] };
    try {
      res = await cg(
        `/onchain/networks/solana/tokens/multi/${chunk.join(",")}`,
        { include: "top_pools", include_composition: cgMode() === "keyless" ? undefined : true },
        { family: "onchain-tokens", ttlMs: 2 * MIN },
      );
    } catch (e) {
      if (e instanceof CgError && e.status === 404) continue;
      chunk.forEach((m) => failed.add(m));
      continue;
    }
    const pools = new Map<string, JsonApiResource>();
    for (const inc of res.included ?? []) if (inc.type === "pool") pools.set(inc.id, inc);
    for (const t of res.data ?? []) {
      const a = t.attributes;
      const topRel = t.relationships?.top_pools?.data;
      const topId = Array.isArray(topRel) ? topRel[0]?.id : undefined;
      const p = topId ? pools.get(topId) : undefined;
      let topPool: OnchainPool | null = null;
      if (p) {
        const pa = p.attributes;
        const baseRel = p.relationships?.base_token?.data;
        const quoteRel = p.relationships?.quote_token?.data;
        topPool = {
          address: String(pa.address ?? idToAddress(p.id)),
          name: String(pa.name ?? ""),
          baseTokenAddress: !Array.isArray(baseRel) && baseRel ? idToAddress(baseRel.id) : null,
          quoteTokenAddress: !Array.isArray(quoteRel) && quoteRel ? idToAddress(quoteRel.id) : null,
          baseBalance: num(pa.base_token_balance),
          quoteBalance: num(pa.quote_token_balance),
          baseLiquidityUsd: num(pa.base_token_liquidity_usd),
          quoteLiquidityUsd: num(pa.quote_token_liquidity_usd),
          reserveUsd: num(pa.reserve_in_usd),
          poolCreatedAt: (pa.pool_created_at as string) ?? null,
        };
      }
      const address = String(a.address);
      out.set(address, {
        address,
        name: String(a.name ?? ""),
        symbol: String(a.symbol ?? ""),
        decimals: Number(a.decimals ?? 0),
        image_url: (a.image_url as string) ?? null,
        coingecko_coin_id: (a.coingecko_coin_id as string) ?? null,
        price_usd: (a.price_usd as string) ?? null,
        total_reserve_in_usd: (a.total_reserve_in_usd as string) ?? null,
        volume_usd: a.volume_usd as OnchainToken["volume_usd"],
        last_trade_timestamp: (a.last_trade_timestamp as string) ?? null,
        topPool,
      });
    }
  }
  return { tokens: out, failed };
}

export interface TokenInfo {
  address: string;
  name: string;
  symbol: string;
  coingecko_coin_id: string | null;
  gt_score: number | null;
  gt_verified: boolean | null;
  mint_authority: string | null;
  freeze_authority: string | null;
  is_honeypot: string | null;
  is_nsfw: boolean | null;
  holders: { count: number | null } | null;
  websites?: string[];
  image_url?: string | null;
}

/** Token metadata and security fields (mint/freeze authority, honeypot, GT score, holders). */
export async function tokenInfo(mint: string): Promise<TokenInfo | null> {
  try {
    const res = await cg<{ data: { attributes: Record<string, unknown> } }>(
      `/onchain/networks/solana/tokens/${mint}/info`,
      {},
      { family: "token-info", ttlMs: 6 * HOUR },
    );
    const a = res.data.attributes;
    const holders = a.holders as { count?: number } | null | undefined;
    return {
      address: String(a.address ?? mint),
      name: String(a.name ?? ""),
      symbol: String(a.symbol ?? ""),
      coingecko_coin_id: (a.coingecko_coin_id as string) ?? null,
      gt_score: num(a.gt_score),
      gt_verified: typeof a.gt_verified === "boolean" ? a.gt_verified : null,
      mint_authority: (a.mint_authority as string) ?? null,
      freeze_authority: (a.freeze_authority as string) ?? null,
      is_honeypot: a.is_honeypot === undefined || a.is_honeypot === null ? null : String(a.is_honeypot),
      is_nsfw: typeof a.is_nsfw === "boolean" ? a.is_nsfw : null,
      holders: holders ? { count: num(holders.count) } : null,
      websites: Array.isArray(a.websites) ? (a.websites as string[]) : [],
      image_url: (a.image_url as string) ?? null,
    };
  } catch (e) {
    if (e instanceof CgError && e.status === 404) return null;
    throw e;
  }
}

/** Listed coins: hourly prices for a short window (CoinGecko picks hourly granularity for 1-90 day ranges). */
export async function coinChartRange(coinId: string, fromUnix: number, toUnix: number): Promise<Array<[number, number]>> {
  const res = await cg<{ prices: Array<[number, number]> }>(
    `/coins/${encodeURIComponent(coinId)}/market_chart/range`,
    { vs_currency: "usd", from: fromUnix, to: toUnix, precision: "full" },
    { family: "coin-chart", ttlMs: toUnix * 1000 < Date.now() - DAY ? 7 * DAY : 10 * MIN },
  );
  return res.prices ?? [];
}

export async function simplePrice(ids: string[]): Promise<Record<string, { usd?: number; last_updated_at?: number }>> {
  if (ids.length === 0) return {};
  return cg(
    "/simple/price",
    { ids: ids.join(","), vs_currencies: "usd", include_last_updated_at: true, precision: "full" },
    { family: "simple-price", ttlMs: 2 * MIN },
  );
}

/** Daily candles for an on-chain token (most liquid pool), ending before `beforeUnix`. Analyst plan. */
export async function tokenOhlcvDay(mint: string, beforeUnix: number, limit = 3): Promise<Array<[number, number, number, number, number, number]>> {
  const res = await cg<{ data: { attributes: { ohlcv_list: Array<[number, number, number, number, number, number]> } } }>(
    `/onchain/networks/solana/tokens/${mint}/ohlcv/day`,
    { before_timestamp: beforeUnix, limit, currency: "usd", include_empty_intervals: true },
    { family: "token-ohlcv", ttlMs: 7 * DAY },
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

/** Hourly candles for a token, for a date of death that ends at a time other than midnight UTC. */
export async function tokenOhlcvHour(mint: string, beforeUnix: number, limit = 3): Promise<Array<[number, number, number, number, number, number]>> {
  const res = await cg<{ data: { attributes: { ohlcv_list: Array<[number, number, number, number, number, number]> } } }>(
    `/onchain/networks/solana/tokens/${mint}/ohlcv/hour`,
    { before_timestamp: beforeUnix, limit, currency: "usd", include_empty_intervals: true },
    { family: "token-ohlcv", ttlMs: 7 * DAY },
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

/** Hourly candles for one pool (see poolOhlcvDay). */
export async function poolOhlcvHour(pool: string, token: string, beforeUnix: number, limit = 3): Promise<Array<[number, number, number, number, number, number]>> {
  const res = await cg<{ data: { attributes: { ohlcv_list: Array<[number, number, number, number, number, number]> } } }>(
    `/onchain/networks/solana/pools/${pool}/ohlcv/hour`,
    { before_timestamp: beforeUnix, limit, currency: "usd", token, include_empty_intervals: true },
    { family: "pool-ohlcv", ttlMs: 7 * DAY },
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

/** Daily candles for one pool. `token` picks which side's price ("base", "quote" or a token address). */
export async function poolOhlcvDay(pool: string, token: string, beforeUnix: number, limit = 3): Promise<Array<[number, number, number, number, number, number]>> {
  const res = await cg<{ data: { attributes: { ohlcv_list: Array<[number, number, number, number, number, number]> } } }>(
    `/onchain/networks/solana/pools/${pool}/ohlcv/day`,
    { before_timestamp: beforeUnix, limit, currency: "usd", token, include_empty_intervals: true },
    { family: "pool-ohlcv", ttlMs: 7 * DAY },
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

/** Every CoinGecko-listed coin with a Solana token address (about 7,000), cached for a day. */
export async function coinsListSolana(): Promise<Array<{ id: string; name: string; symbol: string; mint: string }>> {
  const all = await cg<Array<{ id: string; name: string; symbol: string; platforms?: Record<string, string | null> }>>(
    "/coins/list",
    { include_platform: true },
    { family: "coins-list", ttlMs: DAY },
  );
  const out: Array<{ id: string; name: string; symbol: string; mint: string }> = [];
  for (const c of all) {
    const mint = c.platforms?.solana;
    if (mint) out.push({ id: c.id, name: c.name, symbol: c.symbol, mint });
  }
  return out;
}

export interface NftListItem {
  id: string;
  contract_address: string | null;
  name: string;
  asset_platform_id: string;
  symbol: string;
}

/** All NFT collections CoinGecko tracks on Solana (paged, cached for a day). */
export async function nftListSolana(): Promise<NftListItem[]> {
  const all: NftListItem[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await cg<NftListItem[]>(
      "/nfts/list",
      { asset_platform_id: "solana", per_page: 250, page },
      { family: "nft-list", ttlMs: DAY },
    );
    all.push(...res);
    if (res.length < 250) break;
  }
  return all;
}

export interface NftCollection {
  id: string;
  name: string;
  floor_price: { native_currency: number | null; usd: number | null };
  native_currency_symbol?: string;
}

export async function nftCollection(id: string): Promise<NftCollection | null> {
  try {
    return await cg<NftCollection>(`/nfts/${encodeURIComponent(id)}`, {}, { family: "nft-collection", ttlMs: 30 * MIN });
  } catch (e) {
    if (e instanceof CgError && e.status === 404) return null;
    throw e;
  }
}

/** Floor price history (USD) for a collection, `days` back from now. Analyst plan. */
export async function nftFloorHistory(id: string, days: number): Promise<Array<[number, number]>> {
  const res = await cg<{ floor_price_usd: Array<[number, number]> }>(
    `/nfts/${encodeURIComponent(id)}/market_chart`,
    { days: Math.max(1, Math.ceil(days)) },
    { family: "nft-chart", ttlMs: 6 * HOUR },
  );
  return res.floor_price_usd ?? [];
}

export interface WalletTransfer {
  /** CoinGecko's identifier for this transfer (unique even when one transaction has several). */
  id?: string;
  block_number?: number;
  tx_hash: string;
  direction: "in" | "out";
  token_address: string;
  amount_raw: string;
  amount: string | null;
  block_timestamp: string;
  from_address: string;
  to_address: string;
  symbol: string;
  decimals: number;
}

/** Analyst-plan endpoint: SPL token transfers in or out of a wallet, in windows of at most 30 days. */
export async function walletTransfers(address: string, fromIso: string, toIso: string, maxPages = 5): Promise<{ items: WalletTransfer[]; complete: boolean }> {
  const items: WalletTransfer[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const res = await cg<{ data: Array<{ id: string; attributes: WalletTransfer }>; meta: { next_cursor: string | null } }>(
      `/onchain/networks/solana/wallets/${address}/transfers`,
      { from: fromIso, to: toIso, per_page: 300, cursor },
      { family: "wallet-transfers", ttlMs: 10 * MIN },
    );
    items.push(...res.data.map((d) => ({ ...d.attributes, id: d.id })));
    if (!res.meta?.next_cursor) return { items, complete: true };
    cursor = res.meta.next_cursor;
  }
  return { items, complete: false };
}
