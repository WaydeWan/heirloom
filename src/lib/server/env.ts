import "server-only";

// Server-side configuration. Keys are read here and nowhere else.
// Never log, print or return any of these values.

export interface ServerConfig {
  coingecko: { key: string | null; tier: "pro" | "demo" };
  rpcUrl: string;
  rpcLabel: "helius" | "custom" | "public";
  heliusKey: string | null;
}

import { PUBLIC_MAINNET, rpcSettings, tidyEnv as clean } from "./rpcEnv";

let cached: ServerConfig | null = null;

export function serverConfig(): ServerConfig {
  if (cached) return cached;
  const cgKey = clean(process.env.COINGECKO_API_KEY);
  const tierRaw = (clean(process.env.COINGECKO_API_TIER) ?? "pro").toLowerCase();
  const rpc = rpcSettings({ HELIUS_API_KEY: process.env.HELIUS_API_KEY, SOLANA_RPC_URL: process.env.SOLANA_RPC_URL });
  if (rpc.warning) console.error(rpc.warning);
  cached = {
    coingecko: { key: cgKey, tier: tierRaw === "demo" ? "demo" : "pro" },
    rpcUrl: rpc.rpcUrl,
    rpcLabel: rpc.rpcLabel,
    heliusKey: rpc.heliusKey,
  };
  return cached;
}

let providerRejected = false;

/**
 * Called when the configured RPC provider rejects the key (HTTP 401/403), or turns out not to serve
 * Solana mainnet. From then on this server instance uses the public mainnet RPC, so a wrong or
 * expired provider setting degrades speed, not service.
 */
export function rejectProviderKey(why: "rejected-key" | "not-mainnet" = "rejected-key") {
  if (providerRejected) return;
  providerRejected = true;
  console.error(
    why === "not-mainnet"
      ? "The configured Solana RPC does not serve mainnet (genesis hash differs); falling back to the public Solana RPC."
      : "RPC provider rejected the configured key; falling back to the public Solana RPC.",
  );
}

export function effectiveRpc(): { url: string; label: ServerConfig["rpcLabel"] } {
  const cfg = serverConfig();
  if (providerRejected && cfg.rpcLabel !== "public") return { url: PUBLIC_MAINNET, label: "public" };
  return { url: cfg.rpcUrl, label: cfg.rpcLabel };
}

export { redact, secretValues } from "./redact";
