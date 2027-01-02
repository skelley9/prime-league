/** The player file (D-211): what goes in comes out, number for number and card for card. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { repriceForSim } from "@prime/draft";
import { buildDir } from "@prime/draft/node";
import { Rng } from "@prime/engine";
import { grid, NONE, Reader, some, type Columns } from "../src/data/columns.js";
import type { WebCard } from "../src/data/layout.js";
import { packPlayers, shipped, strayOf, Writer } from "../src/data/pack.js";
import { peakOf, readPlayers } from "../src/data/players.js";
import { built } from "./gamedata.js";

describe("numbers in columns", () => {
  it("read back exactly: gaps, big ones, negative ones and words", () => {
    const rng = new Rng("columns"), n = 4000, man = Int32Array.from({ length: n }, (_, i) => Math.floor(i / 7)), same = Uint8Array.from(man, (m, i) => (i && man[i - 1] === m ? 1 : 0));
    const roll = (f: (i: number) => number) => Int32Array.from({ length: n }, (_, i) => f(i)), up = (x: number) => Math.floor(rng.next() * x);
    const third = some(n, man, (i) => i % 3 === 0), only = new Set(third.rows), pa = roll(() => up(700));
    const was: Record<"pa" | "hr" | "wild" | "next" | "club" | "part" | "none", Int32Array> & { words: string[] } = {
      pa, hr: roll((i) => (i % 11 === 0 ? NONE : Math.round(pa[i]! * 0.04 * rng.next() * 2))), wild: roll((i) => [NONE, 2147483647, -2147483647, 0, 65536, -1][i % 6]!),
      next: roll((i) => i * 3 + up(4) - 2), club: roll(() => up(200)), part: roll((i) => (only.has(i) ? up(50) - 25 : NONE)), none: new Int32Array(n), words: ["", "Cristóbal Torriente", "", "日本"],
    };
    // The same description for both ends, as `layout.ts` is.
    const file = (io: Columns, S?: typeof was): typeof was => {
      const g = grid(n, same), pa = io.ints(g, S?.pa), hr = io.ints(g, S?.hr, [pa], (i) => i % 5 !== 0), wild = io.ints(g, S?.wild, [pa, hr]), next = io.near(g, S?.next, (i, so) => (i ? so[i - 1]! + 3 : 0));
      let seen = 0; // A guess may keep notes on the rows before.
      const club = io.tags(g, S?.club, (i, so) => { if (i) seen = so[i - 1]!; return seen; }), part = io.ints(third, S?.part);
      return { pa, hr, wild, next, club, part, none: io.ints(g, S?.none), words: io.text(S?.words) };
    };
    const w = new Writer(), wrote = file(w, was), r = new Reader(w.bytes()), read = file(r);
    expect(wrote).toEqual(was);
    expect(read).toEqual(was);
    expect(r.done()).toBe(true);
  });
});

/** Cards of every awkward kind. */
function oddOnes(): WebCard[] {
  const base = [0.17, 0.08, 0.008, 0.16, 0.05, 0.005, 0.027, 0.5], own = [0.16, 0.085, 0.00001, 0.161, 0.049, 0.0049, 0.0269, 0.51319];
  const c = (x: Partial<WebCard> & { person: string; year: number }): WebCard => ({
    id: `${x.person}-${x.year}`, name: "Alma Brook", bats: "R", throws: "R", pos: "SS", lg: "AL", war: 2.5, salary: 9.88, twoWay: false, stints: [["BOS", "AL", 120]], posG: { SS: 120 }, careerG162: 310.5, team: "BOS", ...x,
  } as WebCard);
  const bat = (b = base): WebCard["bat"] => ({ rates: b.map((x, k) => (k < 7 ? x * (0.8 + k / 10) : 0)), base: b, speed: -0.32, sbAtt: 0.071, sbSucc: 0.62, ratings: { contact: 55, power: 48, eye: 50, avoid_k: 61, speed: 45 } });
  const pit = (b = base): WebCard["pit"] => ({ rates: b.map((x, k) => (k < 7 ? x * (1.2 - k / 20) : 0)), base: b, bfPerOut: 1.42, ratings: { stuff: 60, control: 52, hr_avoid: 47, contact_mgmt: 50, stamina: 55 }, startOuts: 18.25, reliefOuts: 3.1 });
  const line = { ab: 430, h: 120, "2b": 22, "3b": 3, hr: 11, r: 60, rbi: 55, bb: 44, sb: 9, g: 120, obp: 0.351 };
  return shipped([
    // Best season first, as the game lists them: one with every count and one with hardly any.
    c({ person: "brookal01", year: 1999, war: 5.123, batWar: 5.123, pa: 480, bat: bat(), line: { ...line, so: 80, cs: 4, hbp: 3, sh: 1, sf: 2, ibb: 0, gidp: 12, opsPlus: 104 }, def: { SS: [58, 60, null, 55] }, fldRuns: 4.1, fld: { SS: [120, 180, 350, 11, 80] }, ovr: 65, g162: 120, age: 27, bio: { born: "Salem, MA", ht: 70, wt: 180, debut: 1996 }, spot: 2.4 }),
    c({ person: "brookal01", year: 1997, war: 2.5, batWar: 2.5, pa: 474, bat: bat(own), line, ovr: 53, g162: 118.4, age: 25, bio: { born: "Salem, MA", ht: 70, wt: 180, debut: 1996 } }),
    // Traded between two leagues, his clubs named in an order of their own; a name with accents; hands nobody is sure of; no birth year.
    c({ person: "zunigan01", name: "Ñ. Zúñiga", bats: "?", throws: "L", handEst: "b", year: 1938, pos: "CF", lg: "NN2", stints: [["HG", "NN2", 20], ["CAG", "NAL", 31], ["HG", "NN2", 4]], team: "CAG/HG", posG: { CF: 30, LF: 22, P: 2 }, bat: bat(own), pa: 210, line: { ...line, ab: 200, h: 0, "2b": 0, "3b": 0, hr: 0, obp: 0 } }),
    // A two-way man whose id doesn't follow from his name, and a team nobody could work out.
    c({ person: "x-9", name: "Cher", year: 2021, pos: "P", twoWay: true, war: 9, batWar: 4.5, pitWar: 4.5, bat: bat(), pit: { ...pit(own)!, reliefOuts: undefined }, pa: 600, ip: 130.33, team: "LAA*", age: 26, posG: { P: 23, DH: 126 }, line, pline: { g: 23, gs: 23, w: 9, l: 2, sv: 0, so: 156, bb: 44, hr: 15, h: 98, cg: 0, sho: 0, gf: 0, r: 48, er: 46, wp: 10, hbp: 10, bk: 0, bf: 533, ibb: 2, eraPlus: 141, era: 3.18, fip: 3.52 }, fld: { P: [23, 4, 11, 1, 0] } }),
    // A pitcher who never batted and never started, from before anybody counted much.
    c({ person: "zzold01", name: "Old Zz", year: 1875, lg: "NA", pos: "P", war: -0.4, salary: 0.5, pitWar: -0.4, pit: { ...pit()!, ratings: { stuff: 20 } as unknown as Record<string, number>, startOuts: undefined }, ip: 0.33, pline: { g: 1, gs: 0, w: 0, l: 1, sv: 0, so: 0, bb: 2, hr: 0, h: 3, cg: 0, sho: 0, r: 4, er: 0 }, posG: { P: 1 }, stints: [["BS1", "NA", 1]], team: "BS1", careerG162: 1 }),
  ]);
}
/** As a file would have them: nothing said of what isn't known. */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe("the player file", () => {
  it("gives back every awkward kind of card", () => {
    const cards = plain(oddOnes());
    for (const parts of [1, 2, 9]) {
      const files = packPlayers(cards, ["1936|PC|zunigan01"], parts), back = readPlayers(files);
      expect(back.cards).toEqual(cards);
      expect(back.careers).toEqual([{ person: "brookal01", from: 1997, negro: false }, { person: "zunigan01", from: 1938, negro: true }, { person: "x-9", from: 2021, negro: false }, { person: "zzold01", from: 1875, negro: false }]);
      expect(back.stray).toEqual(["1936|PC|zunigan01"]);
    }
    // Nobody is split between two parts.
    expect(packPlayers(cards, [], 9).length).toBe(1 + 4);
  });

  it("makes a Peak League's cards from each man's best season, with every club of his career", () => {
    const peak = peakOf(oddOnes(), ["1936|PC|zunigan01"]);
    expect(peak.map((c) => c.id)).toEqual(["brookal01-1999", "zunigan01-1938", "x-9-2021", "zzold01-1875"]);
    expect(peak[0]!.clubs).toEqual([[1997, "BOS"], [1999, "BOS"]]);
    expect(peak[1]!.clubs!.map(([y, t]) => `${y} ${t}`)).toEqual(["1936 PC", "1938 CAG", "1938 HG"]);
  });
});

const dir = buildDir();
describe.skipIf(!dir)("the whole player file", () => {
  const ctxOf = () => {
    const p = JSON.parse(readFileSync(join(dir!, "packs", "2019.json"), "utf8")).leagues.AL;
    return { ctx: { rates: p.rates, pitRates: p.pitRates, pitcherBatRates: p.pitcherBatRates, roePerBipOut: p.roePerBipOut, wpPbBkPerPA: p.wpPbBkPerPA, sbPerPA: p.sbPerPA, gidpPerPA: p.gidpPerPA, startOuts: p.startOuts, reliefOutsPerApp: p.reliefOutsPerApp, bfPerOut: p.bfPerOut }, rpg: p.rPerG as number };
  };
  const was = dir ? built("season_pool") : [], cards = dir ? shipped(built("season_pool")) : [];

  it("gives back every card, to the last figure, in the game's order", () => {
    const files = packPlayers(cards), back = readPlayers(files).cards;
    expect(files.length).toBe(41);
    expect(back.length).toBe(cards.length);
    expect(cards.findIndex((c, i) => !isDeepStrictEqual(c, back[i]))).toBe(-1);
  });

  it("keeps what the build knows: counts and labels as they are, rates within half a hundredth of the league's", () => {
    let worst = 0;
    was.forEach((a, i) => {
      const b = cards[i]!, off: string[] = [], near = (k: string, x: number | undefined, y: number | undefined, by: number) => { if ((x === undefined) !== (y === undefined) || Math.abs((x ?? 0) - (y ?? 0)) > by) off.push(k); };
      for (const k of ["id", "person", "name", "year", "pos", "lg", "bats", "throws", "team", "twoWay", "age", "ovr", "pa", "spot"] as const) if (a[k] !== b[k]) off.push(k);
      if (!isDeepStrictEqual([a.stints, a.posG, a.bio, a.def, a.fld], [b.stints, b.posG, b.bio, b.def, b.fld])) off.push("stints, games, bio or glove");
      near("salary", a.salary, b.salary, 0.0051); near("war", a.war, b.war, 0.00051); near("ip", a.ip, b.ip, 0.035); near("avg", a.line?.avg ?? (a.line && 0), b.line?.avg, 0.0015); near("fip", a.pline?.fip, b.pline?.fip, 0.0051); near("era", a.pline?.era, b.pline?.era, 0.0051);
      for (const k of ["ab", "h", "hr", "bb", "so", "sb", "g", "cs", "hbp", "sf", "gidp", "opsPlus"] as const) if (a.line?.[k] !== b.line?.[k]) off.push(k);
      for (const k of ["w", "l", "sv", "so", "cg", "sho", "er", "bf", "eraPlus"] as const) if (a.pline?.[k] !== b.pline?.[k]) off.push(k);
      for (const side of ["bat", "pit"] as const) {
        const x = a[side], y = b[side];
        if (!x !== !y || (x && !isDeepStrictEqual(x.ratings, y!.ratings)) || (y && Math.abs(y.rates.reduce((s, r) => s + r, 0) - 1) > 1e-6)) off.push(side);
        for (let k = 0; x && y && k < 7; k++) worst = Math.max(worst, Math.abs(y.rates[k]! - x.rates[k]!) / (Math.max(x.base[k]!, 1e-4) * 0.005 + 1e-9));
      }
      if (off.length) expect(`${a.id}: ${off.join(", ")}`).toBe("");
    });
    expect(worst).toBeLessThanOrEqual(1.01);
  });

  it("prices the same: a card costs what it would with every figure of the build", () => {
    const { ctx, rpg } = ctxOf();
    const opts = { runsPerGame: rpg, teams: 12, curve: [0.5, 3.6, 0.03] as [number, number, number], usage: { cap: 1.25, games: 162, rotation: 5 } };
    const a = repriceForSim(was, ctx, opts), b = repriceForSim(cards, ctx, opts), off = a.map((c, i) => Math.abs(c.salary - b[i]!.salary));
    expect(off.reduce((t, x) => t + x, 0) / off.length).toBeLessThan(0.05);
    expect(Math.max(...off.slice(0, 50_000), ...off.slice(50_000, 100_000), ...off.slice(100_000))).toBeLessThan(0.6);
  });

  it("has every Peak card the build has, and every club it answers to", () => {
    const peak = built("prime_pool"), stray = strayOf(cards, peak), mine = peakOf(cards, stray);
    expect(stray.length).toBeGreaterThan(200);
    expect(mine.map((c) => c.id)).toEqual(peak.map((c) => c.id));
    expect(mine.findIndex((c, i) => !isDeepStrictEqual(c.clubs, peak[i]!.clubs))).toBe(-1);
  });
});
