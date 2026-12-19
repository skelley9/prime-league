import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath, validate, withDefaults } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { bestAvailable, callUp, cpuOffseason, draftDone, draftView, dynCards, openDynastySeason, pickRookie, runCpuPicks } from "../src/game/dynasty.js";
import { canStart, cpuBuild, fillClub, newLeague, simPostAll, simulate, startSeason } from "../src/game/league.js";
import type { LeagueSave } from "../src/game/model.js";
import { environment, leaguePool, personOf } from "../src/game/rules.js";
import { applyReal } from "../src/game/real.js";
import { migrate } from "../src/game/store.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe("dynasty settings (D-163)", () => {
  it("asks for one club per player and a reserve for the rookie draft", () => {
    const s = fromPreset("dynasty", "D");
    expect(validate(s).filter((i) => i.level === "error")).toEqual([]);
    const bad = withDefaults({ dynasty: { on: true, rookieRounds: 3 }, roster: { reserve: 0 }, pool: { duplicates: "perClub" } });
    const errs = validate(bad).filter((i) => i.level === "error").map((i) => i.path);
    expect(errs).toContain("roster.reserve");
    expect(errs).toContain("pool.duplicates");
  });

  it("brings a version 5 save's dynasty settings up to date", () => {
    const old = { v: 5, clubs: [], settings: { ...fromPreset("standard", "x"), dynasty: { on: true, keepers: 4, keeperRaise: 0.1, agingCards: true } } } as unknown as Record<string, unknown>;
    const s = migrate(old).settings as LeagueSave["settings"] & { dynasty: Record<string, unknown> };
    expect(s.dynasty).toMatchObject({ on: true, keepers: 4, agingCards: true, carry: "all", rookieRounds: 3, prospects: "blend", devRandom: 1 });
    expect(s.dynasty.keeperRaise).toBeUndefined();
  });
});

describe.skipIf(!dir)("a dynasty league across two seasons (D-163)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("carries rosters a year older, retires some, drafts rookies into reserves, and opens season 2", () => {
    const base = fromPreset("dynasty", "Forever League");
    const settings = withDefaults({ basics: { teams: 6 }, season: { games: 30 }, playoffs: { teams: 2, rounds: [3], byes: 0 } }, base);
    let save = newLeague({ settings, presetId: "dynasty", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "dyn-1" });
    const me = save.clubs.findIndex((c) => c.human);
    let pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    save = { ...save, clubs: save.clubs.map((c, i) => (i === me ? fillClub(save, me, pool, data.teams, { seed: "me" }).club : c)) };
    expect(canStart(save, pool).ok).toBe(true);
    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, Infinity).save;
    save = simPostAll(save, pool, data).save;
    expect(save.phase).toBe("done");

    const before = new Map(save.clubs.map((c) => [c.id, Object.values(c.slots).map((id) => pool.byId.get(id)!)]));
    let next = openDynastySeason(save, pool, data);
    expect(next.seasonNo).toBe(2);
    expect(next.history).toHaveLength(1);
    // Everyone who didn't retire is the same person a year older, with a grown card of his own.
    const retired = next.dyn!.retired ?? [];
    let gone = 0;
    for (const c of next.clubs) {
      const old = before.get(c.id)!;
      const now = Object.values(c.slots);
      gone += old.length - now.length;
      for (const id of now) {
        expect(id).toMatch(/~2$/);
        const card = next.dyn!.cards.find((x) => x.id === id)!;
        const was = old.find((x) => x.person === personOf(id))!;
        expect(card.age).toBe((was.age ?? 27) + 1);
        expect(card.dyn?.season).toBe(2);
      }
    }
    // Every empty spot is a retirement, and retirements are a minority.
    expect(gone).toBe(retired.length);
    expect(retired.length).toBeLessThan(0.25 * [...before.values()].flat().length);
    if (process.env.DYN_PROBE) console.log(JSON.stringify({ retired: retired.length, of: [...before.values()].flat().length, who: retired.slice(0, 8) }));
    // A rookie draft is set: worst record first, three rounds, more prospects than picks.
    const dr = next.dyn!.draft!;
    expect(dr.order).toHaveLength(3 * 6);
    expect(dr.class.length).toBeGreaterThan(dr.order.length);
    expect(dr.order[0]).toBe(next.history[0]!.standings[5]!.club);
    expect(dr.order[6]).toBe(dr.order[0]);
    for (const id of dr.class) expect(next.dyn!.potential![id]).toBeGreaterThanOrEqual(20);
    expect(canStart(next, pool).ok).toBe(false);

    // The new season's pool holds the grown and generated players, priced for this league.
    pool = leaguePool([...data.season, ...dynCards(next)], settings, environment(settings, data.envs), data.teams, data.spread);
    for (const id of dr.class) expect(pool.byId.get(id)?.salary).toBeGreaterThan(0);
    next = runCpuPicks(next, pool);
    const v = draftView(next)!;
    if (v.at !== null) {
      expect(v.club).toBe(me);
      const best = bestAvailable(next, pool)!;
      next = pickRookie(next, me, best);
      expect(next.clubs[me]!.farm).toContain(best);
      expect(() => pickRookie(next, me, best)).toThrow();
    }
    next = runCpuPicks(next, pool, true);
    expect(draftDone(next)).toBe(true);
    const picked = next.dyn!.draft!.picks.filter((x): x is string => !!x);
    expect(new Set(picked).size).toBe(picked.length);
    for (const c of next.clubs) expect((c.farm ?? []).length).toBeLessThanOrEqual(settings.roster.reserve);

    // A reserve can be called up; CPU clubs fill their holes and get under the cap.
    const mine = next.clubs[me]!;
    const slot = Object.keys(mine.slots).find((k) => k.startsWith("BN") || k.startsWith("RP"))!;
    const up = mine.farm![0]!;
    const after = callUp(next, me, up, slot);
    expect(after.clubs[me]!.slots[slot]).toBe(up);
    expect(after.clubs[me]!.farm).not.toContain(up);
    next = cpuOffseason(next, pool, data.teams);
    next = { ...next, clubs: next.clubs.map((c, i) => (i === me ? fillClub(next, me, pool, data.teams, { seed: "me2" }).club : c)) };
    const ok = canStart(next, pool);
    expect(ok.problems).toEqual([]);
    // Nobody is on two clubs, counting reserves.
    const people = next.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])].map(personOf));
    expect(new Set(people).size).toBe(people.length);
    next = startSeason(next, pool, data);
    next = simulate(next, pool, data, Infinity).save;
    expect(next.phase === "post" || next.phase === "done").toBe(true);
  }, 240000);

  it("runs a real club on: the 1927 Yankees a year older, drafting, signing from their league, retirements gone for good (D-165)", () => {
    const base = setPath(fromPreset("dynasty", "Yankee Years"), "real.mode", "manage");
    let settings = applyReal({ ...base, real: { ...base.real, mode: "manage", year: 1927, lg: "AL", team: "NYA" } }, data.teams);
    settings = setPath(settings, "season.games", 24);
    expect(validate(settings).filter((i) => i.level === "error")).toEqual([]);
    let save = newLeague({ settings, presetId: "dynasty", people: [{ manager: "Me", club: "unused" }], data, seed: "dyn-real-1" });
    const me = save.clubs.findIndex((c) => c.human);
    expect(save.clubs[me]!.name).toBe("New York Yankees");
    let pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    expect(canStart(save, pool).ok).toBe(true);
    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, Infinity).save;
    if (save.phase === "post") save = simPostAll(save, pool, data).save;
    expect(save.phase).toBe("done");

    let next = openDynastySeason(save, pool, data);
    // The real record was 1927's: season 2 has none to measure against.
    for (const c of next.clubs) { expect(c.real?.year).toBe(1927); expect(c.real?.w).toBeUndefined(); }
    const gone = new Set(next.dyn!.gone ?? []);
    expect(gone.size).toBe((next.dyn!.retired ?? []).length);
    pool = leaguePool([...data.season, ...dynCards(next)], settings, environment(settings, data.envs), data.teams, data.spread);
    // The CPU clubs draft until the person's club is on the clock: a real club run by a person waits for its person.
    next = runCpuPicks(next, pool);
    const v = draftView(next)!;
    if (v.at !== null) expect(v.club).toBe(me);
    next = runCpuPicks(next, pool, true);
    expect(draftDone(next)).toBe(true);
    next = cpuOffseason(next, pool, data.teams);
    next = { ...next, clubs: next.clubs.map((c, i) => (i === me ? fillClub(next, me, pool, data.teams, { seed: "me2" }).club : c)) };
    expect(canStart(next, pool).problems).toEqual([]);
    const held = next.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])]);
    const people = held.map(personOf);
    expect(new Set(people).size).toBe(people.length);
    // Nobody who retired comes back, in any season of his career.
    for (const p of people) expect(gone.has(p)).toBe(false);
    // Holes are filled from the 1927 American League (or the league's prospects), never from another era.
    for (const id of held) {
      const c = pool.byId.get(id)!;
      expect(!!c.dyn || (c.year === 1927 && c.stints.some(([, lg]) => lg === "AL")), `${c.name} ${c.year}`).toBe(true);
    }
    next = startSeason(next, pool, data);
    next = simulate(next, pool, data, Infinity).save;
    expect(next.phase === "post" || next.phase === "done").toBe(true);
  }, 240000);
});
