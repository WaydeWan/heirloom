import { describe, expect, it } from "vitest";
import { buildIndex, checkLookalike, foldName, hasInvisibleChars, hasMixedScript } from "./lookalike";

const listed = buildIndex([
  { id: "raydium", name: "Raydium", symbol: "ray", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { id: "orca", name: "Orca", symbol: "orca", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { id: "doodles", name: "Doodles", symbol: "dood", mint: "DvjbEsdcBEmiPaWrP7wTJvhrDvGzFk3D2Ue6HaoNGGkS" },
]);

describe("look-alike names", () => {
  it("spots invisible filler characters but not emoji joiners", () => {
    expect(hasInvisibleChars("BOOPㅤ")).toBe(true);
    expect(hasInvisibleChars("Gift​")).toBe(true);
    expect(hasInvisibleChars("Polar \u{1F43B}‍❄️")).toBe(false);
  });

  it("spots Cyrillic or Greek letters mixed into a Latin word", () => {
    expect(hasMixedScript("Orсa")).toBe(true); // Cyrillic es
    expect(hasMixedScript("Dοοdles")).toBe(true); // Greek omicrons
    expect(hasMixedScript("Raydium")).toBe(false);
    expect(hasMixedScript("Москва")).toBe(false); // an all-Cyrillic word is fine
  });

  it("folds look-alikes to the same key", () => {
    expect(foldName("Rауdium")).toBe("raydium");
    expect(foldName("Dοοdles")).toBe("doodles");
    expect(foldName("BOOPㅤ")).toBe("boop");
  });

  it("finds copies of listed names, but not the listed token itself", () => {
    expect(checkLookalike("Orсa", "ORCA", "FakeOrca11111111111111111111111111111111111", listed).copiesName?.id).toBe("orca");
    expect(checkLookalike("Orca", "ORCA", "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", listed).copiesName).toBeNull();
    expect(checkLookalike("Totally New", "RAY", "NewRay1111111111111111111111111111111111111", listed).sharesSymbol?.id).toBe("raydium");
  });
});
