// Compares per-mint net token changes after a date: CoinGecko wallet transfers vs the RPC rebuild.
import { existsSync, readFileSync } from "node:fs";
for (const line of existsSync(".env") ? readFileSync(".env", "utf8").split(/\r?\n/) : []) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const { walletTransfers } = await import("../../src/lib/server/coingecko");
const [addr, date, jsonPath] = process.argv.slice(2);
const start = Date.parse(date + "T23:59:59Z");
const now = Date.now();
const net = new Map<string, number>();
let n = 0;
for (let t = start; t < now; t += 30 * 86400_000) {
  const from = new Date(t).toISOString().slice(0, 16);
  const to = new Date(Math.min(now, t + 30 * 86400_000 - 60_000)).toISOString().slice(0, 16);
  const r = await walletTransfers(addr, from, to, 10);
  for (const x of r.items) {
    n++;
    const amt = Number(x.amount ?? Number(x.amount_raw) / 10 ** x.decimals) * (x.direction === "in" ? 1 : -1);
    net.set(x.token_address, (net.get(x.token_address) ?? 0) + amt);
  }
  if (!r.complete) console.log("window incomplete", from);
}
console.log(`CoinGecko transfers after ${date}: ${n}`);
const scan = JSON.parse(readFileSync(jsonPath, "utf8"));
const rpcNet = new Map<string, number>();
for (const h of scan.holdings) if (h.mint && h.quantityAtDate !== null && Math.abs(h.quantity - h.quantityAtDate) > 1e-12) rpcNet.set(h.mint, h.quantity - h.quantityAtDate);
const mints = new Set([...net.keys(), ...rpcNet.keys()]);
for (const m of mints) {
  const a = net.get(m) ?? 0, b = rpcNet.get(m) ?? 0;
  const h = scan.holdings.find((x: { mint: string }) => x.mint === m);
  console.log(`${(h?.symbol ?? "?").padEnd(10)} ${m.slice(0, 8)}  coingecko=${a.toPrecision(6).padStart(12)}  rpc=${b.toPrecision(6).padStart(12)}  ${Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)) ? "same" : "DIFFERENT"}`);
}
