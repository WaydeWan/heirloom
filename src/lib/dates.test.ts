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

describe("checkDateOfDeath in a time zone", () => {
  it("ends the day where the person died", () => {
    // Los Angeles in September is UTC-7: the 15th ends at 06:59:59 UTC on the 16th.
    const la = checkDateOfDeath("2026-09-15", NOW, "America/Los_Angeles");
    expect(new Date(la.cutoffUnix! * 1000).toISOString()).toBe("2026-09-16T06:59:59.000Z");
    // Shanghai is UTC+8: the 15th ends at 15:59:59 UTC on the 15th.
    const sh = checkDateOfDeath("2026-09-15", NOW, "Asia/Shanghai");
    expect(new Date(sh.cutoffUnix! * 1000).toISOString()).toBe("2026-09-15T15:59:59.000Z");
  });

  it("handles a daylight-saving change on that day", () => {
    // New York leaves daylight saving on 1 November 2026: that day has 25 hours and ends at 04:59:59 UTC on the 2nd.
    const ny = checkDateOfDeath("2026-11-01", NOW, "America/New_York");
    expect(new Date(ny.cutoffUnix! * 1000).toISOString()).toBe("2026-11-02T04:59:59.000Z");
  });

  it("refuses a day that has not ended there yet, and unknown zones", () => {
    // At 12:00 UTC on the 10th it is 9 PM in Tokyo, so the 10th has not ended there yet.
    expect(checkDateOfDeath("2026-12-10", NOW, "Asia/Tokyo").ok).toBe(false);
    // In Honolulu (UTC-10) the 9th ended at 10:00 UTC on the 10th.
    expect(checkDateOfDeath("2026-12-09", NOW, "Pacific/Honolulu").ok).toBe(true);
    expect(checkDateOfDeath("2026-06-01", NOW, "Mars/Olympus").ok).toBe(false);
    expect(checkDateOfDeath("2026-06-01", NOW, "UTC; drop table").ok).toBe(false);
  });
});
