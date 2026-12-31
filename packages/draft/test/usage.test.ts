import type { LeagueContext } from "@prime/engine";
import { describe, expect, it } from "vitest";
import { autoFill, DEFAULT_RULES, winsAt } from "../src/autofill.js";
import { eligible, isPitcher, isStarter } from "../src/positions.js";
import { Pool } from "../src/pool.js";
import { outsAStart, repriceForSim, simValue } from "../src/simvalue.js";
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

  it("an arm is priced at the better of his two jobs, and a full-time ace just as a starter (D-197)", () => {
    /** A starter whose batters strike out `k` more, walk `bb` less, with `ip` real innings. */
    const arm = (id: string, ip: number, k = 0, bb = 0, startOuts = 20): Card => {
      const rates = L.slice(); rates[0]! += k; rates[1]! -= bb; rates[7]! += bb - k;
      const gs = Math.max(1, Math.round((ip * 3) / startOuts));
      return { id, person: id, year: 2019, name: id, bats: "R", throws: "R", pos: "P", lg: "AL", age: 28, war: 0, salary: 1, twoWay: false, stints: [["T", "AL", 162]], posG: { P: gs }, ip, g162: gs,
        pline: { g: gs, gs }, pit: { rates, base: L, bfPerOut: 1.42, startOuts } } as unknown as Card;
    };
    const old = { runsPerGame: 4.8, usage: RULES }, now = { ...old, priceList: 2 as const };
    // A fine arm with 70 real innings: as a starter he'd miss half his turns; in relief he works all year.
    const short = arm("short", 70, 0.06, 0.04), was = simValue(short, CTX, old), is = simValue(short, CTX, now);
    expect(is.start!).toBeLessThan(1);
    expect(is.relief!).toBeGreaterThan(is.start! + 0.5);
    expect(is.pit).toBe(is.relief);
    expect(is.war).toBeGreaterThan(was.war + 0.5);
    expect([was.start, was.relief]).toEqual([undefined, undefined]);
    // The same arm over a full season is a starter, worth more there than he'd be in relief.
    const ace = simValue(arm("ace", 220, 0.06, 0.04), CTX, now);
    expect(ace.pit).toBe(ace.start);
    expect(ace.start!).toBeGreaterThan(ace.relief! + 1);
    // Poor arms don't become bargains or burdens by it: a job he's bad at is never forced on him.
    expect(simValue(arm("poor", 70, -0.05, -0.03), CTX, now).war).toBeGreaterThanOrEqual(simValue(arm("poor", 70, -0.05, -0.03), CTX, old).war - 0.35);
    // Auto-fill and the depth chart read each job's worth.
    const [card] = repriceForSim([short], CTX, { ...now, teams: 0 });
    const slot = (id: string, group: string, pos: string) => ({ id, group, pos } as never);
    expect(winsAt(card!, slot("SP1", "rotation", "SP"))!.wins).toBeCloseTo(is.start!, 6);
    expect(winsAt(card!, slot("RP1", "bullpen", "RP"))!.wins).toBeCloseTo(is.relief!, 6);
  });

  it("outs a start: fewer runners go deeper, short starters are stretched, nobody passes nine innings (D-197)", () => {
    expect(outsAStart(20, 0.28, 0.325)).toBeGreaterThan(outsAStart(20, 0.36, 0.325) + 2);
    expect(outsAStart(20, 0.325, 0.325)).toBeCloseTo(17, 0); // the average of the price list before it: 85% of 20
    expect(outsAStart(15, 0.325, 0.325) / 15).toBeGreaterThan(outsAStart(26, 0.325, 0.325) / 26);
    expect(outsAStart(40, 0.1, 0.325)).toBe(27);
    expect(outsAStart(1, 0.5, 0.325)).toBe(3);
  });

  it("a hitter's few innings on the mound don't count against him", () => {
    const h: Card = { ...slugger("h", 600), ip: 20, pit: { rates: L, base: L, bfPerOut: 1.42 } } as Card;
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

  it("a hitter who mopped up an inning is no pitcher, and costs what his bat is worth (D-199)", () => {
    const L8 = L.slice(), on = (ip: number, gs: number, over: Partial<Card> = {}): Card => ({ ...slugger("h", 600), pos: "1B", posG: { "1B": 140 }, ip, pline: { g: 1, gs }, pit: { rates: L8, base: L8, startOuts: 27 }, ...over } as Card);
    const mop = on(9, 1);
    expect([isPitcher(mop), isStarter(mop), eligible(mop, "RP"), eligible(mop, "SP"), eligible(mop, "1B")]).toEqual([false, false, false, false, true]);
    expect(isPitcher(on(12, 0))).toBe(true);
    expect(isPitcher(on(1, 0, { twoWay: true }))).toBe(true);
    expect(isPitcher(on(1, 0, { pos: "P" }))).toBe(true);
    const opts = { runsPerGame: 4.8, usage: RULES, priceList: 2 as const }, { pit: _arm, ...bat } = mop;
    expect(simValue(mop, CTX, opts).war).toBeCloseTo(simValue(bat as Card, CTX, opts).war, 9);
  });
});
