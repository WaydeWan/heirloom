// Measurement 2: how often does Heirloom tell a family to ignore a real token?
//
// Ground truth that does not come from Heirloom or CoinGecko: Jupiter's list of verified Solana
// tokens (https://lite-api.jup.ag/tokens/v2/tag?query=verified). Every verified token is run
// through the same classifier the app uses, with the same CoinGecko inputs (on-chain market data,
// token security info, the listed-coin index for copy detection). A verified token that lands in
// "spam or scam: don't touch" is a false alarm.
//
// Wallet context is not available here, so two settings are reported:
// - "held on the date": the token was already in the wallet on the date of death (the usual case);
// - "worst case": every token is treated as having arrived after the date of death.
//
// Usage: node --conditions=react-server --import tsx scripts/measure/spam-false-alarms.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

interface JupToken {
  id: string;
  name: string;
  symbol: string;
  tags?: string[];
  isVerified?: boolean;
}

function wilson(k: number, n: number) {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

async function main() {
  loadEnv();
  const { onchainTokens, tokenInfo, coinsListSolana, cgMode } = await import("../../src/lib/server/coingecko");
  const { classify, reserveSaleUsd } = await import("../../src/lib/classify");
  const { buildIndex, checkLookalike } = await import("../../src/lib/lookalike");
  const { LST_MINTS } = await import("../../src/lib/solana/constants");
  const { limiter } = await import("../../src/lib/server/http");
  if (cgMode() !== "pro") console.warn("Warning: no CoinGecko Analyst key; this will be very slow.");

  const outDir = "data/measure/spam";
  mkdirSync(outDir, { recursive: true });

  // 1. Ground truth: Jupiter verified tokens. With --snapshot, reuse the saved list; otherwise fetch and save it.
  const snapshotFile = `${outDir}/jupiter-verified.json`;
  let verified: Array<{ mint: string; name: string; symbol: string; tags: string[] }>;
  if (process.argv.includes("--snapshot") && existsSync(snapshotFile)) {
    verified = (JSON.parse(readFileSync(snapshotFile, "utf8")) as { tokens: typeof verified }).tokens;
  } else {
    const res = await fetch("https://lite-api.jup.ag/tokens/v2/tag?query=verified", { headers: { "user-agent": "heirloom-measure/1.0" } });
    if (!res.ok) throw new Error(`Jupiter HTTP ${res.status}`);
    verified = ((await res.json()) as JupToken[]).map((t) => ({ mint: t.id, name: t.name ?? "", symbol: t.symbol ?? "", tags: t.tags ?? [] }));
    writeFileSync(snapshotFile, JSON.stringify({ fetched_at: new Date().toISOString(), source: "https://lite-api.jup.ag/tokens/v2/tag?query=verified", tokens: verified }, null, 0) + "\n");
  }
  console.log(`Jupiter verified tokens: ${verified.length}`);

  // 2. CoinGecko inputs, exactly as the scan gets them.
  const mints = verified.map((t) => t.mint);
  const market = await onchainTokens(mints);
  const index = buildIndex(await coinsListSolana());
  const infos = new Map<string, Awaited<ReturnType<typeof tokenInfo>>>();
  const lim = limiter(6);
  const unlisted = verified.filter((t) => !market.tokens.get(t.mint)?.coingecko_coin_id && !index.byMint.get(t.mint));
  let done = 0;
  await Promise.all(
    unlisted.map((t) =>
      lim(async () => {
        try {
          infos.set(t.mint, await tokenInfo(t.mint));
        } catch {
          infos.set(t.mint, null);
        }
        if (++done % 250 === 0) console.log(`token info ${done}/${unlisted.length}`);
      }),
    ),
  );

  // 3. Classify.
  const nowUnix = Math.floor(Date.now() / 1000);
  type Out = {
    mint: string;
    symbol: string;
    name: string;
    listed: boolean;
    hasMarket: boolean;
    priceUsd: number | null;
    reserveUsd: number | null;
    gtScore: number | null;
    honeypot: string | null;
    lookupFailed: boolean;
    group: string;
    groupWorstCase: string;
    flags: string;
  };
  const rows: Out[] = [];
  for (const t of verified) {
    const m = market.tokens.get(t.mint);
    const info = infos.get(t.mint) ?? null;
    const listed = Boolean(m?.coingecko_coin_id || index.byMint.get(t.mint));
    const price = m?.price_usd ? Number(m.price_usd) : null;
    const reserve = m?.total_reserve_in_usd ? Number(m.total_reserve_in_usd) : null;
    const face = price !== null && price > 0 ? 100 : null; // a $100 holding
    const base = {
      kind: (LST_MINTS[t.mint] || t.tags.includes("lst") ? "lst" : "token") as "lst" | "token",
      name: t.name,
      symbol: t.symbol,
      mint: t.mint,
      faceValueUsd: face,
      saleUsd: face !== null && reserve !== null ? reserveSaleUsd(face, reserve) : null,
      listedOnCoinGecko: listed,
      hasMarket: price !== null || Boolean(m?.topPool),
      marketUnknown: market.failed.has(t.mint),
      reserveUsd: reserve,
      lastTradeUnix: m?.last_trade_timestamp ? Number(m.last_trade_timestamp) : null,
      frozen: false,
      hasDelegate: false,
      security: { isHoneypot: info?.is_honeypot ?? null, gtScore: info?.gt_score ?? null, gtVerified: info?.gt_verified ?? null, isNsfw: info?.is_nsfw ?? null },
      lookalike: { ...checkLookalike(t.name, t.symbol, t.mint, index), duplicates: 0 },
      nowUnix,
    };
    const held = classify({ ...base, arrivedAfterDate: false });
    const worst = classify({ ...base, arrivedAfterDate: true });
    rows.push({
      mint: t.mint,
      symbol: t.symbol,
      name: t.name,
      listed,
      hasMarket: base.hasMarket,
      priceUsd: price,
      reserveUsd: reserve,
      gtScore: info?.gt_score ?? null,
      honeypot: info?.is_honeypot ?? null,
      lookupFailed: base.marketUnknown,
      group: held.group,
      groupWorstCase: worst.group,
      flags: held.flags.map((f) => `${f.code}:${f.strength}`).join(" "),
    });
  }

  const n = rows.length;
  const fa = rows.filter((r) => r.group === "spam");
  const faWorst = rows.filter((r) => r.groupWorstCase === "spam");
  const cell = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  writeFileSync(
    `${outDir}/results.csv`,
    [
      "mint,symbol,name,listed_on_coingecko,has_market,price_usd,total_reserve_usd,gt_score,is_honeypot,market_lookup_failed,group_held_on_date,group_worst_case,flags",
      ...rows.map((r) => [r.mint, r.symbol, r.name, r.listed, r.hasMarket, r.priceUsd ?? "", r.reserveUsd ?? "", r.gtScore ?? "", r.honeypot ?? "", r.lookupFailed, r.group, r.groupWorstCase, r.flags].map(cell).join(",")),
    ].join("\n") + "\n",
  );
  const summary = {
    generated_at: new Date().toISOString(),
    ground_truth: "Jupiter verified tokens (tag=verified)",
    tokens: n,
    listed_on_coingecko: rows.filter((r) => r.listed).length,
    with_market: rows.filter((r) => r.hasMarket).length,
    false_alarms_held_on_date: { count: fa.length, rate: fa.length / n, ci95: wilson(fa.length, n), tokens: fa.map((r) => `${r.symbol} (${r.mint}): ${r.flags}`) },
    false_alarms_worst_case: { count: faWorst.length, rate: faWorst.length / n, ci95: wilson(faWorst.length, n) },
    groups_held_on_date: { value: rows.filter((r) => r.group === "value").length, hard: rows.filter((r) => r.group === "hard").length, spam: fa.length },
  };
  writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().then(
  () => process.exit(0), // open keep-alive sockets would otherwise keep the process running
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
