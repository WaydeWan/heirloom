// Compares, for a few outlier (token, date) pairs, CoinGecko's aggregated price with GeckoTerminal's on-chain daily close.
import { existsSync, readFileSync } from "node:fs";
for (const line of existsSync(".env") ? readFileSync(".env", "utf8").split(/\r?\n/) : []) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const { tokenOhlcvDay } = await import("../../src/lib/server/coingecko");
const cases: Array<[string, string, string, number]> = [
  ["MSOL", "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", "2026-04-01", 110.34],
  ["JITOSOL", "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "2026-05-01", 107.09],
  ["JITOSOL", "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "2026-01-15", 178.46],
  ["DRIFT", "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7", "2026-03-15", 0.083],
  ["DRIFT", "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7", "2026-05-15", 0.032],
  ["ZEUS", "ZEUS1aR7aX8DFFJf5QjWj2ftDDdNTroMNGo8YoQm3Gq", "2026-02-01", 0.0089],
  ["SOL", "So11111111111111111111111111111111111111112", "2026-04-01", NaN],
];
for (const [sym, mint, date, exch] of cases) {
  const start = Date.parse(date + "T00:00:00Z") / 1000;
  const candles = await tokenOhlcvDay(mint, start + 86400, 3);
  const c = candles.filter((k) => k[0] <= start).sort((a, b) => b[0] - a[0])[0];
  console.log(sym.padEnd(8), date, "onchain close", c ? c[4].toPrecision(6) : "-", " exchange close", exch, c && exch ? `diff ${(Math.abs(c[4] - exch) / exch * 100).toFixed(2)}%` : "");
}
