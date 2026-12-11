import type { ScanResult } from "./types";

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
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
    "price_on_date_usd",
    "price_on_date_source",
    "price_on_date_time_utc",
    "value_on_date_usd",
    "quantity_today",
    "price_today_usd",
    "price_today_source",
    "value_today_usd",
    "realistic_sale_value_today_usd",
    "reason",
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
        h.priceAtDate.usd,
        h.priceAtDate.source,
        h.priceAtDate.at,
        h.valueAtDate,
        h.quantity,
        h.priceNow.usd,
        h.priceNow.source,
        h.valueNow,
        h.sale?.usd ?? "",
        h.reasons[0] ?? "",
      ].map(cell),
    );
  }
  for (const e of r.emptyAccounts) {
    rows.push(["empty account (rent deposit)", "empty", "", "", e.address, 0, "", "", "", "", 0, "", "", "", "", `Holds ${(e.lamports / 1e9).toFixed(6)} SOL of rent that can be reclaimed`].map(cell));
  }
  return rows.map((r) => r.join(",")).join("\r\n") + "\r\n";
}
