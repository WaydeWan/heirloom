import { SOURCE_LABEL } from "./format";
import type { ScanResult } from "./types";

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Token names are chosen by whoever made the token: never let one start a spreadsheet formula.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Spreadsheet-friendly export of the inventory, one row per holding plus empty accounts. */
export function toCsv(r: ScanResult): string {
  const header = [
    "group",
    "kind",
    "name",
    "symbol",
    "mint_or_account",
    "quantity_on_date_of_death",
    "how_quantity_on_date_was_found",
    "price_on_date_usd",
    "price_on_date_source",
    "price_on_date_time_utc",
    "value_on_date_usd",
    "quantity_today",
    "price_today_usd",
    "price_today_source",
    "value_today_usd",
    "realistic_sale_value_today_usd",
    "reasons",
  ];
  const rows: string[][] = [header];
  for (const h of r.holdings) {
    rows.push(
      [
        h.group === "value" ? "has real value" : h.group === "hard" ? "hard to sell" : "spam - do not touch",
        h.kind,
        h.name,
        h.symbol,
        h.mint ?? h.accounts[0] ?? "",
        h.quantityAtDate,
        h.quantityAtDateMethod,
        h.priceAtDate.usd,
        SOURCE_LABEL[h.priceAtDate.source] + (h.priceAtDate.note ? ` (${h.priceAtDate.note})` : ""),
        h.priceAtDate.at,
        h.valueAtDate,
        h.quantity,
        h.priceNow.usd,
        SOURCE_LABEL[h.priceNow.source],
        h.valueNow,
        h.sale?.usd ?? "",
        h.reasons.join(" "),
      ].map(cell),
    );
  }
  for (const e of r.emptyAccounts) {
    const what = e.closable ? "can be reclaimed by closing it" : `cannot be reclaimed by this wallet: ${e.why ?? "see the report"}`;
    rows.push(["empty account (rent deposit)", "empty", "", "", e.address, 0, "", "", "", "", "", 0, "", "", "", "", `Holds ${(e.lamports / 1e9).toFixed(6)} SOL of deposit, which ${what}`].map(cell));
  }
  rows.push([]);
  rows.push(["Notes"].map(cell));
  rows.push([`Wallet ${r.address}; date of death ${r.dateOfDeath} (values at 23:59:59 UTC that day); generated ${r.generatedAt}.`].map(cell));
  rows.push([r.rebuild.complete ? "Quantities on the date were rebuilt from the wallet's transaction history after that date." : "Quantities on the date could not be fully rebuilt; today's quantities are used where noted."].map(cell));
  for (const c of r.caveats) rows.push([c].map(cell));
  rows.push(["Data provided by CoinGecko (https://www.coingecko.com/en/api). On-chain data provided by GeckoTerminal (https://www.geckoterminal.com). Wallet contents read from the Solana blockchain."].map(cell));
  rows.push(["Estimates only; not legal, tax or financial advice."].map(cell));
  // A byte-order mark so spreadsheet apps read names in other alphabets correctly.
  return "\uFEFF" + rows.map((r) => r.join(",")).join("\r\n") + "\r\n";
}
