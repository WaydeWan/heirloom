import { describe, expect, it } from "vitest";
import { checkDateOfDeath } from "./dates";

const NOW = new Date("2026-12-10T12:00:00Z");

describe("checkDateOfDeath", () => {
  it("accepts a past date and returns the end of that day in UTC", () => {
    const r = checkDateOfDeath("2026-06-01", NOW);
    expect(r.ok).toBe(true);
    expect(new Date(r.cutoffUnix! * 1000).toISOString()).toBe("2026-06-01T23:59:59.000Z");
  });
  it("rejects bad formats, impossible dates, dates before Solana, today and the future", () => {
    expect(checkDateOfDeath("06/01/2026", NOW).ok).toBe(false);
    expect(checkDateOfDeath("2026-02-30", NOW).ok).toBe(false);
    expect(checkDateOfDeath("2019-12-31", NOW).ok).toBe(false);
    expect(checkDateOfDeath("2026-12-10", NOW).ok).toBe(false);
    expect(checkDateOfDeath("2027-01-01", NOW).ok).toBe(false);
  });
});
