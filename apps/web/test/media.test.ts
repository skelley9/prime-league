import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, withDefaults } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { cpuBuild, fillClub, newLeague, simulate, startSeason } from "../src/game/league.js";
import { aNum, edition, streakOf } from "../src/game/media.js";
import { environment, leaguePool } from "../src/game/rules.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe("the league paper (D-164)", () => {
  it("reads a streak off the end of a club's last results", () => {
    expect(streakOf([])).toEqual(["", 0]);
    expect(streakOf(["W", "L", "W", "W", "W"])).toEqual(["W", 3]);
    expect(streakOf(["L", "L"])).toEqual(["L", 2]);
  });

  it("says a number with the right article", () => {
    expect([8, 11, 18, 83, 122, 180, 100, 81].map(aNum)).toEqual(["An 8", "An 11", "An 18", "An 83", "A 122", "A 180", "A 100", "An 81"]);
  });
});

describe.skipIf(!dir)("an edition from a real league", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("writes a spring edition, then a front page, the race, stars and every club's paper from the games", () => {
    const settings = withDefaults({ basics: { teams: 6 }, season: { games: 40 } }, fromPreset("standard", "Paper League"));
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "paper-1" });
    const me = save.clubs.findIndex((c) => c.human);
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    save = { ...save, clubs: save.clubs.map((c, i) => (i === me ? fillClub(save, me, pool, data.teams, { seed: "me" }).club : c)) };

    const spring = edition(save, pool);
    expect(spring.dateline).toBe("Season 1 · Spring");
    expect(spring.stories.find((s) => s.section === "front")?.head).toMatch(/spring training|pitchers and catchers/i);
    expect(spring.stories.filter((s) => s.section === "local")).toHaveLength(6);

    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, 30).save;
    const paper = edition(save, pool);
    // The same save always prints the same paper.
    expect(edition(save, pool)).toEqual(paper);
    const front = paper.stories.find((s) => s.section === "front")!;
    const leader = save.clubs.find((c) => c.id === front.clubs[0]);
    expect(leader).toBeDefined();
    expect(front.head).toContain(leader!.name);
    const stars = paper.stories.filter((s) => s.section === "stars");
    expect(stars.some((s) => s.id === "mvp")).toBe(true);
    expect(stars.some((s) => s.id === "leaders" && /HR: .+, \d+/.test(s.deck ?? ""))).toBe(true);
    for (const s of paper.stories) {
      expect(s.head).not.toMatch(/undefined|NaN|(^|\s)\?(\s|,|$)/);
      expect(s.deck ?? "").not.toMatch(/undefined|NaN/);
    }
    if (process.env.PAPER_PROBE) writeFileSync(process.env.PAPER_PROBE, paper.stories.filter((s) => s.section !== "wire").map((s) => `[${s.section}] ${s.head}${s.deck ? ` | ${s.deck}` : ""}`).join("\n"));
  });
});
