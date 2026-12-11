// Lists the compressed collectibles DAS returns for a wallet: name, symbol, collection status and
// the start of the description. Never prints the RPC URL or key.
// Usage: node --conditions=react-server --import tsx scripts/dev/das-sample.mts [address]
import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { getAssetsByOwner } = await import("../../src/lib/server/das");
const r = await getAssetsByOwner(process.argv[2] ?? "7A6CrNWAFFBpQTBRo5fULibqqB3MouNLgbVBf8D3MJAx");
const assets = r.items.filter((a) => !a.burnt && a.compression?.compressed);
console.log(`${assets.length} compressed of ${r.items.length} assets`);
for (const a of assets) {
  const coll = a.grouping?.find((g) => g.group_key === "collection");
  const d = (a.content?.metadata?.description ?? "").replace(/\s+/g, " ").slice(0, 150);
  console.log([a.content?.metadata?.name, a.content?.metadata?.symbol, coll ? (coll.verified ? "verified" : "unverified") : "no-collection", coll?.collection_metadata?.name ?? "-", d].join(" | "));
}
process.exit(0);
