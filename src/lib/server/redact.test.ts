import { describe, expect, it } from "vitest";
import { redact, secretValues } from "./redact";

// Made-up values in the shapes the app accepts.
const HELIUS = "12345678-abcd-4ef0-9876-0123456789ab";
const CG = "CG-madeUpKeyForTests12345";

describe("redact", () => {
  it("removes a configured key wherever it appears, even when a provider echoes it", () => {
    const env = { HELIUS_API_KEY: HELIUS, COINGECKO_API_KEY: CG };
    const out = redact(`Invalid credential ${HELIUS}; also ${CG} and api-key=abc`, env);
    expect(out).not.toContain(HELIUS);
    expect(out).not.toContain(CG);
    expect(out).not.toContain("api-key=abc");
  });

  it("removes a credential kept in a custom RPC URL's path", () => {
    const env = { SOLANA_RPC_URL: "https://rpc.example.com/v2/abcdef0123456789abcdef" };
    expect(secretValues(env)).toContain("abcdef0123456789abcdef");
    expect(redact("POST https://rpc.example.com/v2/abcdef0123456789abcdef failed", env)).not.toContain("abcdef0123456789abcdef");
  });

  it("leaves ordinary text alone", () => {
    expect(redact("getSlot: HTTP 429", {})).toBe("getSlot: HTTP 429");
  });
});
