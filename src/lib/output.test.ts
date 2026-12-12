import { describe, expect, it } from "vitest";
import { buildChecklist } from "./checklist";
import { toCsv } from "./csv";
import { looksSecret } from "./secrets";
import type { Holding, ScanResult } from "./types";

function holding(over: Partial<Holding>): Holding {
  return {
    key: "k",
    kind: "token",
    name: "Token",
    symbol: "TKN",
    mint: "Mint111111111111111111111111111111111111111",
    program: "spl-token",
    accounts: [],
    decimals: 6,
    quantity: 1,
    quantityAtDate: 1,
    quantityAtDateMethod: "Unchanged",
    priceNow: { usd: 1, source: "coingecko-simple-price", at: null },
    priceAtDate: { usd: 1, source: "coingecko-coin-chart", at: null },
    valueNow: 1,
    valueAtDate: 1,
    sale: null,
    group: "value",
    reasons: ["Widely traded."],
    flags: [],
    changes: [],
    changesIncomplete: false,
    ...over,
  };
}

function result(holdings: Holding[]): ScanResult {
  return {
    address: "Addr1111111111111111111111111111111111111111",
    dateOfDeath: "2026-06-01",
    timeZone: "UTC",
    dateCutoff: "2026-06-01T23:59:59.000Z",
    generatedAt: "2026-12-11T00:00:00.000Z",
    holdings,
    emptyAccounts: [],
    totals: { valueNow: 0, valueAtDate: 0, byGroup: { value: { now: 0, atDate: 0, count: 0 }, hard: { now: 0, atDate: 0, count: 0 }, spam: { now: 0, atDate: 0, count: 0 } }, reclaimableRentSol: 0, unpricedCount: 0, unpricedAtDateCount: 0 },
    epoch: { current: 500, endsInHours: 20 },
    caveats: [],
    sources: [],
    ownerActivityAfterDate: null,
    programControlled: false,
    pricesIncomplete: false,
    rebuild: { complete: true, method: "rpc", reason: null },
  };
}

describe("CSV export", () => {
  it("never lets a token name start a spreadsheet formula, and carries attribution", () => {
    const csv = toCsv(result([holding({ name: '=HYPERLINK("x")', group: "spam" })]));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("Data provided by CoinGecko");
  });
});

describe("checklist", () => {
  const stake = (state: "active" | "inactive") =>
    holding({
      kind: "stake",
      name: "Staked SOL",
      symbol: "SOL",
      mint: null,
      quantity: 10,
      stake: { voteAccount: null, state, activationEpoch: 1, deactivationEpoch: null, staker: "a", withdrawer: "a", walletCanWithdraw: true, lockedUntil: null, rentExemptLamports: 0 },
    });
  it("asks to unstake only when SOL is still staked", () => {
    expect(buildChecklist(result([stake("active")])).find((i) => i.id === "stake")?.title).toMatch(/Unstake/);
    const inactive = buildChecklist(result([stake("inactive")])).find((i) => i.id === "stake");
    expect(inactive?.title).toMatch(/Withdraw/);
    expect(inactive?.body).toMatch(/withdrawn now/);
  });
  it("gives no selling advice", () => {
    const text = buildChecklist(result([holding({ group: "hard" })])).map((i) => i.body).join(" ");
    expect(text).not.toMatch(/sell slowly/i);
  });
});

describe("pasted secrets", () => {
  it("recognises phrases in any language, keypair arrays and long keys, but not addresses", () => {
    expect(looksSecret("apple river stone candle ocean window maple garden silver rocket planet bridge")).toBe(true);
    expect(looksSecret("的 一 是 在 不 了 有 和 人 这 中 大")).toBe(true);
    // Spanish BIP-39 words pasted in decomposed form (accent as a separate combining mark).
    const nfd = "ábaco abdomen abeja abierto abogado abono aborto abrazo abrir abuelo abuso acabar".normalize("NFD");
    expect(nfd).not.toBe(nfd.normalize("NFC"));
    expect(looksSecret(nfd)).toBe(true);
    expect(looksSecret(`[${Array.from({ length: 64 }, (_, i) => i).join(",")}]`)).toBe(true);
    expect(looksSecret("5".repeat(88))).toBe(true);
    expect(looksSecret("7A6CrNWAFFBpQTBRo5fULibqqB3MouNLgbVBf8D3MJAx")).toBe(false);
  });
});
