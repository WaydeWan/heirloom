import { describe, expect, it } from "vitest";
import { base58, parseMetadata } from "./metaplex";
import { lockedUntil, stakeState, type RawStake } from "./stake";
import { U64_MAX } from "./constants";

function raw(over: Partial<RawStake>): RawStake {
  return {
    type: "delegated",
    staker: "S",
    withdrawer: "W",
    voter: "V",
    activationEpoch: "100",
    deactivationEpoch: U64_MAX,
    lockupUnix: 0,
    lockupEpoch: 0,
    rentExemptReserve: "2282880",
    ...over,
  };
}

describe("stakeState", () => {
  it("handles the four delegated states", () => {
    expect(stakeState(raw({}), 500)).toBe("active");
    expect(stakeState(raw({ activationEpoch: "500" }), 500)).toBe("activating");
    expect(stakeState(raw({ deactivationEpoch: "500" }), 500)).toBe("deactivating");
    expect(stakeState(raw({ deactivationEpoch: "499" }), 500)).toBe("inactive");
    expect(stakeState(raw({ activationEpoch: "480", deactivationEpoch: "480" }), 500)).toBe("inactive");
  });
  it("treats an initialized (never delegated) account as not delegated", () => {
    expect(stakeState(raw({ type: "initialized", activationEpoch: null, deactivationEpoch: null }), 500)).toBe("not-delegated");
  });
  it("reports lockups that are still in force", () => {
    expect(lockedUntil(raw({ lockupUnix: 2_000_000_000 }), 500, 1_800_000_000)).toBe("2033-05-18");
    expect(lockedUntil(raw({ lockupUnix: 1_000 }), 500, 1_800_000_000)).toBeNull();
    expect(lockedUntil(raw({ lockupEpoch: 900 }), 500, 1_800_000_000)).toBe("epoch 900");
  });
});

describe("base58", () => {
  it("encodes 32 zero bytes as the system program id", () => {
    expect(base58(new Uint8Array(32))).toBe("11111111111111111111111111111111");
  });
});

function borshString(s: string): number[] {
  const b = [...new TextEncoder().encode(s)];
  return [b.length & 0xff, (b.length >> 8) & 0xff, 0, 0, ...b];
}

describe("parseMetadata", () => {
  it("reads name, symbol, uri and a verified collection", () => {
    const key = new Array(32).fill(0);
    const coll = new Array(32).fill(1);
    const bytes = [
      4, // MetadataV1
      ...key, // update authority
      ...key, // mint
      ...borshString("Mad Lad #1\0\0\0"),
      ...borshString("MAD"),
      ...borshString("https://example.org/1.json"),
      0xf4, 0x01, // seller fee 500
      0, // no creators
      1, // primary sale happened
      1, // mutable
      1, 255, // edition nonce
      1, 4, // token standard: programmable NFT
      1, 1, ...coll, // collection: verified
    ];
    const m = parseMetadata(new Uint8Array(bytes))!;
    expect(m.name).toBe("Mad Lad #1");
    expect(m.symbol).toBe("MAD");
    expect(m.uri).toBe("https://example.org/1.json");
    expect(m.tokenStandard).toBe(4);
    expect(m.collection?.verified).toBe(true);
    expect(m.collection?.key).toBe(base58(new Uint8Array(coll)));
  });
  it("returns null for other account types", () => {
    expect(parseMetadata(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
