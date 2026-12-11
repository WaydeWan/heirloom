// Date helpers. All valuation dates are calendar dates evaluated at the end of the day, UTC.

export const SOLANA_MAINNET_START = "2020-03-16";

export interface DateCheck {
  ok: boolean;
  error?: string;
  /** Unix seconds of 23:59:59 UTC on the given date. */
  cutoffUnix?: number;
}

export function checkDateOfDeath(iso: string, now = new Date()): DateCheck {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { ok: false, error: "Please enter the date as YYYY-MM-DD." };
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d);
  const back = new Date(start);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) {
    return { ok: false, error: "That date does not exist." };
  }
  if (iso < SOLANA_MAINNET_START) {
    return { ok: false, error: "Solana started in March 2020, so the date must be on or after 16 March 2020." };
  }
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (start >= todayUtc) {
    return { ok: false, error: "Please choose a date before today. Prices for a day are final only after it ends." };
  }
  return { ok: true, cutoffUnix: Math.floor((start + 86_400_000) / 1000) - 1 };
}

export function isoDay(unix: number): string {
  return new Date(unix * 1000).toISOString().slice(0, 10);
}

export function longDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
