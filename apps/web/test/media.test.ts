import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, withDefaults } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { standing } from "../src/game/analytics.js";
import { cpuBuild, fillClub, newLeague, simPostAll, simPostDay, simulate, startSeason } from "../src/game/league.js";
import { nextSeason } from "../src/game/history.js";
import { paperName, townOf } from "../src/game/identity.js";
import { aNum, edition, streakOf } from "../src/game/media.js";
import { environment, leaguePool } from "../src/game/rules.js";
import { awards } from "../src/game/stats.js";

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

  it("says where a club stands, in the race and after it (D-200)", () => {
    const race = { playoff: new Set(["a", "b"]), best: "a", progress: 0.9, over: false, out: new Map([["c", 2], ["d", 11.5]]) };
    expect(["a", "b", "c", "d"].map((c) => standing(race, c, 16))).toEqual(["best record", "playoff spot", "in the hunt", "11.5 games out"]);
    expect(standing(race, "d", 130)).toBe("in the hunt");
    expect(["a", "b", "c", "d"].map((c) => standing({ ...race, over: true }, c, 0))).toEqual(["best record", "made the playoffs", "missed the playoffs", "missed the playoffs"]);
    // No playoffs: how far back of the pennant.
    expect(standing({ ...race, playoff: new Set(), over: true }, "c", 0)).toBe("2 games back");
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
    // Every club's paper has its own name (D-202), not six Heralds, and keeps it.
    const plates = save.clubs.map((c) => paperName(save, c).replace(`The ${townOf(c)} `, ""));
    expect(new Set(plates).size).toBe(6);
    expect(paperName({ ...save, clubs: [...save.clubs, { ...save.clubs[0]!, id: "new" }] }, save.clubs[2]!)).toBe(paperName(save, save.clubs[2]!));

    save = startSeason(save, pool, data);
    // The first week (D-204): camp is over, so nobody's paper waits for the opener, and two clubs that never met aren't "0-0 against them".
    save = simulate(save, pool, data, 2).save;
    const week1 = edition(save, pool), papers = week1.stories.filter((s) => s.section === "local").map((s) => s.head);
    for (const h of papers) expect(h).not.toMatch(/camp|opener|[Ss]pring|waits to meet|waits for the|Bags packed/);
    expect(new Set(papers).size).toBe(6);
    for (const s of week1.stories.filter((x) => x.section === "rivals")) expect(`${s.head} ${s.deck}`).not.toMatch(/0-0|, .+ 0, .+ 0\./);
    save = simulate(save, pool, data, 28).save;
    const paper = edition(save, pool);
    // The same save always prints the same paper.
    expect(edition(save, pool)).toEqual(paper);
    const front = paper.stories.find((s) => s.section === "front")!;
    const leader = save.clubs.find((c) => c.id === front.clubs[0]);
    expect(leader).toBeDefined();
    expect(front.head).toContain(leader!.name);
    // One story for every race, with who is chasing, and nothing on the wire that the front page already says (D-205).
    const lead = paper.stories.filter((s) => s.id.startsWith("race-")), led = paper.stories.find((s) => s.id === "big");
    expect(lead).toHaveLength(Math.max(1, settings.basics.divisions));
    for (const s of lead) expect(`${s.head}. ${s.deck}`).toMatch(/(lead|up|level|win) .+\d+-\d+/);
    expect(lead.filter((s) => s.section === "front")).toHaveLength(led ? 0 : 1);
    if (led) expect(paper.stories.some((s) => s.section === "wire" && s.head.replace(/\.$/, "") === led.head)).toBe(false);
    const stars = paper.stories.filter((s) => s.section === "stars");
    expect(stars.some((s) => s.id === "mvp")).toBe(true);
    expect(stars.some((s) => s.id === "leaders" && /HR: .+, \d+/.test(s.deck ?? ""))).toBe(true);
    for (const s of paper.stories) {
      expect(s.head).not.toMatch(/undefined|NaN|(^|\s)\?(\s|,|$)/);
      expect(s.deck ?? "").not.toMatch(/undefined|NaN/);
    }

    // October: the series lead the paper, the clubs that missed it are done, and nobody is "still in it" (D-200).
    save = simulate(save, pool, data, 999).save;
    expect(save.phase).toBe("post");
    // What the wire said was settled turned out so (D-205).
    const inIt = new Set(save.post!.seeds.map((i) => save.clubs[i]!.name)), lines = save.news.map((x) => x.text);
    const clinched = lines.flatMap((t) => t.match(/^The (.+) clinch /)?.[1] ?? []), out = lines.flatMap((t) => t.match(/^The (.+) are out of the race /)?.[1] ?? []);
    for (const c of clinched) expect([...inIt]).toContain(c);
    for (const c of out) expect([...inIt]).not.toContain(c);
    expect(clinched.length + out.length).toBeGreaterThan(0);
    const front1 = edition(save, pool).stories.find((s) => s.section === "front")!;
    expect(front1.deck).toMatch(/^No\. 4 .+ at No\. 1 .+; No\. 3 .+ at No\. 2 .+\. Best of 7\.$/);
    expect(awards(save, pool).map((a) => a.why).join(" ")).not.toMatch(/in the hunt|games out|playoff spot/);
    save = simPostDay(save, pool, data).save;
    const oct = edition(save, pool), said = oct.stories.filter((s) => s.section === "front" || s.section === "october");
    expect(oct.dateline).toBe("Season 1 · Semifinal");
    expect(said).toHaveLength(2);
    for (const s of said) { expect(s.head).toMatch(/^.+ \d+, .+ \d+$/); expect(s.deck).toMatch(/The .+ lead the semifinal, 1-0\. Game 2 is at .+\.$/); }
    expect(oct.stories.some((s) => s.section === "race")).toBe(false);
    save = simPostAll(save, pool, data).save;
    // Every playoff game is on the wire, with where its series stood; a series' last game is followed by who won it (D-205).
    const day0 = Math.min(...save.post!.state.games.map((x) => x.day)), told = save.news.filter((x) => x.day >= day0);
    expect(told.filter((x) => x.kind === "game" && x.clubs.length === 2)).toHaveLength(save.post!.state.games.length);
    expect(told.filter((x) => / win the (semifinal|championship series) over the .+, 4-\d\.$/.test(x.text))).toHaveLength(save.post!.series.length);
    expect(told[0]!.text).toMatch(/^CHAMPIONS!/);
    const last = edition(save, pool), champ = save.clubs[save.post!.champion!]!;
    expect(last.stories[0]!.head).toBe(`${champ.name.toUpperCase()} WIN IT ALL`);
    expect(last.stories[0]!.deck).toMatch(/They beat the .+ 4-\d and the .+ 4-\d to take season 1 of Paper League\.$/);
    expect(last.stories.filter((s) => s.section === "october")).toHaveLength(3);
    for (const s of [...oct.stories, ...last.stories]) expect(`${s.head} ${s.deck ?? ""}`).not.toMatch(/undefined|NaN|\{|still in it/);
    // The next spring (D-201, D-202): the wire says what happened that day a year ago, and last year's own lines are gone from it.
    const next = nextSeason(save, pool, { rebuildCpu: false }), wire = edition(next, pool).stories.filter((s) => s.section === "wire");
    expect(wire[0]!.head).toMatch(/^On Opening Day in season 1: .{15,}/);
    expect(wire[1]!.head).toMatch(/^Season 2 of Paper League is open for building/);
    // No day before Opening Day: the page prints "Spring" (D-207).
    expect(wire.every((s) => s.day === undefined)).toBe(true);
    expect(paper.stories.some((s) => s.section === "wire" && (s.day ?? 0) > 0)).toBe(true);
    if (process.env.PAPER_PROBE) writeFileSync(`${process.env.PAPER_PROBE}.oct`, [oct, last].map((e) => e.stories.filter((s) => s.section !== "wire").map((s) => `[${s.section}] ${s.byline ? `${s.byline}: ` : ""}${s.head}${s.deck ? ` | ${s.deck}` : ""}`).join("\n")).join("\n\n"));
    if (process.env.PAPER_PROBE) writeFileSync(process.env.PAPER_PROBE, paper.stories.filter((s) => s.section !== "wire").map((s) => `[${s.section}] ${s.head}${s.deck ? ` | ${s.deck}` : ""}`).join("\n"));
  });
});
