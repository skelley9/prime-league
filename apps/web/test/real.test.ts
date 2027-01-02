import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread, loadTeams } from "@prime/draft/node";
import { change, fromPreset, validate } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { table } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { canStart, cpuBuild, fillClub, newLeague, simulate, startSeason } from "../src/game/league.js";
import { applyReal, findLeague, realLeagues, seatReal } from "../src/game/real.js";
import { cardLabel, environment, leaguePool, slotsFor, yearTag } from "../src/game/rules.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(loadTeams(dir!)), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("real leagues (D-161)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("lists real league-seasons and sizes a league to one", () => {
    const all = realLeagues(data.teams);
    expect(all.length).toBeGreaterThan(300);
    const al27 = findLeague(data.teams, 1927, "AL")!;
    expect(al27.teams).toHaveLength(8);
    expect(al27.games).toBe(154);
    expect(al27.teams[0]!.id).toBe("NYA");
    const s = applyReal({ ...fromPreset("realseason", "x"), real: { mode: "join", year: 1927, lg: "AL", team: "" } }, data.teams);
    expect(s.basics.teams).toBe(8);
    expect(s.season.games).toBe(154);
    expect(s.rules.dh).toBe(false);
    expect(s.rules).toMatchObject({ environment: "season", environmentYear: 1927, environmentLeague: "AL" });
    // Every real league plays in its own scoring (D-201), and 2020's National League had the DH.
    const of = (year: number, lg: string) => applyReal({ ...fromPreset("realseason", "x"), real: { mode: "join", year, lg, team: "" } }, data.teams).rules;
    expect(of(1943, "NN2")).toMatchObject({ environmentYear: 1943, environmentLeague: "NN2", dh: false });
    expect([of(2019, "NL").dh, of(2020, "NL").dh, of(2021, "NL").dh]).toEqual([false, true, false]);
    expect(s.playoffs.teams).toBe(0);
    expect(s.real.team).toBe("BOS"); // last place: the club you replace by default
  });

  it("a real league keeps its players whatever the pool's years and leagues say (D-199)", () => {
    const base = applyReal({ ...fromPreset("realseason", "Old timers"), real: { mode: "join", year: 1993, lg: "NL", team: "" } }, data.teams);
    const settings = { ...base, pool: { ...base.pool, yearTo: 1880, includeMlb: false } };
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    const save = cpuBuild(newLeague({ settings, presetId: "realseason", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "real-old" }), pool, data.teams);
    for (const [i, c] of save.clubs.entries()) if (!c.human) expect(Object.keys(c.slots), c.name).toHaveLength(slotsFor(settings, save.clubs[i]).length);
    expect(pool.cards.every((c) => c.year <= 1880 || (c.year === 1993 && c.stints.some(([, lg]) => lg === "NL")))).toBe(true);
  });

  it("keeps the schedule, DH and playoffs a person set on the review step, and seats people in real clubs (D-200)", () => {
    const season = applyReal({ ...fromPreset("realseason", "Shorter"), real: { mode: "join", year: 1927, lg: "AL", team: "" } }, data.teams);
    let mine = change(change(change(season, "season.games", 40), "rules.dh", true), "playoffs.teams", 4);
    expect(validate(mine).filter((i) => i.level === "error")).toEqual([]);
    // Moving to another club, or adding a person, leaves the rest alone; another season starts over with that season's own.
    mine = seatReal({ ...mine, real: { ...mine.real, team: "NYA", more: ["PHA"] } }, data.teams);
    expect([mine.season.games, mine.rules.dh, mine.playoffs.teams, mine.real.team, mine.real.more, mine.basics.teams]).toEqual([40, true, 4, "NYA", ["PHA"], 8]);
    expect(applyReal({ ...mine, real: { ...mine.real, year: 1986, lg: "NL", team: "" } }, data.teams)).toMatchObject({ basics: { teams: 12 }, season: { games: 162 }, playoffs: { teams: 2 }, rules: { dh: false } });
    const save = newLeague({ settings: mine, presetId: "realseason", people: [{ manager: "Me", club: "Harbor City Lamplighters" }, { manager: "Jo", club: "Prairie Junction Owls" }], data, seed: "real-short" });
    expect([save.settings.season.games, save.settings.rules.dh, save.settings.playoffs.teams, save.clubs.length]).toEqual([40, true, 4, 8]);
    // A drafted club takes over the park of the club whose place it takes, until its owner picks another.
    const yankees = save.clubs.find((c) => c.name === "Harbor City Lamplighters")!;
    expect(yankees.park).toMatchObject({ kind: "real", key: "NYC16-1920", name: "Yankee Stadium" });
    // Settings nobody sized to the season are sized when the league is made.
    const raw = newLeague({ settings: { ...fromPreset("realseason", "Raw"), real: { mode: "join", year: 1927, lg: "AL", team: "" } }, presetId: "realseason", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "real-raw" });
    expect([raw.clubs.length, raw.settings.season.games, raw.settings.rules.dh]).toEqual([8, 154, false]);
  });

  it("Manager: run the 1927 Yankees with their real roster against the real league", () => {
    const settings = applyReal({ ...fromPreset("manager", "Murderers"), real: { mode: "manage", year: 1927, lg: "AL", team: "NYA" } }, data.teams);
    let save = newLeague({ settings, presetId: "manager", people: [{ manager: "Me", club: "unused" }], data, seed: "real-1" });
    expect(save.clubs).toHaveLength(8);
    const me = save.clubs.findIndex((c) => c.human);
    expect(save.clubs[me]!.name).toBe("New York Yankees");
    expect(save.clubs.every((c) => c.real)).toBe(true);
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    // Every club carries its own players: Ruth and Gehrig are Yankees, nobody plays for two clubs.
    const names = (i: number) => Object.values(save.clubs[i]!.slots).map((id) => pool.byId.get(id)!);
    const yanks = names(me);
    expect(yanks).toHaveLength(slotsFor(settings, save.clubs[me]).length);
    expect(yanks.some((c) => c.name === "Babe Ruth" && c.year === 1927)).toBe(true);
    expect(yanks.some((c) => c.name === "Lou Gehrig" && c.year === 1927)).toBe(true);
    for (let i = 0; i < 8; i++) {
      const own = names(i).filter((c) => c.year === 1927 && c.stints.some(([t]) => t === save.clubs[i]!.real!.id));
      expect(own.length / names(i).length, save.clubs[i]!.name).toBeGreaterThan(0.7);
    }
    const people = save.clubs.flatMap((_, i) => names(i).map((c) => c.person));
    expect(new Set(people).size).toBe(people.length);
    // Refilling a real club only ever draws on its own roster.
    // The 1927 Yankees carded 25 players: the spot or two they can't fill goes to a minimum-salary replacement, never a star.
    const empty = { ...save, clubs: save.clubs.map((c, i) => (i === me ? { ...c, slots: {} } : c)) };
    const refill = fillClub(empty, me, pool, data.teams, { styles: [{ id: "speed" }], wildness: 1 }).club;
    const outsiders = Object.values(refill.slots).filter((id) => { const c = pool.byId.get(id)!; return !(c.year === 1927 && c.stints.some(([t]) => t === "NYA")); });
    expect(outsiders.length).toBeLessThanOrEqual(2);
    for (const id of outsiders) expect(pool.byId.get(id)!.salary).toBeLessThanOrEqual(settings.economy.minSalary + 1e-9);
    expect(canStart(save, pool).ok).toBe(true);
    // In their own league nobody needs a year after his name (D-208), and the cards everybody shares aren't touched.
    const ruth = yanks.find((c) => c.name === "Babe Ruth")!;
    expect([cardLabel(ruth), yearTag(ruth)]).toEqual(["Babe Ruth", ""]);
    expect(data.season.some((c) => c.native)).toBe(false);
    // History mostly holds: the real standings and the replay agree on who is good. One season is a roll of the dice (r averages .87 here and has come out at .58), so it takes three together.
    const real = save.clubs.map((c) => c.real!.w! / (c.real!.w! + c.real!.l!));
    const sim = save.clubs.map(() => 0);
    for (const seed of [save.seed, "real-1b", "real-1c"]) {
      const t = table(simulate(startSeason({ ...save, seed }, pool, data), pool, data, Infinity).save.season!);
      expect(t.every((r) => r.w + r.l === 154)).toBe(true);
      save.clubs.forEach((c, i) => { const r = t.find((x) => x.club === c.id)!; sim[i]! += r.w / (r.w + r.l) / 3; });
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const ma = mean(real), mb = mean(sim);
    const r = real.reduce((s, x, i) => s + (x - ma) * (sim[i]! - mb), 0) / Math.sqrt(real.reduce((s, x) => s + (x - ma) ** 2, 0) * sim.reduce((s, y) => s + (y - mb) ** 2, 0));
    if (process.env.REAL_PROBE) writeFileSync(process.env.REAL_PROBE, save.clubs.map((c, i) => `${c.name} real ${c.real!.w}-${c.real!.l} sim ${Math.round(sim[i]! * 154)}`).join("\n") + `\nr ${r.toFixed(2)}`);
    expect(r).toBeGreaterThan(0.75);
  }, 120000);

  it("Real Season: a drafted club takes last place's spot under the cap", () => {
    const settings = applyReal({ ...fromPreset("realseason", "Drop-in"), real: { mode: "join", year: 1986, lg: "NL", team: "" } }, data.teams);
    let save = newLeague({ settings, presetId: "realseason", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "real-2" });
    const me = save.clubs.findIndex((c) => c.human);
    expect(save.clubs[me]!.real).toBeUndefined();
    expect(save.clubs[me]!.name).toBe("Harbor City Lamplighters");
    expect(save.clubs.filter((c) => c.real)).toHaveLength(save.clubs.length - 1);
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    expect(Object.keys(save.clubs[me]!.slots)).toHaveLength(0); // yours to build
    save = { ...save, clubs: save.clubs.map((c, i) => (i === me ? fillClub(save, me, pool, data.teams, { seed: "f" }).club : c)) };
    // Here the drafted club's men come from any season, and keep their year; the others' own men go without (D-208).
    const mine = Object.values(save.clubs[me]!.slots).map((id) => pool.byId.get(id)!).filter((c) => c.year !== 1986), theirs = Object.values(save.clubs.find((c) => c.real)!.slots).map((id) => pool.byId.get(id)!);
    expect(mine.length).toBeGreaterThan(10);
    expect(mine.every((c) => cardLabel(c) === `${c.name} ${c.year}`)).toBe(true);
    expect(theirs.filter((c) => c.year === 1986).every((c) => cardLabel(c) === c.name)).toBe(true);
    const pay = Object.values(save.clubs[me]!.slots).reduce((t, id) => t + pool.byId.get(id)!.salary, 0);
    expect(pay).toBeLessThanOrEqual(settings.economy.cap + 1e-6);
    expect(canStart(save, pool).ok).toBe(true);
  }, 120000);
  it("people, CPU or a mix (D-171): several people in one real league, or every club a person", () => {
    // Three managers in the 1927 AL; a duplicate and an unknown club are moved to the next free club.
    const s = applyReal({ ...fromPreset("manager", "Friends"), real: { mode: "manage", year: 1927, lg: "AL", team: "NYA", more: ["PHA", "NYA", "XXX"] } }, data.teams);
    expect(s.real.more).toEqual(["PHA", "WS1", "DET"]);
    const people = ["Ann", "Bo", "Cy", "Di"].map((m) => ({ manager: m, club: "unused" }));
    let save = newLeague({ settings: s, presetId: "manager", people, data, seed: "real-many" });
    const humans = save.clubs.filter((c) => c.human);
    expect(humans.map((c) => [c.manager, c.real!.id])).toEqual([["Ann", "NYA"], ["Bo", "PHA"], ["Cy", "WS1"], ["Di", "DET"]].sort((a, b) => save.clubs.findIndex((c) => c.real!.id === a[1]) - save.clubs.findIndex((c) => c.real!.id === b[1])));
    const pool = leaguePool(data.season, s, environment(s, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    for (const c of save.clubs.filter((x) => x.human)) save = { ...save, clubs: save.clubs.map((x) => (x.id === c.id ? fillClub(save, save.clubs.indexOf(c), pool, data.teams).club : x)) };
    expect(canStart(save, pool).ok).toBe(true);
    // No CPU at all: a drafted club for every 1927 AL club.
    const all = findLeague(data.teams, 1927, "AL")!.teams.map((t) => t.id);
    const j = applyReal({ ...fromPreset("realseason", "All of us"), real: { mode: "join", year: 1927, lg: "AL", team: all[0]!, more: all.slice(1) } }, data.teams);
    const everyone = newLeague({ settings: j, presetId: "realseason", people: all.map((_, i) => ({ manager: `M${i}`, club: `Club Number ${i + 1}` })), data, seed: "real-all" });
    expect(everyone.clubs.every((c) => c.human && !c.real)).toBe(true);
    expect(new Set(everyone.clubs.map((c) => c.name)).size).toBe(8);
  });
});
