// Detecting tokens that imitate other tokens' names: look-alike letters from other alphabets,
// invisible characters, and exact copies of the names of coins listed on CoinGecko.

// Characters that render as nothing (or as blank space) and are used to make a copied name
// look identical to the original. ZWJ (U+200D), ZWNJ (U+200C) and variation selectors are left
// out because emoji sequences use them legitimately.
const INVISIBLE_RE = /[­͏ᅟᅠ឴឵᠎​‎‏‪-‮⁠-⁤⠀ㅤ﻿ﾠ]/u;

const CONFUSABLES: Record<string, string> = {
  // Cyrillic
  а: "a", в: "b", с: "c", е: "e", һ: "h", і: "i", ј: "j", к: "k", м: "m", н: "h", о: "o", р: "p", ѕ: "s", т: "t", у: "y", х: "x",
  ԁ: "d", ӏ: "l", ԛ: "q", ԝ: "w", ь: "b", ү: "y", ɡ: "g",
  А: "a", В: "b", Е: "e", К: "k", М: "m", Н: "h", О: "o", Р: "p", С: "c", Т: "t", Х: "x", У: "y", І: "i", Ј: "j", Ѕ: "s", Ү: "y",
  // Greek
  α: "a", β: "b", ε: "e", ι: "i", κ: "k", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ν: "v", γ: "y",
  Α: "a", Β: "b", Ε: "e", Ζ: "z", Η: "h", Ι: "i", Κ: "k", Μ: "m", Ν: "n", Ο: "o", Ρ: "p", Τ: "t", Υ: "y", Χ: "x",
  // Latin look-alikes
  ı: "i", ȷ: "j", ℓ: "l",
};

export function hasInvisibleChars(s: string): boolean {
  return INVISIBLE_RE.test(s);
}

/** True when one word mixes Latin letters with Cyrillic or Greek letters (e.g. "Rауdium" with Cyrillic а, у). */
export function hasMixedScript(s: string): boolean {
  for (const word of s.normalize("NFKC").split(/\s+/)) {
    const latin = /[A-Za-z]/.test(word);
    const other = /[Ͱ-ϿЀ-ӿ]/.test(word);
    if (latin && other) return true;
  }
  return false;
}

/** Fold a name to a comparable key: NFKC, drop invisible characters, map look-alikes to Latin, lowercase, keep letters and digits. */
export function foldName(s: string): string {
  const nfkc = s.normalize("NFKC");
  let out = "";
  for (const ch of nfkc) {
    if (INVISIBLE_RE.test(ch)) continue;
    out += CONFUSABLES[ch] ?? ch;
  }
  return out.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface ListedCoin {
  id: string;
  name: string;
  symbol: string;
  mint: string;
}

export interface LookalikeIndex {
  byName: Map<string, ListedCoin[]>;
  bySymbol: Map<string, ListedCoin[]>;
  mints: Set<string>;
  byMint: Map<string, ListedCoin>;
}

export function buildIndex(coins: ListedCoin[]): LookalikeIndex {
  const byName = new Map<string, ListedCoin[]>();
  const bySymbol = new Map<string, ListedCoin[]>();
  for (const c of coins) {
    const n = foldName(c.name);
    const s = foldName(c.symbol);
    if (n.length >= 3) byName.set(n, [...(byName.get(n) ?? []), c]);
    if (s.length >= 2) bySymbol.set(s, [...(bySymbol.get(s) ?? []), c]);
  }
  return { byName, bySymbol, mints: new Set(coins.map((c) => c.mint)), byMint: new Map(coins.map((c) => [c.mint, c])) };
}

export interface LookalikeResult {
  /** A listed coin whose name this token copies (different mint). */
  copiesName: ListedCoin | null;
  /** A listed coin whose symbol this token shares (different mint). Weak on its own: symbols are not unique. */
  sharesSymbol: ListedCoin | null;
  invisible: boolean;
  mixedScript: boolean;
}

export function checkLookalike(name: string, symbol: string, mint: string | null, index: LookalikeIndex | null): LookalikeResult {
  const invisible = hasInvisibleChars(name) || hasInvisibleChars(symbol);
  const mixedScript = hasMixedScript(name) || hasMixedScript(symbol);
  let copiesName: ListedCoin | null = null;
  let sharesSymbol: ListedCoin | null = null;
  if (index && mint && !index.mints.has(mint)) {
    const n = foldName(name);
    const candidates = [...(index.byName.get(n) ?? []), ...(index.byName.get(foldName(symbol)) ?? [])];
    copiesName = candidates.find((c) => c.mint !== mint) ?? null;
    const s = foldName(symbol);
    sharesSymbol = (index.bySymbol.get(s) ?? []).find((c) => c.mint !== mint) ?? null;
  }
  return { copiesName, sharesSymbol, invisible, mixedScript };
}
