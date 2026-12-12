import { describe, expect, it } from "vitest";
import { lastClosedCandleStart, pickAtOrBefore, reconcileDatePrice } from "./pricing";

const unix = (iso: string) => Date.parse(iso) / 1000;

describe("lastClosedCandleStart", () => {
  it("is that day's own daily candle when the day ends at midnight UTC", () => {
    expect(lastClosedCandleStart(unix("2026-09-16T00:00:00Z"), 86400)).toBe(unix("2026-09-15T00:00:00Z"));
  });

  it("is the hour that ends with the day in other time zones", () => {
    // Los Angeles, 15 September 2026: the day ends at 07:00 UTC on the 16th.
    expect(lastClosedCandleStart(unix("2026-09-16T07:00:00Z"), 3600)).toBe(unix("2026-09-16T06:00:00Z"));
  });

  it("is the last full hour where the day ends at half past or a quarter past", () => {
    // India (UTC+5:30) and Nepal (UTC+5:45): the hour that starts at 17:00 UTC closes at 18:00, before the day ends.
    expect(lastClosedCandleStart(unix("2026-09-15T18:30:00Z"), 3600)).toBe(unix("2026-09-15T17:00:00Z"));
    expect(lastClosedCandleStart(unix("2026-09-15T18:15:00Z"), 3600)).toBe(unix("2026-09-15T17:00:00Z"));
  });
});

describe("the price on a date", () => {
  it("takes the last point at or before the end of the day", () => {
    const points: Array<[number, number]> = [
      [1000, 1],
      [3000, 3],
      [2000, 2],
    ];
    expect(pickAtOrBefore(points, 2500)).toEqual([2000, 2]);
    expect(pickAtOrBefore(points, 3000)).toEqual([3000, 3]);
    expect(pickAtOrBefore(points, 999)).toBeNull();
  });

  it("keeps CoinGecko's price unless the on-chain close differs by more than 5%", () => {
    expect(reconcileDatePrice(100, 98)?.from).toBe("aggregated");
    expect(reconcileDatePrice(100, 90)).toMatchObject({ usd: 90, from: "onchain" });
    expect(reconcileDatePrice(null, 90)).toMatchObject({ usd: 90, from: "onchain" });
    expect(reconcileDatePrice(100, null)).toMatchObject({ usd: 100, from: "aggregated" });
    expect(reconcileDatePrice(null, null)).toBeNull();
  });
});
