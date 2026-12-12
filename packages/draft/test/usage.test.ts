import type { LeagueContext } from "@prime/engine";
import { describe, expect, it } from "vitest";
import { autoFill, DEFAULT_RULES } from "../src/autofill.js";
import { Pool } from "../src/pool.js";
import { simValue } from "../src/simvalue.js";
import { TeamIndex } from "../src/teams.js";
import type { Card } from "../src/types.js";
import { hitterAvailability, outsBudget, paBudget, pacePa, pitcherAvailability, scheduleScale } from "../src/usage.js";
import { syntheticCards, syntheticTeams } from "./fixtures.js";

const RAW = [0.230259, 0.085115, 0.01, 0.139489, 0.044, 0.0045, 0.037396, 0.449241];
const S = RAW.reduce((a, b) => a + b, 0);
const L = RAW.map((x) => x / S);
const CTX: LeagueContext = {
  rates: L, pitRates: L, roePerBipOut: 0.021, wpPbBkPerPA: 0.0105, sbPerPA: 0.0135, gidpPerPA: 0.019,
  startOuts: 16.3, reliefOutsPerApp: 3.1, bfPerOut: 1.42,
};
const RULES = { cap: 1.25, games: 162, rotation: 5 };

/** A good DH (extra home runs) with `pa` real plate appearances in a 162-game season. */
function slugger(id: string, pa: number): Card {
  const g = Math.max(1, Math.min(162, Math.round(pa / 4.2)));
  const rates = L.slice();
  rates[6]! += 0.02;
  rates[7]! -= 0.02;
  return {
    id, person: id, year: 2019, name: id, bats: "R", throws: "R", pos: "DH", lg: "AL", age: 28, war: 0, salary: 1,
    twoWay: false, stints: [["T", "AL", g]], posG: { DH: g }, pa, g162: g,
    bat: { rates, base: L, speed: 0, sbAtt: 0, sbSucc: 0.7 },
  } as Card;
}

describe("playing time (D-094)", () => {
  it("budgets scale real volume to a 162-game pace, cap at 750 PA, and turn off at cap 0", () => {
    const full = slugger("full", 650);
    expect(paBudget(full, RULES)).toBeCloseTo(1.25 * 650, 6);
    expect(hitterAvailability(full, RULES)).toBe(1);
    const huge = slugger("huge", 900);
    expect(pacePa(huge)).toBe(750);
    const tiny = slugger("tiny", 30);
    expect(hitterAvailability(tiny, RULES)).toBeCloseTo((1.25 * 30) / (162 * 4.25), 6);
    expect(paBudget(tiny, { cap: 0, games: 162 })).toBe(Infinity);
    expect(hitterAvailability(tiny, { cap: 0, games: 162 })).toBe(1);
    // A 60-game season's 230 PA is an everyday player's pace, not a part-timer's
    // (g162 is games played scaled by the league's schedule).
    const short: Card = { ...slugger("short", 230), stints: [["T", "AL", 60]], g162: 162 };
    expect(scheduleScale(short)).toBeCloseTo(2.7, 6);
    expect(pacePa(short)).toBeCloseTo(621, 0);
    // A 60-game league schedule gives every card 60/162 of its budget.
    expect(paBudget(full, { cap: 1.25, games: 60 })).toBeCloseTo(1.25 * 650 * 60 / 162, 6);
  });

  it("a starter's budget is measured against a rotation spot, a reliever's against a relief role", () => {
    const base = syntheticCards(40).filter((c) => c.pit);
    const sp = base.find((c) => (c.pline?.gs ?? 0) > 0)!, rp = base.find((c) => !(c.pline?.gs ?? 0))!;
    expect(outsBudget(sp, RULES)).toBeCloseTo(1.25 * 600, 6);
    expect(pitcherAvailability(sp, RULES, true)).toBeGreaterThan(0.99);
    expect(pitcherAvailability(rp, RULES, false)).toBe(1);
    // A 70-inning reliever can't fill a rotation spot.
    expect(pitcherAvailability(rp, RULES, true)).toBeLessThan(0.7);
  });

  it("pricing charges for the time a card can't play; a full-time card is unchanged", () => {
    const opts = { runsPerGame: 4.8 };
    const full = simValue(slugger("f", 650), CTX, opts), fullU = simValue(slugger("f", 650), CTX, { ...opts, usage: RULES });
    expect(fullU.bat).toBeCloseTo(full.bat!, 9);
    const tiny = simValue(slugger("t", 30), CTX, { ...opts, usage: RULES });
    const a = hitterAvailability(slugger("t", 30), RULES);
    // Same true talent, a sliver of the playing time, and the rest of the job costs wins.
    expect(tiny.bat!).toBeLessThan(full.bat! * a);
    expect(tiny.bat!).toBeLessThan(0);
    // Uncapped, a 30-PA card is priced on talent alone (a ratings game).
    expect(simValue(slugger("t", 30), CTX, opts).bat).toBeCloseTo(full.bat!, 9);
  });

  it("a hitter's few innings on the mound don't count against him", () => {
    const h: Card = { ...slugger("h", 600), ip: 3, pit: { rates: L, base: L, bfPerOut: 1.42 } } as Card;
    const v = simValue(h, CTX, { runsPerGame: 4.8, usage: RULES });
    expect(v.pit!).toBeLessThan(0); // as a pitcher he's a liability...
    expect(v.war).toBeGreaterThanOrEqual(v.bat! - 0.05); // ...but his value is his bat
  });

  it("auto-fill meets the real-volume minimums and rarely starts a part-timer", () => {
    // Every third hitter is a 40-PA card with the same talent and price as a regular.
    const cards = syntheticCards(900, "usage").map((c, i) => (c.bat && i % 3 === 0 ? { ...c, pa: 40 } : c));
    const pool = new Pool(cards, new TeamIndex(syntheticTeams()));
    const hitters = (r: ReturnType<typeof autoFill>) => r.picks.filter((p) => p.slot.group === "lineup" || p.slot.group === "bench");
    for (const seed of ["a", "b", "c", "d"]) {
      const rules = { ...DEFAULT_RULES, minPa: 6000, minOuts: 3600, usage: RULES };
      const r = autoFill({ pool, seed, rules });
      const pa = hitters(r).reduce((t, p) => t + pacePa(p.card), 0);
      expect(pa, r.notes.join(" ")).toBeGreaterThanOrEqual(6000);
      expect(r.payroll).toBeLessThanOrEqual(rules.cap + 1e-9);
      const outs = r.picks.filter((p) => !hitters(r).includes(p)).reduce((t, p) => t + Math.round((p.card.ip ?? 0) * 3), 0);
      expect(outs).toBeGreaterThanOrEqual(3600);
    }
  });
});
