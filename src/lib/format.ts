// Formatting helpers shared by the results page, the printable report and the CSV export.

import type { PriceSource } from "./types";

export function usd(n: number | null | undefined, opts: { cents?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs > 0 && abs < 0.01) return n < 0 ? "−<$0.01" : "<$0.01";
  const cents = opts.cents ?? abs < 1000;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
}

export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1) return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n === 0) return "$0";
  // Small prices: show 4 significant digits.
  return "$" + n.toPrecision(4).replace(/(\.\d*?[1-9])0+$/, "$1");
}

export function qty(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

/** Compact quantity for sentences: whole numbers above 1,000, two decimals above 1. */
export function qtyShort(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) return Math.round(n).toLocaleString("en-US");
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

export function shortAddr(a: string, n = 4): string {
  return a.length > 2 * n + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
}

export function solscanTx(sig: string): string {
  return `https://solscan.io/tx/${sig}`;
}
export function solscanAccount(a: string): string {
  return `https://solscan.io/account/${a}`;
}

export const SOURCE_LABEL: Record<PriceSource, string> = {
  "coingecko-coin-chart": "CoinGecko price history",
  "coingecko-simple-price": "CoinGecko price",
  "coingecko-onchain-token": "GeckoTerminal on-chain price",
  "coingecko-wallet-balances": "CoinGecko wallet balances",
  "coingecko-onchain-ohlcv": "GeckoTerminal daily close (token)",
  "coingecko-onchain-ohlcv-hour": "GeckoTerminal hourly close (token)",
  "coingecko-pool-ohlcv": "GeckoTerminal daily close (main pool)",
  "coingecko-pool-ohlcv-hour": "GeckoTerminal hourly close (main pool)",
  "coingecko-nft-floor": "CoinGecko NFT floor price",
  "coingecko-nft-chart": "CoinGecko NFT floor history",
  none: "No price found",
};
