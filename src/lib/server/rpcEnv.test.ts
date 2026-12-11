import { describe, expect, it } from "vitest";
import { PUBLIC_MAINNET, rpcSettings } from "./rpcEnv";

// A made-up key in the Helius format.
const K = "12345678-abcd-4ef0-9876-0123456789ab";

describe("RPC settings", () => {
  it("uses a bare Helius key on mainnet", () => {
    const s = rpcSettings({ HELIUS_API_KEY: K });
    expect(s.rpcLabel).toBe("helius");
    expect(s.rpcUrl).toBe(`https://mainnet.helius-rpc.com/?api-key=${K}`);
    expect(s.warning).toBeNull();
  });

  it("takes the key out of a whole Helius URL, even a devnet one or one in quotes", () => {
    for (const v of [`https://mainnet.helius-rpc.com/?api-key=${K}`, `https://devnet.helius-rpc.com/?api-key=${K}`, `"https://mainnet.helius-rpc.com/v1/spr/x?api-key=${K}"`]) {
      const s = rpcSettings({ HELIUS_API_KEY: v });
      expect(s.rpcUrl).toBe(`https://mainnet.helius-rpc.com/?api-key=${K}`);
      expect(s.heliusKey).toBe(K);
    }
  });

  it("treats a Helius URL in SOLANA_RPC_URL as Helius", () => {
    const s = rpcSettings({ SOLANA_RPC_URL: `https://mainnet.helius-rpc.com/?api-key=${K}` });
    expect(s.rpcLabel).toBe("helius");
    expect(s.heliusKey).toBe(K);
  });

  it("never reads a test network, and says why without echoing the value", () => {
    const s = rpcSettings({ SOLANA_RPC_URL: "https://api.devnet.solana.com" });
    expect(s.rpcUrl).toBe(PUBLIC_MAINNET);
    expect(s.warning).toMatch(/test network/);
    expect(s.warning).not.toMatch(/devnet\.solana/);
  });

  it("warns about a value that is not shaped like a Helius key, without echoing it", () => {
    const s = rpcSettings({ HELIUS_API_KEY: "7A6CrNWAFFBpQTBRo5fULibqqB3MouNLgbVBf8D3MJAx" });
    expect(s.warning).toMatch(/does not look like/);
    expect(s.warning).not.toMatch(/7A6Cr/);
  });

  it("falls back to the public RPC when nothing is set", () => {
    expect(rpcSettings({}).rpcLabel).toBe("public");
  });
});

describe("RPC settings: other providers and networks", () => {
  it("never takes a key out of another provider's URL to send it to Helius", () => {
    const s = rpcSettings({ HELIUS_API_KEY: `https://rpc.example.com/?api-key=${K}` });
    expect(s.rpcLabel).toBe("public");
    expect(s.heliusKey).toBeNull();
    expect(s.warning).toMatch(/not a Helius URL/);
    expect(s.warning).not.toContain(K);
  });

  it("refuses a test network named in the URL's path", () => {
    const s = rpcSettings({ SOLANA_RPC_URL: "https://rpc.example.com/solana/devnet/abc123" });
    expect(s.rpcUrl).toBe(PUBLIC_MAINNET);
    expect(s.warning).toMatch(/test network/);
  });

  it("uses a devnet Helius URL's key on mainnet, and says so", () => {
    const s = rpcSettings({ HELIUS_API_KEY: `https://devnet.helius-rpc.com/?api-key=${K}` });
    expect(s.rpcUrl).toBe(`https://mainnet.helius-rpc.com/?api-key=${K}`);
    expect(s.warning).toMatch(/test-network URL/);
  });
});
