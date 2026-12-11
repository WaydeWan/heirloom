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
const HELIUS_HOST = /(^|\.)helius-rpc\.com$|(^|\.)helius\.xyz$/i;
const TEST_NETWORK = /devnet|testnet/i;

function parsedUrl(v: string): URL | null {
  try {
    return new URL(v);
  } catch {
    return null;
  }
}
const PUBLIC: RpcSettings = { rpcUrl: PUBLIC_MAINNET, rpcLabel: "public", heliusKey: null, warning: null };

export function rpcSettings(env: { HELIUS_API_KEY?: string; SOLANA_RPC_URL?: string }): RpcSettings {
  const heliusRaw = tidyEnv(env.HELIUS_API_KEY);
  let heliusWarning: string | null = null;
  if (heliusRaw) {
    const isUrl = /^https?:\/\//i.test(heliusRaw);
    const u = isUrl ? parsedUrl(heliusRaw) : null;
    // Take a key out of a URL only when the URL is Helius's: never send another provider's credential to Helius.
    const key = !isUrl ? heliusRaw : u && HELIUS_HOST.test(u.hostname) ? keyInUrl(heliusRaw) : null;
    if (key) {
      const notes: string[] = [];
      if (!UUID.test(key)) notes.push("HELIUS_API_KEY does not look like a Helius API key (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx); trying it anyway.");
      if (u && TEST_NETWORK.test(u.hostname)) notes.push("HELIUS_API_KEY was a test-network URL; Heirloom reads mainnet, so its key is used with Helius's mainnet endpoint.");
      return {
        // A key works on every Helius network; Heirloom always reads mainnet.
        rpcUrl: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(key)}`,
        rpcLabel: "helius",
        heliusKey: key,
        warning: notes.length > 0 ? notes.join(" ") : null,
      };
    }
    heliusWarning = isUrl && u && !HELIUS_HOST.test(u.hostname) ? "HELIUS_API_KEY holds a URL that is not a Helius URL; ignored." : "HELIUS_API_KEY holds a URL without an api-key; ignored.";
  }

  const custom = tidyEnv(env.SOLANA_RPC_URL);
  if (custom) {
    const u = parsedUrl(custom);
    const host = u?.hostname ?? "";
    if (!u || !host) return { ...PUBLIC, warning: "SOLANA_RPC_URL is not a valid URL; using the public Solana RPC." };
    // Test networks show in the host ("devnet.example.com") or the path ("/solana/devnet"). The server
    // also checks the network's genesis hash before using a configured endpoint.
    if (TEST_NETWORK.test(host) || TEST_NETWORK.test(u.pathname)) {
      return { ...PUBLIC, warning: "SOLANA_RPC_URL points to a test network, but Heirloom reads mainnet; using the public Solana RPC." };
    }
    const isHelius = HELIUS_HOST.test(host);
    return { rpcUrl: custom, rpcLabel: isHelius ? "helius" : "custom", heliusKey: isHelius ? keyInUrl(custom) : null, warning: heliusWarning };
  }
  return { ...PUBLIC, warning: heliusWarning };
}
