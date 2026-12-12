import { describe, expect, it } from "vitest";
import { checkDateOfDeath, endsAtMidnightUtc, timeZoneLabel } from "./dates";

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

describe("days with unusual ends", () => {
  const end = (date: string, tz: string) => new Date(checkDateOfDeath(date, NOW, tz).cutoffUnix! * 1000).toISOString();

  it("ends the day at the jump when daylight saving skips midnight", () => {
    // Chile, 5 September 2026: 23:59:59 (UTC-4) was followed by 01:00 on the 6th (UTC-3).
    expect(end("2026-09-05", "America/Santiago")).toBe("2026-09-06T03:59:59.000Z");
    expect(end("2026-09-04", "America/Santiago")).toBe("2026-09-05T03:59:59.000Z");
    expect(end("2026-09-06", "America/Santiago")).toBe("2026-09-07T02:59:59.000Z");
  });

  it("ends the day at the first midnight when the clock shows it twice", () => {
    // Jordan, 29 October 2021: the clock went back from 01:00 to 00:00, so midnight came at 21:00 and 22:00 UTC.
    expect(end("2021-10-28", "Asia/Amman")).toBe("2021-10-28T20:59:59.000Z");
  });

  it("handles zones offset by half an hour", () => {
    expect(end("2026-09-15", "Asia/Kolkata")).toBe("2026-09-15T18:29:59.000Z");
  });

  it("knows which days end at midnight UTC", () => {
    expect(endsAtMidnightUtc(checkDateOfDeath("2026-09-15", NOW).cutoffUnix!)).toBe(true);
    expect(endsAtMidnightUtc(checkDateOfDeath("2026-09-15", NOW, "America/Los_Angeles").cutoffUnix!)).toBe(false);
    // London keeps UTC in winter only.
    expect(endsAtMidnightUtc(checkDateOfDeath("2026-12-01", NOW, "Europe/London").cutoffUnix!)).toBe(true);
    expect(endsAtMidnightUtc(checkDateOfDeath("2026-07-01", NOW, "Europe/London").cutoffUnix!)).toBe(false);
  });
});

describe("timeZoneLabel", () => {
  it("names the place in plain words", () => {
    expect(timeZoneLabel("America/Los_Angeles")).toBe("Los Angeles time");
    expect(timeZoneLabel("America/Indiana/Knox")).toBe("Knox, Indiana time");
    expect(timeZoneLabel("Etc/UTC")).toBe("UTC");
    expect(timeZoneLabel(undefined)).toBe("UTC");
    // The sign in these names is reversed: this one is eight hours behind UTC.
    expect(timeZoneLabel("Etc/GMT+8")).toBe("UTC-8");
  });
});
