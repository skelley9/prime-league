import { describe, expect, it } from "vitest";
import { fervor, marketDraw, seatsOf } from "../src/game/gate.js";

describe("the gate (D-131)", () => {
  it("bigger towns draw more, with diminishing returns", () => {
    expect(marketDraw(1000)).toBeLessThan(marketDraw(50000));
    expect(marketDraw(50000)).toBeLessThan(marketDraw(2_700_000));
    expect(marketDraw(2_700_000)).toBeLessThan(3 * marketDraw(50000));
  });
  it("fervor is 50 for a .500 club and rises with winning", () => {
    expect(fervor(0, 0)).toBe(50);
    expect(fervor(60, 40)).toBeGreaterThan(fervor(50, 50));
    expect(fervor(30, 70)).toBeLessThan(50);
  });
  it("seats: a built park says, a real one gets its era's size", () => {
    expect(seatsOf({ kind: "real", key: "BOS07-1910", name: "Fenway" })).toBe(32000);
    expect(seatsOf({ kind: "real", key: "PIT05-1930n", name: "Greenlee" })).toBe(9000);
    expect(seatsOf({ kind: "neutral" })).toBe(40000);
    // A park without numbers of its own, in a real league: its year says (D-208). Nobody drew 38,000 in 1876.
    expect([1876, 1905, 1927, 1975, 2024].map((year) => seatsOf({ kind: "neutral", name: "23rd Street Grounds" }, { year, lg: "NL" }))).toEqual([10000, 15000, 32000, 45000, 42000]);
    expect(seatsOf({ kind: "neutral" }, { year: 1943, lg: "NN2" })).toBe(9000);
    expect(seatsOf({ kind: "real", key: "BOS07-1910", name: "Fenway Park" }, { year: 2024, lg: "AL" })).toBe(32000);
  });
});
