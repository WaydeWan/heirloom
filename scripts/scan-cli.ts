// Run a scan from the command line (development aid).
// Usage: node --conditions=react-server --import tsx scripts/scan-cli.ts <address> <YYYY-MM-DD> [--json out.json]
// Reads keys from .env if present (never prints them).

import { readFileSync, writeFileSync, existsSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  loadEnv();
  const [address, date] = process.argv.slice(2);
  const jsonIdx = process.argv.indexOf("--json");
  const jsonOut = jsonIdx > 0 ? process.argv[jsonIdx + 1] : null;
  if (!address || !date) {
    console.error("usage: scan-cli <address> <YYYY-MM-DD> [--json out.json]");
    process.exit(2);
  }
  const { scanWallet } = await import("../src/lib/server/scan");
  const { cgMode } = await import("../src/lib/server/coingecko");
  console.log(`CoinGecko mode: ${cgMode()}`);
  const t0 = Date.now();
  for await (const ev of scanWallet({ address, dateOfDeath: date })) {
    if (ev.type === "progress") console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${ev.step}${ev.detail ? ` (${ev.detail})` : ""}`);
    if (ev.type === "error") console.error("ERROR", ev.message);
    if (ev.type === "result") {
      const r = ev.result;
      if (jsonOut) writeFileSync(jsonOut, JSON.stringify(r, null, 2));
      console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(1)}s. ${r.holdings.length} holdings, ${r.emptyAccounts.length} empty accounts.`);
      for (const h of r.holdings) {
        const f = (n: number | null) => (n === null ? "-" : n.toFixed(2));
        console.log(
          `${h.group.padEnd(5)} ${h.kind.padEnd(5)} ${h.symbol.slice(0, 10).padEnd(10)} ${h.name.slice(0, 28).padEnd(28)} qty ${String(+h.quantity.toPrecision(6)).padEnd(12)} @date ${String(h.quantityAtDate === null ? "-" : +h.quantityAtDate.toPrecision(6)).padEnd(10)} now $${f(h.valueNow).padEnd(10)} date $${f(h.valueAtDate).padEnd(10)} sale ${h.sale?.usd === null || h.sale === null ? "-" : "$" + h.sale.usd.toFixed(2)} | ${h.reasons[0]?.slice(0, 60)}`,
        );
      }
      console.log("\nTotals:", JSON.stringify(r.totals));
      console.log("Owner activity after date:", JSON.stringify(r.ownerActivityAfterDate));
      console.log("Epoch:", JSON.stringify(r.epoch));
      console.log("Caveats:\n - " + r.caveats.join("\n - "));
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
