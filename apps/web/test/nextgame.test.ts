import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { TeamIndex, type Pool } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, withDefaults } from "@prime/league";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { playsAt } from "../src/game/clock.js";
import { applyDepth, cpuBuild, fillClub, newLeague, simPostDay, simulate, startSeason, updateClub } from "../src/game/league.js";
import type { LeagueSave } from "../src/game/model.js";
import { nextGame } from "../src/game/nextgame.js";
import { environment, leaguePool } from "../src/game/rules.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: [], persons: [], spread: loadSpread()! };
}

describe.skipIf(!dir)("the next game (D-199)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);
  const settings = withDefaults({ basics: { teams: 5, divisions: 0 }, season: { games: 40, seriesLength: 3 }, playoffs: { teams: 4, byes: 0, rounds: [3, 5] } }, fromPreset("standard", "Ticket League"));
  let save: LeagueSave, pool: Pool, me: number, id: string;
  // Not in the describe's body: that runs even when the data isn't there and the tests are skipped.
  beforeAll(() => {
    save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "ticket-1" });
    me = save.clubs.findIndex((c) => c.human);
    pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    save = startSeason(updateClub(save, me, { slots: fillClub(save, me, pool, data.teams, { seed: "me" }).club.slots }), pool, data);
    id = save.clubs[me]!.id;
  });

  it("prints the matchup and the pitchers the game is then played with, day after day, playoffs included", () => {
    let played = 0, waited = 0, w = 0, l = 0;
    const foes = new Map<string, [number, number]>();
    while (save.phase === "season") {
      const x = nextGame(save, pool, null)!, before = save.season!.games.length;
      expect([x.met.w, x.met.l], `day ${x.day}`).toEqual(foes.get(x.them.id) ?? [0, 0]);
      save = simulate(save, pool, data, 1).save;
      const g = save.season!.games.slice(before).find((y) => y.home === id || y.away === id);
      // An odd number of clubs: one sits out each day, so some days there's no game and the next one is a day further on.
      if (x.wait > 0) { waited++; expect(g).toBeUndefined(); continue; }
      played++;
      expect([g!.day, g!.home === id, x.home ? g!.away : g!.home]).toEqual([x.day, x.home, x.them.id]);
      expect(x.home ? [g!.sp![1], g!.sp![0]] : g!.sp).toEqual(x.starters.map((s) => s!.who));
      const by = (g!.homeRuns - g!.awayRuns) * (x.home ? 1 : -1), f = foes.get(x.them.id) ?? [0, 0];
      if (by) { f[by > 0 ? 0 : 1]!++; if (by > 0) w++; else l++; }
      foes.set(x.them.id, f);
    }
    expect(played).toBe(40);
    expect(waited).toBeGreaterThan(5);
    let post = 0;
    while (save.phase === "post") {
      const x = nextGame(save, pool, null), before = save.post!.state.games.length;
      save = simPostDay(save, pool, data).save;
      const g = save.post!.state.games.slice(before).find((y) => y.home === id || y.away === id);
      expect(!!g, "a club still playing has a next game, one that's out has none").toBe(!!x);
      if (!x || !g) continue;
      post++;
      expect([g.day, g.home === id, x.home ? g.away : g.home]).toEqual([x.day, x.home, x.them.id]);
      expect(x.home ? [g.sp![1], g.sp![0]] : g.sp).toEqual(x.starters.map((s) => s!.who));
      expect(x.series!.game).toBe(x.met.w + x.met.l + 1);
    }
    expect(nextGame(save, pool, null), "the season is over").toBeNull();
    expect(w + l).toBeGreaterThan(35);
    // The club may miss the playoffs; if it made them, it had games to announce.
    expect(post > 0).toBe(save.post!.seeds.includes(me));
  });

  it("follows a change of rotation, and says nothing to somebody without a club", () => {
    let s: LeagueSave = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "ticket-2" });
    const i = s.clubs.findIndex((c) => c.human);
    s = cpuBuild(s, pool, data.teams);
    s = startSeason(updateClub(s, i, { slots: fillClub(s, i, pool, data.teams, { seed: "me" }).club.slots }), pool, data);
    const c = s.clubs[i]!, ace = c.slots.SP1!, second = c.slots.SP2!;
    expect(nextGame(s, pool, null)!.starters[0]!.card.id).toBe(ace);
    const swapped = applyDepth(updateClub(s, i, { slots: { ...c.slots, SP1: second, SP2: ace } }), i, pool);
    expect(nextGame(swapped, pool, null)!.starters[0]!.card.id).toBe(second);
    // Online, a club is somebody's by account: a visitor has no next game.
    const online = { ...s, online: { id: "x", code: "ABC234", version: 1, owner: "ann" }, clubs: s.clubs.map((y, k) => (k === i ? { ...y, uid: "ann" } : y)) } as LeagueSave;
    expect(nextGame(online, pool, "ann")!.us.id).toBe(c.id);
    expect(nextGame(online, pool, "bo")).toBeNull();
  });

  it("knows when it's played", () => {
    const at = (h: number, d = 5) => Date.UTC(2026, 0, d, h);
    const league = (advance: "scheduled" | "manual") => ({ settings: withDefaults({ season: { advance, simsPerDay: 3, simHours: [9, 15, 21] } }, settings), clock: advance === "scheduled" ? { start: at(0), done: 0, tz: 0 } : undefined });
    expect(playsAt(league("manual"), 0, at(10))).toBeNull();
    expect(playsAt(league("scheduled"), 0, at(10))!.getTime()).toBe(at(15));
    expect(playsAt(league("scheduled"), 1, at(10))!.getTime()).toBe(at(21));
    expect(playsAt(league("scheduled"), 2, at(10))!.getTime()).toBe(at(9, 6));
  });
});
