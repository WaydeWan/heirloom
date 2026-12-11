// Turns the RPC settings in the environment into one Solana mainnet endpoint.
// Accepts what people tend to paste: the bare Helius key, a whole Helius URL from the dashboard
// ("...?api-key=KEY", mainnet or devnet), or values wrapped in quotes. Never logs or returns values in messages.

export const PUBLIC_MAINNET = "https://api.mainnet-beta.solana.com";

export interface RpcSettings {
  rpcUrl: string;
  rpcLabel: "helius" | "custom" | "public";
  heliusKey: string | null;
  /** A configuration problem worth logging. Never contains the configured values. */
  warning: string | null;
}

export function tidyEnv(v: string | undefined): string | null {
  const t = (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  return t.length > 0 ? t : null;
}

function keyInUrl(v: string): string | null {
  const m = /[?&]api-key=([^&\s#]+)/i.exec(v);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC: RpcSettings = { rpcUrl: PUBLIC_MAINNET, rpcLabel: "public", heliusKey: null, warning: null };

export function rpcSettings(env: { HELIUS_API_KEY?: string; SOLANA_RPC_URL?: string }): RpcSettings {
  const heliusRaw = tidyEnv(env.HELIUS_API_KEY);
  let heliusWarning: string | null = null;
  if (heliusRaw) {
    const key = /^https?:\/\//i.test(heliusRaw) ? keyInUrl(heliusRaw) : heliusRaw;
    if (key) {
      return {
        // A key works on every Helius network; Heirloom always reads mainnet.
        rpcUrl: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(key)}`,
        rpcLabel: "helius",
        heliusKey: key,
        warning: UUID.test(key) ? null : "HELIUS_API_KEY does not look like a Helius API key (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx); trying it anyway.",
      };
    }
    heliusWarning = "HELIUS_API_KEY holds a URL without an api-key; ignored.";
  }

  const custom = tidyEnv(env.SOLANA_RPC_URL);
  if (custom) {
    let host = "";
    try {
      host = new URL(custom).hostname;
    } catch {
      host = "";
    }
    if (!host) return { ...PUBLIC, warning: "SOLANA_RPC_URL is not a valid URL; using the public Solana RPC." };
    if (/devnet|testnet/i.test(host)) {
      return { ...PUBLIC, warning: "SOLANA_RPC_URL points to a test network, but Heirloom reads mainnet; using the public Solana RPC." };
    }
    const isHelius = /(^|\.)helius-rpc\.com$/i.test(host);
    return { rpcUrl: custom, rpcLabel: isHelius ? "helius" : "custom", heliusKey: isHelius ? keyInUrl(custom) : null, warning: heliusWarning };
  }
  return { ...PUBLIC, warning: heliusWarning };
}
