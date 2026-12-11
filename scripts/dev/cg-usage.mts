// Prints the CoinGecko plan's rate limit and usage (never the key).
import { existsSync, readFileSync } from "node:fs";
for (const line of existsSync(".env") ? readFileSync(".env", "utf8").split(/\r?\n/) : []) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const key = process.env.COINGECKO_API_KEY ?? "";
const t0 = Date.now();
const r = await fetch("https://pro-api.coingecko.com/api/v3/key", { headers: { "x-cg-pro-api-key": key, accept: "application/json" } });
const j = await r.json();
console.log("HTTP", r.status, `${Date.now() - t0} ms`, JSON.stringify(j));
