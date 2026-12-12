// Date helpers. A valuation date is a calendar date evaluated at the end of that day in a chosen
// time zone (where the person died; UTC by default).

export const SOLANA_MAINNET_START = "2020-03-16";

export interface DateCheck {
  ok: boolean;
  error?: string;
  /** Unix seconds of 23:59:59 on the given date, in the given time zone. */
  cutoffUnix?: number;
}

/** True for an IANA time zone name the runtime knows ("UTC", "America/Los_Angeles", "Asia/Shanghai"). */
export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The time zone's offset from UTC (ms) at an instant. */
function offsetMs(tz: string, atMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(atMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/** The UTC instant (ms) at which the wall clock in `tz` shows midnight at the start of y-m-d. */
export function zonedMidnightUtcMs(y: number, m: number, d: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d);
  let guess = wall - offsetMs(tz, wall);
  // A second pass settles days when the offset changes (daylight saving).
  const second = wall - offsetMs(tz, guess);
  if (second !== guess) guess = second;
  return guess;
}

export function checkDateOfDeath(iso: string, now = new Date(), tz = "UTC"): DateCheck {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { ok: false, error: "Please enter the date as YYYY-MM-DD." };
  if (!isValidTimeZone(tz)) return { ok: false, error: "Please choose a time zone from the list." };
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d);
  const back = new Date(start);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) {
    return { ok: false, error: "That date does not exist." };
  }
  if (iso < SOLANA_MAINNET_START) {
    return { ok: false, error: "Solana started in March 2020, so the date must be on or after 16 March 2020." };
  }
  // The end of that day where the person died: one second before midnight starts the next day there.
  const next = new Date(start + 86_400_000);
  const cutoffMs = zonedMidnightUtcMs(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz) - 1000;
  if (cutoffMs >= now.getTime()) {
    return { ok: false, error: "Please choose a date that has already ended. Prices for a day are final only after it ends." };
  }
  return { ok: true, cutoffUnix: Math.floor(cutoffMs / 1000) };
}

/** "UTC", or "America/Los_Angeles time" written for people: "Los Angeles time (America)". */
export function timeZoneLabel(tz: string | null | undefined): string {
  if (!tz || tz === "UTC" || tz === "Etc/UTC") return "UTC";
  const parts = tz.split("/");
  const city = parts[parts.length - 1].replace(/_/g, " ");
  return parts.length > 1 ? `${city} time (${parts[0].replace(/_/g, " ")})` : `${city} time`;
}

/** A Unix time as the wall clock in `tz` shows it, e.g. "11:59:59 PM, Sep 15, 2026". */
export function localTime(unix: number, tz: string): string {
  return new Date(unix * 1000).toLocaleString("en-US", {
    timeZone: isValidTimeZone(tz) ? tz : "UTC",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function isoDay(unix: number): string {
  return new Date(unix * 1000).toISOString().slice(0, 10);
}

export function longDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
