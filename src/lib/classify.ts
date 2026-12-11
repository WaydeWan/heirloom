// Sorting holdings into three plain-language groups, with the reasons shown to the heir.
// Pure functions: no network, so they are unit-tested and reused by the measurement script.

import { foldName, hasInvisibleChars, hasMixedScript, type LookalikeResult } from "./lookalike";
import { CANONICAL_BY_SYMBOL } from "./solana/constants";
import type { Group, RiskFlag } from "./types";

export interface ClassifyInput {
  kind: "sol" | "stake" | "lst" | "token" | "nft";
  /** For stake accounts: whether the SOL is still staked. */
  stakeState?: "activating" | "active" | "deactivating" | "inactive" | "not-delegated";
  /** For stake accounts: the date a lockup ends, when one is still in force. */
  stakeLockedUntil?: string | null;
  /** For stake accounts: whether this wallet is the withdraw authority (default true). */
  stakeWalletCanWithdraw?: boolean;
  name: string;
  symbol: string;
  mint: string | null;
  /** Face value today in USD (quantity x price), or null when there is no price. */
  faceValueUsd: number | null;
  /** Estimated USD from actually selling the whole holding, or null. */
  saleUsd: number | null;
  /** CoinGecko lists this as a coin (has a coin id). */
  listedOnCoinGecko: boolean;
  /** GeckoTerminal/CoinGecko found any market for it (price or pool). */
  hasMarket: boolean;
  /** The price lookup itself failed (network or rate limit), so "no market" is not known. */
  marketUnknown?: boolean;
  /** Total USD liquidity of the token across its pools. */
  reserveUsd: number | null;
  /** Unix seconds of the last trade CoinGecko saw, if known. */
  lastTradeUnix: number | null;
  /** The token account (or NFT) first appeared after the date of death. */
  arrivedAfterDate: boolean;
  frozen: boolean;
  hasDelegate: boolean;
  security?: {
    isHoneypot?: string | null;
    gtScore?: number | null;
    gtVerified?: boolean | null;
    isNsfw?: boolean | null;
    mintAuthority?: string | null;
    freezeAuthority?: string | null;
  };
  token2022Extensions?: string[];
  nft?: { collectionVerified: boolean; trackedByCoinGecko: boolean; compressed: boolean; floorUsd: number | null };
  /** A collectible's description, when the data provider returns it (compressed collectibles via DAS). */
  description?: string | null;
  /** Name-imitation signals (see lookalike.ts). */
  lookalike?: LookalikeResult & { duplicates: number };
  nowUnix: number;
}

export interface ClassifyOutput {
  group: Group;
  reasons: string[];
  flags: RiskFlag[];
}

const LINK_RE = /(https?:\/\/|www\.|\.(com|io|xyz|net|org|app|fi|gg|me|co|site|online|live|club|pro|top|vip|link|claims?|finance|exchange|cash|ltd|fun|world|ai|info|biz|cc|tk|ml|sbs|lol)\b|t\.me\/|\[.*\]\(.*\))/i;
const BAIT_RE = /\b(claim|claimable|airdrop|reward|rewards|voucher|visit|free|gift|bonus|redeem|eligible|allocation|whitelist|winner|congrat|unclaimed|access pass|mint now|notice)\b/i;
const BAIT_EMOJI_RE = /[✅✔🎁🎉💰💎🚀🔥⚡]/u;

// Collectibles sent as bait carry the lure in their name or description, and their creators control
// the "verified collection" flag themselves, so for collectibles the text is the evidence.
// Web addresses: a broader list of endings than for tokens, because bait collectibles use cheap ones
// ("saga.promo", "jup.red", "tensor.markets").
const NFT_TLDS =
  "com|net|org|io|xyz|app|fi|gg|me|co|site|online|live|club|pro|top|vip|link|claims?|finance|exchange|cash|ltd|fun|world|ai|info|biz|cc|tk|ml|sbs|lol|" +
  "promo|expert|red|markets?|run|news|credit|network|space|store|shop|website|tech|digital|events?|gifts?|bonus|rewards?|drops?|money|trade|today|center|" +
  "zone|land|life|plus|to|ly|so|sh|ws|us|tv|win|bid|guru|cloud|host|page|dev|tools|social|services|fund|swap|bet|casino|games?|wtf|ink|pw|su|cx|bz|" +
  "click|work|best|buzz|icu|cyou|monster|rest|bar|sale|deals|team|vote|army|wallet|tokens?|crypto|nft|dao|community|foundation|global|group|media|one";
const NFT_LINK_RE = new RegExp(String.raw`(https?:\/\/|www\.|t\.me\/|\b[a-z0-9][a-z0-9-]*\.(?:${NFT_TLDS})\b)`, "i");
// In a name, bait words alone are enough. In a description they must come with a web address,
// hidden text or a gift/money emoji, because genuine collections also talk about rewards and events.
// Distinctive bait words count anywhere ("JupAirdrop"); short common ones only at the start of a word,
// so "Reclaimed Wood" is not "claim". Glued capitalised words are split first ("JupClaim" -> "Jup Claim").
const NFT_GLUED_BAIT = "airdrop|giveaway|voucher|jackpot|whitelist|unbox|lucky ?box|drop ?box|mystery ?box|gift ?box|free ?mint|mint ?now";
const NFT_WORD_BAIT = "claim|reward|redeem|eligible";
const NFT_NAME_BAIT_RE = new RegExp(String.raw`(?:${NFT_GLUED_BAIT})|\$gift|\b(?:${NFT_WORD_BAIT})`, "i");
// In a description, a winner's badge or a congratulation that links to its project is not bait.
const NFT_DESC_BAIT_RE = new RegExp(String.raw`(?:${NFT_GLUED_BAIT})|\b(?:${NFT_WORD_BAIT})|\bconnect (?:your )?wallet`, "i");
const NFT_BAIT_EMOJI_RE = /[✅✔🎁💰]/u;

/** Split glued capitalised words ("JupClaim" -> "Jup Claim") so word checks see them. */
function splitGlued(s: string): string {
  return s.normalize("NFKC").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
}

/** Make hidden or look-alike text readable for the checks: drop invisible characters, map look-alike letters and dots. */
function readable(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFKC")) {
    if (hasInvisibleChars(ch) || ch === "\u200c" || ch === "\u200d") continue;
    out += ch === "\u2024" || ch === "\uFE52" || ch === "\u3002" ? "." : (foldName(ch) || ch);
  }
  return out;
}

/**
 * Flags from a collectible's name, symbol and description (pass null as the description to check the
 * name and symbol only). Exported for tests.
 */
export function collectibleTextFlags(name: string, description: string | null | undefined, existing: RiskFlag[], symbol = ""): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const has = (c: RiskFlag["code"]) => existing.some((f) => f.code === c);
  const n = readable(splitGlued(`${name} ${symbol}`.trim()));
  if (!has("name-has-link") && NFT_LINK_RE.test(n)) {
    flags.push({
      code: "name-has-link",
      text: "Its name contains a web address. Collectibles named after a website are a common trick to lure people to a fake site that empties their wallet.",
      strength: "strong",
    });
  }
  if (!has("name-has-bait-words") && (NFT_NAME_BAIT_RE.test(n) || NFT_BAIT_EMOJI_RE.test(`${name}${symbol}`))) {
    flags.push({
      code: "name-has-bait-words",
      text: "Its name uses bait such as \"reward\", \"giveaway\" or \"airdrop\". Collectibles like this are sent unasked to make people visit a site and approve a transaction.",
      strength: "strong",
    });
  }
  const raw = (description ?? "").trim();
  if (!raw) return flags;
  const d = readable(splitGlued(raw));
  const disguised = hasInvisibleChars(raw) || hasMixedScript(raw);
  if (disguised) {
    flags.push({
      code: "description-disguised",
      text: "Its description hides invisible characters or look-alike letters from other alphabets inside the words, a trick to slip past scam filters.",
      strength: "strong",
    });
  }
  if (NFT_DESC_BAIT_RE.test(d) && (NFT_LINK_RE.test(d) || disguised || NFT_BAIT_EMOJI_RE.test(raw))) {
    flags.push({
      code: "description-has-bait",
      text: "Its description offers something for free or invites you to connect your wallet somewhere. That is how wallet-draining scams start.",
      strength: "strong",
    });
  }
  return flags;
}

/** Flags that come from the name and symbol alone. Exported for tests. */
/**
 * Flags that come from the name and symbol alone. `traded` means the token has a real market
 * (at least $1,000 of liquidity): some genuine tokens are named after a website ("looksmax.org",
 * "JD.com xStock") or use words like "free", while airdropped bait has no market at all.
 */
export function nameFlags(name: string, symbol: string, mint: string | null, listed: boolean, traded = false): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const text = `${name} ${symbol}`;
  const tokenizedStock = /\bxStock\b/i.test(name);
  if (LINK_RE.test(text) && !tokenizedStock) {
    flags.push({
      code: "name-has-link",
      text: traded || listed
        ? "Its name contains a web address. That is unusual, but this token is traded, so it may simply be the project's name."
        : "Its name contains a web address. Real tokens almost never do this; it is a common trick to lure people to a fake website that empties their wallet.",
      strength: listed || traded ? "weak" : "strong",
    });
  }
  if (BAIT_RE.test(text) || BAIT_EMOJI_RE.test(text)) {
    flags.push({
      code: "name-has-bait-words",
      text: "Its name uses bait words such as \"claim\", \"reward\" or \"airdrop\". Scam tokens use these to make people visit a site and approve a transaction.",
      strength: listed || traded ? "weak" : "strong",
    });
  }
  const sym = symbol.trim().toUpperCase();
  const canonical = CANONICAL_BY_SYMBOL[sym];
  if (canonical && mint && mint !== canonical) {
    flags.push({
      code: "impersonates-known-token",
      text: `It calls itself ${sym}, but it is not the real ${sym} token: its token address is different. Copies like this are worth nothing.`,
      strength: "strong",
    });
  }
  return flags;
}

function usd(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(2)}`;
  return "less than $0.01";
}

export function classify(input: ClassifyInput): ClassifyOutput {
  const flags: RiskFlag[] = [];

  // Native SOL and native stake accounts are never spam.
  if (input.kind === "sol") {
    return { group: "value", reasons: ["SOL, the main currency of the Solana network. Valued at the CoinGecko market price."], flags };
  }
  if (input.kind === "stake") {
    const st = input.stakeState;
    const locked = input.stakeLockedUntil ? ` A lockup prevents withdrawing it before ${input.stakeLockedUntil}.` : "";
    const who = input.stakeWalletCanWithdraw === false ? " A different address is the withdraw authority, so this wallet cannot take it out on its own." : "";
    const free = !locked && !who;
    const reason =
      st === "inactive" || st === "not-delegated"
        ? `SOL in a stake account that is no longer staked${free ? ", so it can be withdrawn without waiting" : ""}. Valued at the SOL market price.${locked}${who}`
        : st === "deactivating"
          ? `SOL in a stake account that is being unstaked; ${free ? "it can usually be withdrawn after the current epoch ends" : "unstaking usually completes when the current epoch ends"}. Valued at the SOL market price.${locked}${who}`
          : `Staked SOL: SOL lent to a validator to earn rewards. Valued at the SOL market price. It has to be unstaked before it can be moved.${locked}${who}`;
    return { group: "value", reasons: [reason], flags };
  }

  const traded = input.hasMarket && input.reserveUsd !== null && input.reserveUsd >= 1000;
  // Collectibles get their own name and description checks below (collectibleTextFlags), with word lists
  // suited to them: a "Hackathon Winner" badge is not bait, a "$GIFT" pass with a web address is.
  const fromName = nameFlags(input.name, input.symbol, input.mint, input.listedOnCoinGecko, traded);
  flags.push(...(input.kind === "nft" ? fromName.filter((f) => f.code !== "name-has-link" && f.code !== "name-has-bait-words") : fromName));

  const la = input.lookalike;
  if (la && !input.listedOnCoinGecko) {
    const already = flags.some((f) => f.code === "impersonates-known-token");
    if (la.invisible) {
      flags.push({
        code: "invisible-characters",
        text: "Its name contains hidden, invisible characters. Scammers use them to make a fake token's name look exactly like a real one.",
        strength: "strong",
      });
    }
    if (la.mixedScript) {
      flags.push({
        code: "lookalike-letters",
        text: "Its name mixes in look-alike letters from other alphabets (for example a Cyrillic \"а\" instead of a Latin \"a\") so that it looks like a well-known name.",
        strength: "strong",
      });
    }
    const thinOrNone = !traded;
    // Sharing a name is not enough on its own: genuine projects sometimes share names (e.g. a
    // staked-SOL token from an exchange). A copy is spam when it also arrived unrequested or uses bait.
    const baited = flags.some((f) => f.code === "name-has-link" || f.code === "name-has-bait-words");
    const byName = la.copiesName ? foldName(input.name) === foldName(la.copiesName.name) : false;
    if (la.copiesName && !already && (byName || input.kind !== "nft")) {
      const strong = thinOrNone && (input.arrivedAfterDate || baited);
      flags.push({
        code: "copies-listed-name",
        text: `${byName ? "It uses the name of" : "Its symbol is the name of"} ${la.copiesName.name}, a token listed on CoinGecko, but it is a different token with a different address.${strong ? " Copies like this are worth nothing." : ""}`,
        strength: strong ? "strong" : "weak",
      });
    } else if (la.sharesSymbol && !already && !la.copiesName && input.kind !== "nft") {
      flags.push({
        code: "shares-listed-symbol",
        text: `It shares the symbol ${la.sharesSymbol.symbol.toUpperCase()} with ${la.sharesSymbol.name}, a different token listed on CoinGecko.`,
        strength: "weak",
      });
    }
    if (la.duplicates >= 3) {
      flags.push({
        code: "duplicate-names",
        text: `This wallet holds ${la.duplicates} different tokens with this same name. At most one of them can be genuine; batches of copies are a common scam.`,
        strength: "strong",
      });
    }
  }

  const sec = input.security ?? {};
  if (sec.isHoneypot === "yes") {
    flags.push({
      code: "honeypot",
      text: "CoinGecko's security check marks it as a honeypot: it can be bought but not sold.",
      strength: "strong",
    });
  }
  if (sec.isNsfw) {
    flags.push({ code: "nsfw", text: "CoinGecko marks its name as offensive or adult content.", strength: "weak" });
  }
  if (typeof sec.gtScore === "number" && sec.gtScore < 20 && !input.listedOnCoinGecko) {
    flags.push({
      code: "low-gt-score",
      text: `GeckoTerminal gives it a very low trust score (${Math.round(sec.gtScore)} out of 100), based on its liquidity, trading, holders and token setup.`,
      strength: "weak",
    });
  }
  if (!input.hasMarket && !input.marketUnknown) {
    flags.push({
      code: "no-market",
      text: "No one is trading it: CoinGecko and GeckoTerminal show no market or price for it.",
      strength: "weak",
    });
  }
  if (input.arrivedAfterDate) {
    flags.push({
      code: "arrived-after-date",
      text: "It arrived in the wallet after the date of death, so the owner did not ask for it. Unrequested tokens are usually advertising or bait.",
      strength: "weak",
    });
  }
  if (input.frozen) {
    flags.push({
      code: "frozen-account",
      text: "The token's issuer has frozen this holding, so it cannot be moved or sold until they unfreeze it.",
      strength: "weak",
    });
  }
  if (input.hasDelegate) {
    flags.push({
      code: "has-delegate",
      text: "Another address has been given permission to move these tokens. If the family did not set this up, it may be a scam approval.",
      strength: "weak",
    });
  }
  const ext = input.token2022Extensions ?? [];
  if (ext.includes("permanentDelegate")) {
    flags.push({
      code: "permanent-delegate",
      text: "The token's creator kept the power to move or destroy anyone's tokens at any time.",
      strength: "weak",
    });
  }
  if (ext.includes("transferHook")) {
    flags.push({
      code: "transfer-hook",
      text: "Every transfer of this token runs extra code chosen by its creator, which can block or charge for transfers.",
      strength: "weak",
    });
  }
  if (input.kind === "nft") flags.push(...collectibleTextFlags(input.name, input.nft?.trackedByCoinGecko ? null : input.description, flags, input.symbol));
  if (input.nft && !input.nft.collectionVerified && !input.nft.trackedByCoinGecko) {
    flags.push({
      code: "unverified-nft-collection",
      text: "This collectible does not belong to a verified collection, and CoinGecko does not track it.",
      strength: "weak",
    });
  }

  const strong = flags.filter((f) => f.strength === "strong");
  const has = (c: RiskFlag["code"]) => flags.some((f) => f.code === c);

  // 1. Spam or scam.
  // "Spam or scam" needs a sign of bait or deception (a strong flag). A token that is merely
  // worthless and unrequested, with no bait, goes to "hard to sell" instead: deposit receipts,
  // locked tokens and dead projects look like that too, and calling them scams would mislead.
  // An unverified, untracked collectible that arrived unrequested is junk. Being compressed alone is
  // not enough: families also mint compressed keepsakes.
  const junkCollectible = input.kind === "nft" && has("unverified-nft-collection") && has("arrived-after-date");
  if (strong.length > 0 || junkCollectible) {
    const lead = strong[0] ?? flags.find((f) => f.code === "arrived-after-date") ?? flags[0];
    const reasons = [
      "Likely spam or a scam. Do not interact with it, and do not visit any website it mentions.",
      ...[lead, ...flags.filter((f) => f !== lead)].filter(Boolean).map((f) => f!.text),
    ];
    return { group: "spam", reasons, flags };
  }

  // 2a. A .sol name (Solana Name Service domain) held as a token.
  if (input.kind === "nft" && input.symbol.trim().toLowerCase() === ".sns") {
    return {
      group: "hard",
      reasons: [
        `A Solana name: ${input.name.trim()}.sol, held as a collectible. Names like this can be transferred or sold on name marketplaces; there is no market price for a single name.`,
        ...flags.filter((f) => f.code !== "no-market" && f.code !== "unverified-nft-collection").map((f) => f.text),
      ],
      flags,
    };
  }

  // 2b. Collectibles: sold one at a time, so they are "hard to sell" even when tracked.
  if (input.kind === "nft") {
    const floor = input.nft?.floorUsd ?? null;
    const reasons = [
      floor !== null
        ? `A collectible (NFT). Collectibles sell one at a time on marketplaces. Valued at the collection's floor price (the lowest current asking price), about ${usd(floor)}; a buyer may pay more or less.`
        : input.nft?.compressed
          ? "A compressed collectible (NFT) that CoinGecko does not track, so its value is unknown. Compressed collectibles cost almost nothing to make and are often sent unasked as advertising; this one shows no clear sign of bait."
          : "A collectible (NFT). CoinGecko does not track a price for its collection, so its value is unknown. It may still be worth something to collectors.",
      ...flags.map((f) => f.text),
    ];
    return { group: "hard", reasons, flags };
  }

  // 3a. The price lookup failed: say so instead of guessing.
  if (input.marketUnknown && input.faceValueUsd === null) {
    return {
      group: "hard",
      reasons: [
        "Its price could not be loaded this time (the price service did not answer). Run the lookup again in a minute to value it.",
        ...flags.map((f) => f.text),
      ],
      flags,
    };
  }

  // 3b. No market at all, but no sign of spam either.
  if (!input.hasMarket || input.faceValueUsd === null) {
    const receipt = /^solend\s/i.test(input.name.trim())
      ? "This looks like a deposit receipt from the Solend lending app (now called Save): it stands for tokens deposited there, which may still be withdrawable through that app."
      : "It may be a receipt for a deposit in an app (for example a lending or liquidity app, which may still hold the deposit), a locked token, or a retired one.";
    return {
      group: "hard",
      reasons: [
        `No market price found, so its value is unknown and it is listed without a value. ${receipt}`,
        ...flags.filter((f) => f.code !== "no-market").map((f) => f.text),
      ],
      flags,
    };
  }

  // 3c. Frozen by the issuer: it has a value, but it cannot be moved or sold until unfrozen.
  if (input.frozen) {
    return {
      group: "hard",
      reasons: [
        "The token's issuer has frozen this holding, so it cannot be moved or sold until they unfreeze it. Contact the issuer; it is valued at the market price meanwhile.",
        ...flags.filter((f) => f.code !== "frozen-account").map((f) => f.text),
      ],
      flags,
    };
  }

  // 4. Thin liquidity: selling the whole holding would move the price a lot.
  const face = input.faceValueUsd;
  const sale = input.saleUsd;
  const thin = sale !== null && face > 1 && sale < face * 0.9;
  const tinyMarket = input.reserveUsd !== null && input.reserveUsd < 1000 && face > 10;
  const stale = input.lastTradeUnix !== null && input.nowUnix - input.lastTradeUnix > 30 * 86400;
  if (thin || tinyMarket || stale) {
    const parts: string[] = [];
    if (thin && sale !== null) {
      parts.push(
        `It has a price, but few buyers. Selling all of it at once would likely bring about ${usd(sale)}, not the ${usd(face)} it is worth on paper.`,
      );
      flags.push({ code: "thin-liquidity", text: parts[0], strength: "weak" });
    } else if (tinyMarket) {
      parts.push(`It has a price, but the whole market for it holds only about ${usd(input.reserveUsd!)}, so a sale could move the price sharply.`);
      flags.push({ code: "thin-liquidity", text: parts[0], strength: "weak" });
    }
    if (stale) {
      const t = "Nobody has traded it on-chain for more than 30 days, so the last price may be out of date.";
      parts.push(t);
      flags.push({ code: "no-recent-trades", text: t, strength: "weak" });
    }
    return { group: "hard", reasons: [...parts, ...flags.filter((f) => !["thin-liquidity", "no-recent-trades"].includes(f.code)).map((f) => f.text)], flags };
  }

  // 4b. A tiny holding of a token CoinGecko does not list: traded somewhere, but not real value.
  if (!input.listedOnCoinGecko && input.kind === "token" && face < 1) {
    return {
      group: "hard",
      reasons: [
        `Worth ${usd(face)} in total, and it is not a coin CoinGecko lists. Too small to be worth acting on.`,
        ...flags.map((f) => f.text),
      ],
      flags,
    };
  }

  // 5. Has real value.
  const lead =
    input.kind === "lst"
      ? "A liquid staking token: staked SOL in token form, which keeps earning rewards. It can be sold or swapped back to SOL. Valued at the CoinGecko market price."
      : input.listedOnCoinGecko
        ? "Widely traded. Valued at the CoinGecko market price."
        : "Traded on Solana exchanges with enough buyers for this amount. Valued at the GeckoTerminal on-chain price.";
  return { group: "value", reasons: [lead, ...flags.map((f) => f.text)], flags };
}

/**
 * Rough proceeds from selling `amount` tokens into a pool holding `tokenReserve` of them, scaled to
 * the market price: face * tokenReserve / (tokenReserve + amount). Only the price impact comes from
 * the pool, so concentrated-liquidity pools whose balances do not reflect the price cannot distort it.
 */
export function poolImpactSaleUsd(faceUsd: number, amount: number, tokenReserve: number): number | null {
  if (!(faceUsd > 0) || !(amount > 0) || !(tokenReserve > 0)) return null;
  return (faceUsd * tokenReserve) / (tokenReserve + amount);
}

/**
 * Same idea when only the token's total USD liquidity is known (R, both sides of every pool). Treated
 * as one balanced constant-product pool, the seller is paid from the other side, worth about R / 2:
 * selling a holding with face value F brings about F * (R/2) / (R/2 + F) = F * R / (R + 2F).
 */
export function reserveSaleUsd(faceUsd: number, reserveUsd: number): number | null {
  if (!(faceUsd > 0) || !(reserveUsd > 0)) return null;
  return (faceUsd * reserveUsd) / (reserveUsd + 2 * faceUsd);
}
