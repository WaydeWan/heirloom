// Checks the configured Solana RPC with one cheap call, and the DAS API when the provider is Helius.
// Prints only the provider label, HTTP status and timing; never the URL or the key.
// Usage: node --conditions=react-server --import tsx scripts/check-rpc.ts

import { existsSync, readFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

// Public organisation wallet used as the app's sample (Dean's List Network State DAO treasury).
const SAMPLE = "7A6CrNWAFFBpQTBRo5fULibqqB3MouNLgbVBf8D3MJAx";

async function main() {
  loadEnv();
  const { serverConfig, redact } = await import("../src/lib/server/env");
  const cfg = serverConfig();
  console.log(`provider: ${cfg.rpcLabel}`);

  const call = async (method: string, params: unknown) => {
    const t0 = Date.now();
    try {
      const res = await fetch(cfg.rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { code: number; message: string } } | null;
      const detail = body?.error ? ` error ${body.error.code}: ${redact(String(body.error.message)).slice(0, 100)}` : body === null ? " (answer was not JSON)" : "";
      const ok = res.ok && body !== null && !body.error && body.result !== undefined;
      return { ok, line: `HTTP ${res.status}${detail} (${Date.now() - t0} ms)`, result: body?.result };
    } catch {
      return { ok: false, line: `request failed (${Date.now() - t0} ms)`, result: undefined };
    }
  };

  const slot = await call("getSlot", []);
  console.log(`getSlot: ${slot.line}${slot.ok ? ` slot ${slot.result}` : ""}`);
  const genesis = await call("getGenesisHash", []);
  const mainnet = genesis.ok && genesis.result === "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
  console.log(`network: ${genesis.ok ? (mainnet ? "Solana mainnet" : "NOT Solana mainnet") : `unknown (${genesis.line})`}`);
  let dasOk = true;
  if (cfg.rpcLabel === "helius") {
    const das = await call("getAssetsByOwner", { ownerAddress: SAMPLE, page: 1, limit: 1 });
    dasOk = das.ok;
    console.log(`DAS getAssetsByOwner: ${das.line}${das.ok ? ` total ${(das.result as { total?: number })?.total}` : ""}`);
  }
  process.exit(slot.ok && mainnet && dasOk ? 0 : 1);
}

main();
