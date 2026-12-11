import { existsSync, readFileSync } from "node:fs";
for (const line of existsSync(".env") ? readFileSync(".env", "utf8").split(/\r?\n/) : []) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const { tokenInfo } = await import("../../src/lib/server/coingecko");
for (const mint of process.argv.slice(2)) { const i = await tokenInfo(mint); console.log(mint.slice(0, 8), i ? `gt_verified=${i.gt_verified} gt_score=${i.gt_score?.toFixed(1)} cg_id=${i.coingecko_coin_id}` : "no info"); }
