/** Every season since 1871 as a world to play in (D-201): the list a settings page knows, held to the data build, and the build's numbers held to what they should be. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDir, leagueSeasons, type LeagueSeason } from "@prime/draft/node";
import { BIG_LEAGUES, DEFAULTS, hadDh, leagueName, leaguesIn, leagueThatYear } from "@prime/league";
import type { Env } from "../src/data/load.js";

describe("the real leagues, by year (D-201)", () => {
  it("every year since 1871 has a league to play in, and each league its own name", () => {
    for (let y = 1871; y <= 2025; y++) expect(leaguesIn(y).length, String(y)).toBeGreaterThan(0);
    expect(new Set(BIG_LEAGUES.map((l) => l.name)).size).toBe(BIG_LEAGUES.length);
    expect(leaguesIn(1871).map((l) => l.lg)).toEqual(["NA"]);
    expect(leaguesIn(1943).map((l) => l.lg)).toEqual(["AL", "NL", "NN2", "NAL"]);
    expect(leaguesIn(DEFAULTS.rules.environmentYear).some((l) => l.lg === DEFAULTS.rules.environmentLeague)).toBe(true);
    expect([leagueName("NN2"), leagueName("IND"), leagueName("??")]).toEqual(["Negro National League II", "Independent clubs", "??"]);
  });

  it("a year without the league that was picked gives one it had", () => {
    expect([leagueThatYear(1943, "NN2"), leagueThatYear(1960, "NN2"), leagueThatYear(1890, "AL"), leagueThatYear(1872, "NL")]).toEqual(["NN2", "AL", "NL", "NA"]);
  });

  it("knows who had the designated hitter, 2020's National League included", () => {
    expect([[1972, "AL"], [1973, "AL"], [1973, "NL"], [2019, "NL"], [2020, "NL"], [2021, "NL"], [2022, "NL"]].map(([y, l]) => hadDh(y as number, l as string))).toEqual([false, true, false, false, true, false, true]);
  });
});

const dir = buildDir();
describe.skipIf(!dir)("the data build's seasons (D-201)", () => {
  let all: LeagueSeason[], at: (year: number, lg: string) => LeagueSeason;
  beforeAll(() => {
    all = leagueSeasons(dir)!;
    const by = new Map(all.map((x) => [`${x.year}|${x.lg}`, x]));
    at = (year, lg) => by.get(`${year}|${lg}`)!;
  });

  it("has the scoring of every league the settings offer, with the DH where it had one", () => {
    for (let y = 1871; y <= 2025; y++) for (const l of leaguesIn(y)) {
      expect(at(y, l.lg), `${y} ${l.lg}`).toBeDefined();
      expect(at(y, l.lg).dh, `${y} ${l.lg} DH`).toBe(hadDh(y, l.lg));
    }
    // And nothing it has is left out, but for the independent clubs, who never played a league schedule.
    const out = all.filter((x) => !leaguesIn(x.year).some((l) => l.lg === x.lg)).map((x) => x.lg);
    expect(out.filter((lg) => !["IND", "EAS", "WES", "NAC", "INT"].includes(lg))).toEqual([]);
  });

  it("every one is whole: rates that add up, no gaps, and pitchers who hit like pitchers", () => {
    for (const x of all) {
      const c = x.context, who = `${x.year} ${x.lg}`;
      for (const r of [c.rates, c.pitRates!, c.pitcherBatRates!]) {
        expect(r, who).toHaveLength(8);
        expect(r.every((v) => Number.isFinite(v) && v >= 0), who).toBe(true);
        expect(Math.abs(r.reduce((a, b) => a + b, 0) - 1), who).toBeLessThan(1e-4);
      }
      for (const v of [c.roePerBipOut, c.wpPbBkPerPA, c.sbPerPA, c.startOuts, c.reliefOutsPerApp, c.bfPerOut, x.runsPerGame, x.avg]) expect(Number.isFinite(v), who).toBe(true);
      const reach = (r: readonly number[]) => 1 - r[0]! - r[7]!;
      if (x.year >= 1901 && leaguesIn(x.year).some((l) => l.lg === x.lg && ["AL", "NL"].includes(l.lg))) expect(reach(c.pitcherBatRates!), who).toBeLessThan(0.86 * reach(c.rates));
    }
  });

  it("reads like the record book", () => {
    const facts: [number, string, number][] = [[1894, "NL", 0.309], [1908, "NL", 0.239], [1930, "NL", 0.303], [1968, "AL", 0.23], [1987, "AL", 0.265], [2000, "NL", 0.266], [2019, "AL", 0.253]];
    for (const [y, lg, avg] of facts) expect(at(y, lg).avg.toFixed(3), `${y} ${lg}`).toBe(avg.toFixed(3));
    // The fewest runs any league ever scored, and the most since 1900 outside the Negro Leagues.
    const major = all.filter((x) => ["AL", "NL"].includes(x.lg) && x.year >= 1901);
    const low = major.reduce((a, b) => (b.runsPerGame < a.runsPerGame ? b : a)), high = major.reduce((a, b) => (b.runsPerGame > a.runsPerGame ? b : a));
    expect([`${low.year} ${low.lg}`, `${high.year} ${high.lg}`]).toEqual(["1908 NL", "1930 NL"]);
  });

  it("a season with a replay pack has the pack's numbers, so leagues under way keep their prices", () => {
    let n = 0;
    for (const f of readdirSync(join(dir!, "packs")).filter((f) => f.endsWith(".json"))) {
      const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")) as { year: number; leagues: Record<string, Env> };
      for (const [lg, e] of Object.entries(p.leagues)) {
        const c = at(p.year, lg).context, who = `${p.year} ${lg}`;
        n++;
        e.rates.forEach((v, i) => expect(c.rates[i], who).toBeCloseTo(v, 5));
        e.pitRates.forEach((v, i) => expect(c.pitRates![i], who).toBeCloseTo(v, 5));
        // Pitchers' own bats: the pack's, except where the DH left them hardly any.
        if (!e.dh) e.pitcherBatRates.forEach((v, i) => expect(Math.abs(c.pitcherBatRates![i]! - v), who).toBeLessThan(0.002));
        expect(at(p.year, lg).runsPerGame, who).toBeCloseTo(e.rPerG, 3);
        expect(Math.abs(c.startOuts - e.startOuts), who).toBeLessThan(0.002);
      }
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });
});
