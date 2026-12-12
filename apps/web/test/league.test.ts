import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hitterProfile, TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { table } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { canStart, cpuBuild, fillClub, newLeague, setSlot, simPostAll, simulate, startSeason } from "../src/game/league.js";
import { analyze, races } from "../src/game/analytics.js";
import { awards } from "../src/game/stats.js";
import { environment, isLegal, leaguePool, legality, rosterShape, slotsFor } from "../src/game/rules.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("a Standard league on one device, start to champion", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("creates, builds, plays and crowns a champion; rivals may share a player", () => {
    const settings = fromPreset("standard", "Test League");
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "t1" });
    expect(save.clubs).toHaveLength(12);
    expect(save.clubs.filter((c) => c.human)).toHaveLength(1);
    const env = environment(settings, data.envs);
    const pool = leaguePool(data.season, settings, env, data.teams, data.spread);
    expect(pool.cards.length).toBeGreaterThan(80000);
    // Era translation (D-098): 1943 Josh Gibson is a legend in a modern league, not a 100-homer cartoon.
    const gibson = pool.cards.find((c) => c.name === "Josh Gibson" && c.year === 1943)!;
    const p = hitterProfile(gibson)!;
    expect(p.hr600).toBeGreaterThan(45);
    expect(p.hr600).toBeLessThan(90);
    save = cpuBuild(save, pool, data.teams);
    const slots = slotsFor(settings);
    // MLB's 26-man roster (D-100): 13 position players (9 starters with the DH, 4 on the bench) and 13 pitchers.
    expect(slots).toHaveLength(26);
    expect(slots.filter((s) => s.group === "rotation" || s.group === "bullpen" || s.group === "closer")).toHaveLength(13);
    expect(rosterShape({ ...settings, rules: { ...settings.rules, dh: false } })).toEqual({ bench: 5, rotation: 5, bullpen: 8 });
    for (let i = 1; i < 12; i++) expect(Object.keys(save.clubs[i]!.slots).length, save.clubs[i]!.name).toBe(26);
    // The person picks the most valuable card in the pool; a CPU club may have him too.
    const star = pool.search({ role: "hitter", positions: ["RF"] }, "war", 1).cards[0]!;
    save = setSlot(save, 0, "RF", star.id);
    expect(legality(save, 0, pool).find((c) => c.label.startsWith("Roster"))!.ok).toBe(false);
    expect(canStart(save, pool).ok).toBe(false);
    // Fill the rest; the club stays legal.
    const { club } = fillClub(save, 0, pool, data.teams, { styles: [{ id: "balanced" }] });
    save = { ...save, clubs: [club, ...save.clubs.slice(1)] };
    expect(save.clubs[0]!.slots.RF).toBe(star.id);
    const issues = legality(save, 0, pool).filter((c) => !c.ok && c.hard);
    expect(issues, JSON.stringify(issues)).toEqual([]);
    for (let i = 0; i < 12; i++) expect(isLegal(save, i, pool), `${save.clubs[i]!.name}: ${JSON.stringify(legality(save, i, pool).filter((c) => !c.ok))}`).toBe(true);
    save = startSeason(save, pool, data);
    expect(save.phase).toBe("season");
    let r = simulate(save, pool, data, 7);
    save = r.save;
    expect(r.games.length).toBeGreaterThan(30);
    expect(r.games.some((g) => g.pbp)).toBe(true);
    r = simulate(save, pool, data, Infinity);
    save = r.save;
    expect(save.phase).toBe("post");
    const t = table(save.season!);
    expect(t.reduce((s, x) => s + x.w + x.l + x.t, 0)).toBe(12 * 162);
    const rpg = t.reduce((s, x) => s + x.rs, 0) / (12 * 162);
    expect(rpg).toBeGreaterThan(3.5);
    expect(rpg).toBeLessThan(7);
    // The same player-season on two clubs keeps two stat lines.
    const shared = save.clubs.slice(1).find((c) => Object.values(c.slots).includes(star.id));
    if (shared) {
      expect(save.season!.bat[`${star.id}@c0`]!.G).toBeGreaterThan(100);
      expect(save.season!.bat[`${star.id}@${shared.id}`]!.G).toBeGreaterThan(100);
    }
    // Our own analytics (D-100) add up: batting runs net to zero before park
    // adjustment, WAR is sized to the league (1,000 per 2,430 games), and the
    // races have sane leaders.
    const a = analyze(save, save.season!, pool);
    expect(a.bat.every((b) => Number.isFinite(b.war) && Number.isFinite(b.wrcPlus))).toBe(true);
    expect(a.pit.every((p) => Number.isFinite(p.war) && Number.isFinite(p.fip))).toBe(true);
    const rawRuns = a.bat.reduce((s, b) => s + b.bat + ((1 + (a.lg.pf.get(b.club) ?? 1)) / 2 - 1) * a.lg.runsPerPa * b.t.PA, 0);
    expect(Math.abs(rawRuns)).toBeLessThan(1);
    const war = a.bat.reduce((s, b) => s + b.war, 0) + a.pit.reduce((s, p) => s + p.war, 0);
    const pool1000 = (1000 * a.lg.games) / 2430;
    expect(war / pool1000).toBeGreaterThan(0.8);
    expect(war / pool1000).toBeLessThan(1.2);
    const mvp = races(a)[0]!.rows[0]!;
    expect(mvp.score).toBeGreaterThan(3);
    expect(mvp.score).toBeLessThan(16);
    expect(awards(save, pool).map((x) => x.title)).toContain("Most Valuable Player");
    r = simPostAll(save, pool, data);
    save = r.save;
    expect(save.phase).toBe("done");
    expect(save.post!.champion).toBeGreaterThanOrEqual(0);
    expect(save.news.some((n) => n.text.startsWith("CHAMPIONS!"))).toBe(true);
    // The save is plain JSON.
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
  });

  it("one club per player: the CPU never takes a player who is already on a club", () => {
    const settings = fromPreset("standard", "Test League");
    settings.pool.duplicates = "perLeague";
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "t2" });
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    const star = pool.search({ role: "pitcher", positions: ["SP"] }, "war", 1).cards[0]!;
    save = setSlot(save, 0, "SP1", star.id);
    save = cpuBuild(save, pool, data.teams);
    const people = save.clubs.flatMap((c) => Object.values(c.slots).map((id) => id.slice(0, id.lastIndexOf("-"))));
    expect(new Set(people).size).toBe(people.length);
  });
});
