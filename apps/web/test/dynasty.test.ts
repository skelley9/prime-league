import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { talentOf, TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath, validate, withDefaults } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { bestAvailable, callUp, cpuOffseason, createWorld, draftDone, draftView, dynCards, FREE_AGENTS_PER_CLUB, openDynastySeason, pickRookie, runCpuPicks, scoutPick, WORLD_PER_CLUB } from "../src/game/dynasty.js";
import { canStart, cpuBuild, fillClub, newLeague, simPostAll, simulate, startSeason } from "../src/game/league.js";
import type { LeagueSave } from "../src/game/model.js";
import { environment, inRookieDraft, leaguePool, personOf } from "../src/game/rules.js";
import { isRookie } from "../src/game/analytics.js";
import { openSeason } from "../src/game/opening.js";
import { applyReal } from "../src/game/real.js";
import { migrate } from "../src/game/store.js";
import { formCard } from "../src/game/form.js";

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

  it("brings a version 6 save up to date: its players are real (D-166)", () => {
    const { world: _w, ...dyn } = fromPreset("dynasty", "x").dynasty;
    const old = { v: 6, clubs: [], settings: { ...fromPreset("dynasty", "x"), dynasty: dyn } } as unknown as Record<string, unknown>;
    expect(migrate(old).settings.dynasty.world).toBe("history");
  });

  it("keeps a made-up league off real clubs and Peak cards (D-166)", () => {
    const s = setPath(fromPreset("dynasty", "x"), "dynasty.world", "created");
    expect(validate(s).filter((i) => i.level === "error")).toEqual([]);
    const errs = validate(setPath(setPath(s, "real.mode", "manage"), "pool.mode", "prime")).filter((i) => i.level === "error").map((i) => i.path);
    expect(errs).toContain("real.mode");
    expect(errs).toContain("pool.mode");
  });
});

describe.skipIf(!dir)("a dynasty league across two seasons (D-163)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("carries rosters a year older, retires some, drafts rookies into reserves, and opens season 2", async () => {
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
    // In-season development (D-172): every checkpoint passed, half the year's change showing, and the season played the moved cards.
    const form = save.dyn!.form!;
    expect(form).toMatchObject({ season: 1, step: 4, w: 0.5 });
    const held = save.clubs.flatMap((c) => Object.values(c.slots));
    expect(held.every((id) => form.by[id])).toBe(true);
    expect(save.news.some((x) => /development report/.test(x.text))).toBe(true);
    const mover = held.map((id) => pool.byId.get(id)!).find((c) => c.bat && Math.abs(form.by[c.id]!.war) > 0.2)!;
    expect(formCard(save, mover).war).toBeCloseTo(mover.war + 0.5 * form.by[mover.id]!.war, 2);
    expect(formCard(save, mover).salary).toBe(mover.salary);

    const before = new Map(save.clubs.map((c) => [c.id, Object.values(c.slots).map((id) => pool.byId.get(id)!)]));
    let next = openDynastySeason(save, pool, data);
    expect(next.dyn!.form).toBeUndefined();
    // The winter finishes exactly the change the season started: next season's card is the year's whole delta.
    const raw = data.season.find((c) => c.id === mover.id)!;
    const grown = next.dyn!.cards.find((c) => c.person === mover.person);
    if (grown) {
      const a = talentOf(raw.bat!), b = talentOf(grown.bat!);
      b.forEach((x, i) => expect(x - a[i]!).toBeCloseTo(form.by[mover.id]!.bat![i]!, 2));
    }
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
    // With a friend in the league, leaving my picks to the scouts makes mine and nobody else's (D-191).
    const pal = (me + 1) % next.clubs.length;
    const two = { ...next, clubs: next.clubs.map((c, i) => (i === pal ? { ...c, human: true } : i === me ? { ...c, autoPick: true } : c)) };
    const waits = runCpuPicks(two, pool);
    expect(draftView(waits)!.club).toBe(pal);
    const all = runCpuPicks({ ...waits, clubs: waits.clubs.map((c, i) => (i === pal ? { ...c, autoPick: true } : c)) }, pool);
    expect(draftDone(all)).toBe(true);
    expect(all.clubs[me]!.farm!.length).toBeGreaterThan(0);
    // The scout can make one pick for a friend who is away.
    const once = scoutPick(waits, pool);
    // The day the league set comes with the draft still waiting on that friend (D-209): the scouts make the picks left and finish every club, and the season starts.
    const opened = await openSeason({ ...waits, online: { id: "x", code: "ABC234", owner: "me", version: 1 }, opening: { at: Date.now() - 1000, tz: 0 } }, pool, data, { cities: async () => null });
    expect([opened.why, opened.save.phase, draftDone(opened.save)]).toEqual([undefined, "season", true]);
    expect(once.dyn!.draft!.picks.length).toBe(waits.dyn!.draft!.picks.length + 1);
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
    // People sign first; the CPU clubs do on Opening Day (D-199).
    next = cpuBuild(next, pool, data.teams);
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
    // The 1927 AL runs short of pitchers and catchers as its players retire: made-up journeymen keep a floor (D-167).
    const journeymen = dynCards(next).filter((c) => c.person.startsWith("j2-"));
    expect(journeymen.length).toBeGreaterThan(0);
    expect(journeymen.every((c) => (c.age ?? 0) >= 23 && c.dyn?.gen)).toBe(true);
    expect(next.news.some((x) => x.text.startsWith("FREE AGENTS") && x.text.includes("journeymen"))).toBe(true);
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

  it("plays a made-up league: every player generated, at every age, free agents carried a year older (D-166)", () => {
    const settings = withDefaults({ basics: { teams: 6 }, season: { games: 30 }, playoffs: { teams: 2, rounds: [3], byes: 0 }, dynasty: { world: "created" } }, fromPreset("dynasty", "Nowhere League"));
    expect(validate(settings).filter((i) => i.level === "error")).toEqual([]);
    let save = newLeague({ settings, presetId: "dynasty", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "dyn-made-1" });
    save = createWorld(save, data);
    const world = dynCards(save);
    expect(world).toHaveLength(6 * WORLD_PER_CLUB);
    expect(createWorld(newLeague({ settings, presetId: "dynasty", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "dyn-made-1" }), data).dyn!.cards.map((c) => c.name)).toEqual(world.map((c) => c.name));
    // Every age a real league has, and names of their own.
    const ages = world.map((c) => c.age!);
    expect(Math.min(...ages)).toBeLessThanOrEqual(22);
    expect(Math.max(...ages)).toBeGreaterThanOrEqual(36);
    expect(new Set(world.map((c) => c.name)).size).toBe(world.length);
    expect(world.every((c) => c.dyn?.gen && c.dyn.season === 1 && c.dyn.debut !== undefined && c.dyn.debut <= 1)).toBe(true);
    const pit = world.filter((c) => c.pit).length;
    expect(pit / world.length).toBeGreaterThan(0.4);
    expect(pit / world.length).toBeLessThan(0.6);
    // Veterans have grown into their careers: the best players are mostly in their mid-twenties to early thirties.
    let pool = leaguePool([...data.season, ...dynCards(save)], settings, environment(settings, data.envs), data.teams, data.spread);
    expect(pool.cards).toHaveLength(world.length);
    const top = [...pool.cards].sort((a, b) => b.war - a.war).slice(0, 40);
    const mid = top.filter((c) => c.age! >= 24 && c.age! <= 33).length;
    expect(mid / top.length).toBeGreaterThan(0.6);
    expect(top[0]!.war).toBeGreaterThan(3);
    // Only the youngest are rookies.
    expect(pool.cards.filter(isRookie).every((c) => c.dyn!.debut === 1)).toBe(true);

    save = cpuBuild(save, pool, data.teams);
    const me = save.clubs.findIndex((c) => c.human);
    save = { ...save, clubs: save.clubs.map((c, i) => (i === me ? fillClub(save, me, pool, data.teams, { seed: "me" }).club : c)) };
    expect(canStart(save, pool).problems).toEqual([]);
    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, Infinity).save;
    if (save.phase === "post") save = simPostAll(save, pool, data).save;
    expect(save.phase).toBe("done");

    const heldBefore = new Set(save.clubs.flatMap((c) => Object.values(c.slots)));
    const freeBefore = pool.cards.filter((c) => !heldBefore.has(c.id));
    let next = openDynastySeason(save, pool, data);
    const cards = dynCards(next);
    const free = cards.filter((c) => /^w\d+$/.test(c.person) && !next.clubs.some((k) => [...Object.values(k.slots), ...(k.farm ?? [])].includes(c.id)));
    // The best free agents stay, a year older; the rest leave the game.
    expect(free.length).toBeGreaterThan(0);
    expect(free.length).toBeLessThanOrEqual(6 * FREE_AGENTS_PER_CLUB);
    for (const c of free) {
      expect(c.dyn!.season).toBe(2);
      expect(c.age).toBe(freeBefore.find((x) => x.person === c.person)!.age! + 1);
    }
    // While the rookie draft is open, nobody signs a prospect off the board.
    pool = leaguePool([...data.season, ...cards], settings, environment(settings, data.envs), data.teams, data.spread);
    const board = new Set(inRookieDraft(next));
    expect(board.size).toBeGreaterThan(0);
    next = runCpuPicks(next, pool);
    const open = new Set(inRookieDraft(next));
    next = cpuOffseason(next, pool, data.teams);
    for (const c of next.clubs) for (const id of Object.values(c.slots)) expect(open.has(personOf(id))).toBe(false);
    next = runCpuPicks(next, pool, true);
    expect(draftDone(next)).toBe(true);
    next = { ...next, clubs: next.clubs.map((c, i) => (i === me ? fillClub(next, me, pool, data.teams, { seed: "me2" }).club : c)) };
    // The Start button fills any CPU spot left open while the rookie draft waited on a person (Draft.tsx).
    next = cpuBuild(next, pool, data.teams);
    expect(canStart(next, pool).problems).toEqual([]);
    const held = next.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])]);
    expect(held.every((id) => !!pool.byId.get(id)?.dyn?.gen)).toBe(true);
    expect(new Set(held.map(personOf)).size).toBe(held.length);
    next = startSeason(next, pool, data);
    next = simulate(next, pool, data, Infinity).save;
    expect(next.phase === "post" || next.phase === "done").toBe(true);
  }, 240000);
});
