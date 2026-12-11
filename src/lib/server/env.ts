import "server-only";

// Server-side configuration. Keys are read here and nowhere else.
// Never log, print or return any of these values.

export interface ServerConfig {
  coingecko: { key: string | null; tier: "pro" | "demo" };
  rpcUrl: string;
  rpcLabel: "helius" | "custom" | "public";
  heliusKey: string | null;
  devnetRpcUrl: string;
}

const PUBLIC_MAINNET = "https://api.mainnet-beta.solana.com";
const PUBLIC_DEVNET = "https://api.devnet.solana.com";

function clean(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  return t.length > 0 ? t : null;
}

let cached: ServerConfig | null = null;

export function serverConfig(): ServerConfig {
  if (cached) return cached;
  const cgKey = clean(process.env.COINGECKO_API_KEY);
  const tierRaw = (clean(process.env.COINGECKO_API_TIER) ?? "pro").toLowerCase();
  const heliusKey = clean(process.env.HELIUS_API_KEY);
  const customRpc = clean(process.env.SOLANA_RPC_URL);
  let rpcUrl = PUBLIC_MAINNET;
  let rpcLabel: ServerConfig["rpcLabel"] = "public";
  if (heliusKey) {
    rpcUrl = `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(heliusKey)}`;
    rpcLabel = "helius";
  } else if (customRpc) {
    rpcUrl = customRpc;
    rpcLabel = "custom";
  }
  cached = {
    coingecko: { key: cgKey, tier: tierRaw === "demo" ? "demo" : "pro" },
    rpcUrl,
    rpcLabel,
    heliusKey,
    devnetRpcUrl: clean(process.env.SOLANA_DEVNET_RPC_URL) ?? PUBLIC_DEVNET,
  };
  return cached;
}

let providerRejected = false;

/**
 * Called when the configured RPC provider rejects the key (HTTP 401/403). From then on this server
 * instance uses the public mainnet RPC, so a wrong or expired provider key degrades speed, not service.
 */
export function rejectProviderKey() {
  if (providerRejected) return;
  providerRejected = true;
  console.error("RPC provider rejected the configured key; falling back to the public Solana RPC.");
}

export function effectiveRpc(): { url: string; label: ServerConfig["rpcLabel"] } {
  const cfg = serverConfig();
  if (providerRejected && cfg.rpcLabel !== "public") return { url: PUBLIC_MAINNET, label: "public" };
  return { url: cfg.rpcUrl, label: cfg.rpcLabel };
}

/** Strip anything that looks like a key from a string before it is logged or shown. */
export function redact(s: string): string {
  return s
    .replace(/api-key=[^&\s"]+/gi, "api-key=***")
    .replace(/x_cg_(pro|demo)_api_key=[^&\s"]+/gi, "x_cg_$1_api_key=***");
}
