import { describe, expect, it } from "vitest";
import { classify, nameFlags, poolImpactSaleUsd, reserveSaleUsd, type ClassifyInput } from "./classify";

const NOW = 1_797_000_000;
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function base(over: Partial<ClassifyInput> = {}): ClassifyInput {
  return {
    kind: "token",
    name: "Some Token",
    symbol: "SOME",
    mint: "So1idMint111111111111111111111111111111111",
    faceValueUsd: 100,
    saleUsd: 99,
    listedOnCoinGecko: true,
    hasMarket: true,
    reserveUsd: 1_000_000,
    lastTradeUnix: NOW - 60,
    arrivedAfterDate: false,
    frozen: false,
    hasDelegate: false,
    nowUnix: NOW,
    ...over,
  };
}

describe("classify", () => {
  it("puts SOL and stake accounts in 'has real value'", () => {
    expect(classify(base({ kind: "sol", name: "Solana", symbol: "SOL", mint: null })).group).toBe("value");
    expect(classify(base({ kind: "stake", name: "Staked SOL", symbol: "SOL", mint: null })).group).toBe("value");
  });

  it("keeps a liquid listed token in 'has real value'", () => {
    const out = classify(base());
    expect(out.group).toBe("value");
    expect(out.reasons[0]).toMatch(/CoinGecko market price/);
  });

  it("flags a token that copies the USDC symbol", () => {
    const out = classify(base({ name: "USD Coin", symbol: "USDC", mint: "FakeUsdc1111111111111111111111111111111111", listedOnCoinGecko: false }));
    expect(out.group).toBe("spam");
    expect(out.flags.map((f) => f.code)).toContain("impersonates-known-token");
  });

  it("does not flag the real USDC", () => {
    const out = classify(base({ name: "USD Coin", symbol: "USDC", mint: USDC }));
    expect(out.flags.map((f) => f.code)).not.toContain("impersonates-known-token");
    expect(out.group).toBe("value");
  });

  it("flags names with web links as spam when the token is not listed", () => {
    const out = classify(base({ name: "Visit jup-claim.com to claim", symbol: "JUPAIR", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null }));
    expect(out.group).toBe("spam");
    expect(out.reasons[0]).toMatch(/Do not interact/);
  });

  it("does not call a listed project with a domain in its name spam on that alone", () => {
    const out = classify(base({ name: "Fetch.ai", symbol: "FET" }));
    expect(out.group).toBe("value");
  });

  it("keeps a worthless unrequested token without bait out of 'spam' (it may be a dead but real project)", () => {
    const out = classify(base({ listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null, arrivedAfterDate: true }));
    expect(out.group).toBe("hard");
    expect(out.flags.map((f) => f.code)).toContain("arrived-after-date");
  });

  it("does not call a traded token named after a website spam", () => {
    const out = classify(base({ name: "looksmax.org", symbol: "LOOKSMAX", listedOnCoinGecko: false, reserveUsd: 50_000 }));
    expect(out.group).toBe("value");
    expect(out.flags.find((f) => f.code === "name-has-link")?.strength).toBe("weak");
  });

  it("does not treat a tokenized stock's company domain as a link", () => {
    const out = classify(base({ name: "JD.com xStock", symbol: "JDx", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null }));
    expect(out.flags.map((f) => f.code)).not.toContain("name-has-link");
    expect(out.group).toBe("hard");
  });

  it("needs a second signal before a same-name copy is spam", () => {
    const index = { copiesName: { id: "x", name: "Bitget Staked SOL", symbol: "bgsol", mint: "Other111111111111111111111111111111111111111" }, sharesSymbol: null, invisible: false, mixedScript: false, duplicates: 0 };
    const alone = classify(base({ name: "Bitget Staked SOL", symbol: "BGSOL", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null, lookalike: index }));
    expect(alone.group).toBe("hard");
    const unrequested = classify(
      base({ name: "Bitget Staked SOL", symbol: "BGSOL", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null, arrivedAfterDate: true, lookalike: index }),
    );
    expect(unrequested.group).toBe("spam");
  });

  it("treats a token with no market but no spam signs as hard to sell", () => {
    const out = classify(base({ listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null }));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/No market price/);
  });

  it("treats thin liquidity as hard to sell and states the realistic value", () => {
    const out = classify(base({ faceValueUsd: 5000, saleUsd: 1200, reserveUsd: 3000 }));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/\$1,200/);
    expect(out.reasons[0]).toMatch(/\$5,000/);
  });

  it("puts a tiny holding of an unlisted token in 'hard to sell', not 'has real value'", () => {
    const out = classify(base({ listedOnCoinGecko: false, faceValueUsd: 0.3, saleUsd: 0.3 }));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/Too small/);
    expect(classify(base({ faceValueUsd: 0.15, saleUsd: 0.15 })).group).toBe("value"); // listed coins stay
  });

  it("says a failed price lookup is a failed lookup, not 'no market'", () => {
    const out = classify(base({ hasMarket: false, marketUnknown: true, faceValueUsd: null, saleUsd: null, reserveUsd: null }));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/could not be loaded/);
    expect(out.flags.map((f) => f.code)).not.toContain("no-market");
  });

  it("does not call a deposit receipt with no market and a low trust score spam", () => {
    const out = classify(
      base({ name: "Solend SOL", symbol: "cSOL", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, saleUsd: null, reserveUsd: null, security: { gtScore: 17 } }),
    );
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/deposit receipt/);
  });

  it("describes a .sol name held as a token", () => {
    const out = classify(
      base({ kind: "nft", name: "deanslistdao", symbol: ".sns", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, nft: { collectionVerified: false, trackedByCoinGecko: false, compressed: false, floorUsd: null } }),
    );
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/deanslistdao\.sol/);
  });

  it("puts a frozen holding in 'hard to sell', even when the token is liquid", () => {
    const out = classify(base({ name: "USD Coin", symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", frozen: true }));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/frozen/);
  });

  it("marks honeypots as spam", () => {
    expect(classify(base({ listedOnCoinGecko: false, security: { isHoneypot: "yes" } })).group).toBe("spam");
  });

  it("treats tracked collectibles as hard to sell, unverified compressed ones as spam", () => {
    const tracked = classify(
      base({ kind: "nft", name: "Mad Lad #1", symbol: "MAD", nft: { collectionVerified: true, trackedByCoinGecko: true, compressed: false, floorUsd: 900 } }),
    );
    expect(tracked.group).toBe("hard");
    const junk = classify(
      base({ kind: "nft", name: "Gift box", symbol: "NFT", listedOnCoinGecko: false, arrivedAfterDate: true, nft: { collectionVerified: false, trackedByCoinGecko: false, compressed: true, floorUsd: null } }),
    );
    expect(junk.group).toBe("spam");
    const keepsake = classify(
      base({ kind: "nft", name: "Grandma's 80th", symbol: "FAM", listedOnCoinGecko: false, hasMarket: false, faceValueUsd: null, nft: { collectionVerified: false, trackedByCoinGecko: false, compressed: true, floorUsd: null } }),
    );
    expect(keepsake.group).toBe("hard");
  });

  it("keeps liquid staking tokens in 'has real value' with their own explanation", () => {
    const out = classify(base({ kind: "lst", name: "Jito Staked SOL", symbol: "JitoSOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" }));
    expect(out.group).toBe("value");
    expect(out.reasons[0]).toMatch(/liquid staking/i);
  });
});

describe("nameFlags", () => {
  it("catches bait words and emoji", () => {
    expect(nameFlags("Claim your reward", "RWD", "x", false).map((f) => f.code)).toContain("name-has-bait-words");
    expect(nameFlags("✅ Eligible", "OK", "x", false).map((f) => f.code)).toContain("name-has-bait-words");
    expect(nameFlags("Freedom Token", "FRDM", "x", false).map((f) => f.code)).not.toContain("name-has-bait-words");
  });
});

describe("sale estimates", () => {
  it("scales pool price impact to the market price", () => {
    // Selling 100 tokens worth $50 into a pool holding 900 of them loses 10% to price impact.
    expect(poolImpactSaleUsd(50, 100, 900)).toBeCloseTo(45, 6);
    expect(poolImpactSaleUsd(50, 0, 900)).toBeNull();
    // A tiny sale in a deep pool is close to face value.
    expect(poolImpactSaleUsd(36.24, 190, 3_618_260)).toBeCloseTo(36.238, 2);
  });
  it("matches the reserve-only approximation", () => {
    // R counts both sides of the pools; the seller is paid from the other side (about R/2): F*R/(R+2F).
    expect(reserveSaleUsd(1000, 1000)).toBeCloseTo(1000 / 3, 6);
    expect(reserveSaleUsd(3041, 9_400)).toBeCloseTo((3041 * 9400) / (9400 + 6082), 6);
    expect(reserveSaleUsd(10, 1_000_000)).toBeCloseTo(9.9998, 3);
  });
});

// Compressed collectibles as they arrive in real wallets (texts modelled on ones in the sample wallet,
// with the scam domains replaced by example names on the same endings).
describe("compressed collectibles", () => {
  const cnft = (name: string, description: string | null): ClassifyInput =>
    base({
      kind: "nft",
      name,
      symbol: "NFT",
      mint: "Asset11111111111111111111111111111111111111",
      faceValueUsd: null,
      saleUsd: null,
      listedOnCoinGecko: false,
      hasMarket: false,
      reserveUsd: null,
      lastTradeUnix: null,
      description,
      // Bait collections verify their own items, so "verified" proves nothing here.
      nft: { collectionVerified: true, trackedByCoinGecko: false, compressed: true, floorUsd: null },
    });

  it("calls a collectible named after a website spam, even on a cheap ending", () => {
    for (const name of ["EXAMPLE.RED PASS", "SAGA-EXAMPLE.PROMO PASS", "FAKE-TENSOR.MARKETS PASS"]) {
      const out = classify(cnft(name, "This NFT is a pass to access the site."));
      expect(out.group, name).toBe("spam");
      expect(out.flags.some((f) => f.code === "name-has-link")).toBe(true);
    }
  });

  it("sees through invisible characters and look-alike letters in the description", () => {
    const zw = "D​o​n't miss your 1000 JUP v​o​ucher! C‌o​nnect your wallet at e​xample-weekly․com";
    const hidden = classify(cnft("Jupdrop #4", zw));
    expect(hidden.group).toBe("spam");
    expect(hidden.flags.map((f) => f.code)).toEqual(expect.arrayContaining(["description-disguised", "description-has-bait"]));

    const cyrillic = classify(cnft("Clouds #2400", "Yоu'rе еligiblе tо сlаim 500 TOKEN right nоw."));
    expect(cyrillic.group).toBe("spam");
  });

  it("treats giveaway names as bait, but needs more than an emoji in a description", () => {
    expect(classify(cnft("GIVEAWAY #1523", "A collection representing comfort.")).group).toBe("spam");
    expect(classify(cnft("Compressed NFT #2251", "\u{1F680} Exclusive NFT that invites you to try the Solana Volume Bot.")).group).toBe("hard");
    expect(classify(cnft("Lucky Pass", "\u{1F381} Claim your 1000 JUP reward now")).group).toBe("spam");
  });

  it("does not call a hackathon winner's badge spam", () => {
    expect(classify(cnft("Hackathon Winner 2026", "Awarded to the winning team. See the project at https://example.org")).group).toBe("hard");
  });

  it("leaves a plain compressed collectible in 'hard to sell', and says what it likely is", () => {
    const out = classify(cnft("Permit #152", "Permit Collection"));
    expect(out.group).toBe("hard");
    expect(out.reasons[0]).toMatch(/compressed collectible/i);
  });

  it("does not call an artwork spam just because its description links to the artist", () => {
    expect(classify(cnft("Sunset #12", "A 1/1 study of light. More of my work at https://artist.example.com")).group).toBe("hard");
  });

  it("reads bait words as words: 'Reclaimed Wood' is not 'claim', a glued 'JupClaim' is", () => {
    expect(classify(cnft("Reclaimed Wood #1", "Oak, 2026.")).group).toBe("hard");
    expect(classify(cnft("JupClaim #77", null)).group).toBe("spam");
    expect(classify(cnft("JupAirdrop Pass", null)).group).toBe("spam");
  });

  it("does not call a winner's badge that links to its project spam", () => {
    const out = classify(cnft("Builders Cup 2026", "Congratulations, winner! Your project page: https://example.org/cup"));
    expect(out.group).toBe("hard");
  });

  it("checks the symbol too, which wallets show next to the name", () => {
    expect(classify({ ...cnft("Pass #12", "Access pass."), symbol: "example-claim.xyz" }).group).toBe("spam");
    expect(classify({ ...cnft("Pass #12", "Access pass."), symbol: "JupReward" }).group).toBe("spam");
  });

  it("checks a tracked collection's name but not its description (genuine ones describe holder rewards)", () => {
    const tracked = (name: string, description: string): ClassifyInput => ({
      ...cnft(name, description),
      nft: { collectionVerified: true, trackedByCoinGecko: true, compressed: false, floorUsd: 50 },
      faceValueUsd: 50,
      hasMarket: true,
    });
    expect(classify(tracked("Example Lads #12", "Holders earn rewards: https://example.com")).group).not.toBe("spam");
    expect(classify(tracked("Claim Example Lads #12", "Art.")).group).toBe("spam");
  });
});

describe("stake account reasons", () => {
  const stake = (over: Partial<ClassifyInput>): ClassifyInput =>
    base({ kind: "stake", name: "Staked SOL", symbol: "SOL", mint: null, listedOnCoinGecko: true, hasMarket: true, faceValueUsd: 100, ...over });

  it("says an inactive account can be withdrawn without waiting only when nothing stops it", () => {
    expect(classify(stake({ stakeState: "inactive" })).reasons[0]).toMatch(/without waiting/);
    const locked = classify(stake({ stakeState: "inactive", stakeLockedUntil: "1 March 2030" })).reasons[0];
    expect(locked).not.toMatch(/without waiting/);
    expect(locked).toMatch(/1 March 2030/);
    const other = classify(stake({ stakeState: "inactive", stakeWalletCanWithdraw: false })).reasons[0];
    expect(other).not.toMatch(/without waiting/);
    expect(other).toMatch(/withdraw authority/);
  });
});
