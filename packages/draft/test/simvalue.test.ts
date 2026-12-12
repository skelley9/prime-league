import type { LeagueContext } from "@prime/engine";
import { describe, expect, it } from "vitest";
import { runEnv, simValue, type RunEnv } from "../src/simvalue.js";
import type { Card } from "../src/types.js";
import { syntheticCards } from "./fixtures.js";

const RAW = [0.230259, 0.085115, 0.01, 0.139489, 0.044, 0.0045, 0.037396, 0.449241];
const S = RAW.reduce((a, b) => a + b, 0);
const L = RAW.map((x) => x / S);
const CTX: LeagueContext = {
  rates: L, pitRates: L, roePerBipOut: 0.021, wpPbBkPerPA: 0.0105, sbPerPA: 0.0135, gidpPerPA: 0.019,
  startOuts: 16.3, reliefOutsPerApp: 3.1, bfPerOut: 1.42,
};

/** A DH whose rates move `d` of PA from outs into outcome i. */
function hitter(id: string, i: number, d: number): Card {
  const rates = L.slice();
  rates[i]! += d;
  rates[7]! -= d;
  return {
    id, person: id, year: 2019, name: id, bats: "R", throws: "R", pos: "DH", lg: "AL", age: 28, war: 0, salary: 1,
    twoWay: false, stints: [["T", "AL", 150]], posG: { DH: 150 },
    bat: { rates, base: L, speed: 0, sbAtt: 0, sbSucc: 0.7 },
  } as Card;
}

const bbOverHr = (env?: RunEnv) => {
  const base = simValue(hitter("b", 1, 0), CTX, { runsPerGame: 4.8 }, env).bat!;
  const bb = simValue(hitter("bb", 1, 0.03), CTX, { runsPerGame: 4.8 }, env).bat! - base;
  const hr = simValue(hitter("hr", 6, 0.03), CTX, { runsPerGame: 4.8 }, env).bat! - base;
  return bb / hr;
};

describe("sim value in a drafted lineup (D-088)", () => {
  it("an average lineup reproduces linear weights closely", () => {
    const flat = runEnv([], CTX, { runsPerGame: 4.8, teams: 0 });
    expect(flat.batScale).toBe(1);
    for (const [i, d] of [[1, 0.03], [3, 0.03], [6, 0.02]] as const) {
      const lw = simValue(hitter("x", i, d), CTX, { runsPerGame: 4.8 }).bat!;
      const br = simValue(hitter("x", i, d), CTX, { runsPerGame: 4.8 }, flat).bat!;
      expect(Math.abs(br - lw)).toBeLessThan(0.15 * Math.abs(lw) + 0.1);
    }
  });

  it("the drafted lineup out-hits league average, and hitters are rescaled to their linear total", () => {
    const env = runEnv(syntheticCards(900), CTX, { runsPerGame: 4.8, teams: 4 });
    expect(env.lineup[6]!).toBeGreaterThan(L[6]!);
    expect(env.batScale).toBeGreaterThan(0.3);
    expect(env.batScale).toBeLessThan(1.5);
  });

  it("walks gain on home runs as the lineup around them gets stronger", () => {
    const flat = runEnv([], CTX, { runsPerGame: 4.8, teams: 0 });
    const r = L.slice();
    r[1] = L[1]! * 1.5; r[3] = L[3]! * 1.2; r[4] = L[4]! * 1.35; r[6] = L[6]! * 1.6;
    r[7] = 1 - r.slice(0, 7).reduce((a, b) => a + b, 0);
    const star: RunEnv = { ...flat, lineup: Float64Array.from(r) };
    expect(bbOverHr(star)).toBeGreaterThan(bbOverHr(flat) * 1.08);
  });

  it("pitchers are priced the same with or without a lineup", () => {
    const cards = syntheticCards(200);
    const env = runEnv(cards, CTX, { runsPerGame: 4.8, teams: 4 });
    const p = cards.find((c) => c.pos === "P")!;
    expect(simValue(p, CTX, { runsPerGame: 4.8 }, env).pit).toBeCloseTo(simValue(p, CTX, { runsPerGame: 4.8 }).pit!, 10);
  });
});
