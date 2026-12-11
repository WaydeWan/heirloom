// Removing secrets from text before it is logged or shown. Pure (no server-only import) so it can be tested.
import { tidyEnv as clean } from "./rpcEnv";

/** The configured secret values (keys, and the parts of a custom RPC URL), longest first. */
export function secretValues(env: Record<string, string | undefined> = process.env): string[] {
  const out = new Set<string>();
  const add = (v: string | null | undefined) => {
    if (v && v.length >= 8) out.add(v);
  };
  for (const name of ["COINGECKO_API_KEY", "HELIUS_API_KEY", "SOLANA_RPC_URL", "SOLANA_DEVNET_RPC_URL"]) {
    const v = clean(env[name]);
    add(v);
    if (!v || !/^https?:\/\//i.test(v)) continue;
    try {
      const u = new URL(v);
      add(u.username);
      add(u.password);
      for (const seg of u.pathname.split("/")) add(decodeURIComponent(seg));
      for (const [, q] of u.searchParams) add(q);
      if (u.hostname.split(".")[0].length >= 16) add(u.hostname.split(".")[0]); // keys in a subdomain
    } catch {
      /* not a URL */
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** Strip anything that looks like a key, and every configured secret value, from a string before it is logged or shown. */
export function redact(s: string, env: Record<string, string | undefined> = process.env): string {
  let out = s.replace(/api-key=[^&\s"]+/gi, "api-key=***").replace(/x_cg_(pro|demo)_api_key=[^&\s"]+/gi, "x_cg_$1_api_key=***");
  for (const v of secretValues(env)) if (out.includes(v)) out = out.split(v).join("***");
  return out;
}
