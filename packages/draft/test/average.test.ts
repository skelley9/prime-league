import { describe, expect, it } from "vitest";
import { AVERAGE_SEASON } from "../src/average.js";
import { averageSeason } from "../src/node.js";

const { context: c } = AVERAGE_SEASON;

describe("the all-time average season (D-197)", () => {
  it("is whole: every plate appearance ends some way, and it reads like baseball", () => {
    for (const r of [c.rates, c.pitRates!, c.pitcherBatRates!]) {
      expect(r).toHaveLength(8);
      expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    }
    const [K, BB, , s, d, t, HR] = c.rates as [number, number, number, number, number, number, number];
    expect(K).toBeGreaterThan(0.14); expect(K).toBeLessThan(0.18);
    expect(BB).toBeCloseTo(0.087, 2);
    expect(HR).toBeGreaterThan(0.02); expect(HR).toBeLessThan(0.028);
    expect((s + d + t + HR) / (1 - BB - c.rates[2]!)).toBeCloseTo(0.255, 2);
  });

  // Run with a data build (as CI's ETL job does): the numbers in the code are the ones the data gives.
  const now = averageSeason(AVERAGE_SEASON.from, AVERAGE_SEASON.to);
  it.skipIf(!now)("is what the data build says it is", () => {
    const a = now!;
    expect(a.seasons).toBe(AVERAGE_SEASON.seasons);
    expect(a.runsPerGame).toBeCloseTo(AVERAGE_SEASON.runsPerGame, 3);
    expect(a.battingAverage).toBeCloseTo(AVERAGE_SEASON.battingAverage, 3);
    for (const k of ["rates", "pitRates", "pitcherBatRates"] as const) a.context[k]!.forEach((x, i) => expect(x).toBeCloseTo(c[k]![i]!, 5));
    for (const k of ["roePerBipOut", "wpPbBkPerPA", "sbPerPA", "gidpPerPA", "bfPerOut"] as const) expect(a.context[k]!).toBeCloseTo(c[k]!, 4);
    expect(a.context.startOuts).toBeCloseTo(c.startOuts, 3);
    expect(a.context.reliefOutsPerApp).toBeCloseTo(c.reliefOutsPerApp, 3);
  });
});
