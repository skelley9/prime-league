/** Any two real clubs, one game or a best of seven, and a link that plays the same one (D-208). */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex, type TeamSeason } from "@prime/draft";
import { buildDir, loadSpread, loadTeams } from "@prime/draft/node";
import { loadParkCatalog } from "@prime/parks/node";
import { cardIdOf } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { again, begin, billing, canPlay, clubAt, clubKey, colors, DREAMS, fixture, honors, lineups, matchOf, nick, placeOf, play, readMatch, scoreboard, shortName, starters, surprise, tonight, wins, writeMatch, type Match } from "../src/game/exhibition.js";
import { PENNANTS } from "../src/game/model.js";

const team = (year: number, id: string, name: string, over: Partial<TeamSeason> = {}) => ({ year, id, lg: "AL", name, franch: id, won: { div: false, wc: false, pennant: false, ws: false }, players: 25, w: 90, l: 64, ...over }) as TeamSeason;

describe("the exhibition on paper (D-208)", () => {
  it("writes a match into a link and reads it back, and nothing else", () => {
    const ms: Match[] = [
      { away: "1998NYA", home: "1927NYA", seed: "k3f9x2", bestOf: 1 }, { away: "2004BOS", home: "2004NYA", seed: "a", bestOf: 7 },
      { away: "1943HG", home: "1942KCM", seed: "d20", bestOf: 1, arms: [0, 1] }, { away: "1969NYN", home: "1969BAL", seed: "zz9", bestOf: 7, arms: [1, 3] },
    ];
    expect(ms.map(writeMatch)).toEqual(["1998NYA.1927NYA.k3f9x2", "2004BOS.2004NYA.a.7", "1943HG.1942KCM.d20.1.0-1", "1969NYN.1969BAL.zz9.7.1-3"]);
    expect(ms.map((m) => readMatch(writeMatch(m)))).toEqual(ms);
    for (const bad of ["", "rubbish", "1998NYA.1927NYA", "1998NYA.1998NYA.x1", "1998NYA.1927NYA.<b>", "1998NYA.1927NYA.x1.5", "98NYA.1927NYA.x1", "1998NYA.1927NYA.x1.7.1"]) expect(readMatch(bad), bad).toBeNull();
  });

  it("calls a club what people do", () => {
    const names = [team(1927, "NYA", "New York Yankees"), team(2004, "BOS", "Boston Red Sox"), team(1911, "CAG", "Chicago American Giants"), team(1905, "CX", "Cuban X Giants"), team(1884, "PRO", "Providence Grays")];
    expect(names.map((t) => [shortName(t), placeOf(t)])).toEqual([["1927 Yankees", "New York"], ["2004 Red Sox", "Boston"], ["1911 American Giants", "Chicago"], ["1905 Cuban X Giants", ""], ["1884 Grays", "Providence"]]);
    expect(nick(names[1]!)).toBe("Red Sox");
    const won = (over: Partial<TeamSeason["won"]>, more: Partial<TeamSeason> = {}) => honors(team(1950, "X", "X", { won: { div: false, wc: false, pennant: false, ws: false, ...over }, ...more }));
    expect([won({ ws: true, pennant: true }), won({ ws: true }, { lg: "NAL" }), won({ pennant: true }), won({}, { rank: 2 }), won({}, { rank: 12 }), won({})]).toEqual(["Won the World Series", "Won the Negro World Series", "Won the pennant", "Finished 2nd", "Finished 12th", ""]);
  });

  it("tells the two clubs apart on the scoreboard and on the field", () => {
    const y27 = team(1927, "NYA", "New York Yankees", { br: "NYY" }), y98 = team(1998, "NYA", "New York Yankees", { br: "NYY" }), red = team(2004, "BOS", "Boston Red Sox");
    expect([scoreboard(y98, y27), scoreboard(red, y27), scoreboard(team(1898, "NYA", "New York Yankees", { br: "NYY" }), y98)]).toEqual([["'98", "'27"], ["BOS", "NYY"], ["VIS", "HOM"]]);
    const ids = ["NYA", "BOS", "CHN", "CIN", "HG", "KCM", "BRO", "PHA", "DET", "SLN", "OAK", "ATL", "PRO", "CL4"], rgb = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
    for (const a of ids) for (const h of ids) {
      const [x, y] = colors(team(1950, a, a), team(1960, h, h)).map((i) => rgb(PENNANTS[i]![0]));
      expect(Math.hypot(...x!.map((v, i) => v - y![i]!)), `${a} at ${h}`).toBeGreaterThanOrEqual(110);
    }
  });

  it("has one game for everybody each day, and a new one the next", () => {
    const at = (d: number, h: number) => tonight(new Date(2027, 0, d, h));
    expect(at(2, 1)).toEqual(at(2, 23));
    expect(new Set(Array.from({ length: DREAMS.length }, (_, d) => at(d + 1, 12).dream.title)).size).toBe(DREAMS.length);
    expect(at(2, 9).match.seed).not.toBe(at(3, 9).match.seed);
  });
});

const dir = buildDir();
function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(loadTeams(dir!)), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("the exhibition on the field (D-208)", () => {
  const data = dir ? gameData() : ({} as GameData);
  const pair = (a: string, h: string) => fixture(data, clubAt(data.teams, a)!, clubAt(data.teams, h)!);
  /** A whole game's story, to compare two of them. */
  const story = (x: ReturnType<typeof play>) => JSON.stringify([x.game!.box, x.game!.pbp]);

  it("plays every dream game with each club's own men, and the poster tells the truth", () => {
    for (const d of DREAMS) {
      const A = clubAt(data.teams, d.away)!, H = clubAt(data.teams, d.home)!;
      expect(d.names, d.title).toEqual([shortName(A), shortName(H)]);
      const f = pair(d.away, d.home), m = matchOf(d, "k1"), g = play(begin(f, m, data), f, data).game!, nine = lineups(f, m, data)!;
      expect(g.box.away.runs, d.title).not.toBe(g.box.home.runs);
      for (const [i, t] of [A, H].entries()) {
        const side = [g.box.away, g.box.home][i]!, men = [...side.batting, ...side.pitching].map((b) => f.pool.byId.get(cardIdOf(b.id))!);
        expect(men.filter((c) => !(c.year === t.year && c.stints.some(([x]) => x === t.id))).map((c) => c.name), `${d.title}: ${shortName(t)}`).toEqual([]);
        expect(nine[i]!.order.map((x) => x.pos).filter((p) => p !== 10).sort((a, b) => a - b), `${d.title}: ${shortName(t)}`).toEqual(f.save.settings.rules.dh ? [2, 3, 4, 5, 6, 7, 8, 9] : [1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(nine[i]!.arm, d.title).toBe(starters(f, i as 0 | 1)[m.arms?.[i] ?? 0]);
        // Who the poster says starts is who started.
        expect(cardIdOf(side.pitching[0]!.id)).toBe(nine[i]!.arm.id);
      }
    }
  });

  it("says nothing on a dream game's card that isn't so", () => {
    const t = (k: string) => clubAt(data.teams, k)!, wl = (k: string) => `${t(k).w}-${t(k).l}`;
    expect(["2001SEA", "1906CHN", "1929KCM", "1929PHA", "2024CHA", "1962NYN", "1954CLE", "1969BAL", "1899CL4"].map(wl)).toEqual(["116-46", "116-36", "62-17", "104-46", "41-121", "40-120", "111-43", "109-53", "20-134"]);
    expect(["1998NYA", "1927NYA", "1935DET", "1968DET", "2004BOS", "1972OAK", "1973OAK", "1974OAK", "1975CIN", "1976CIN", "1986NYN", "1954NY1", "1969NYN"].filter((k) => !t(k).won.ws)).toEqual([]);
    expect(["2001SEA", "1906CHN", "1954CLE", "1969BAL", "1986BOS", "1968SLN"].filter((k) => t(k).won.ws)).toEqual([]);
    expect(t("1935PC").won.pennant).toBe(true);
    expect(Math.max(...data.teams.teams.map((x) => x.w ?? 0))).toBe(116);
    const man = (name: string, year: number, k: string) => data.season.find((c) => c.name === name && c.year === year && c.stints.some(([x]) => x === k.slice(4)))!;
    expect([man("Old Hoss Radbourn", 1884, "1884PRO").pline!.w, man("Shohei Ohtani", 2024, "2024LAN").line!.hr, man("Denny McLain", 1968, "1968DET").pline!.w]).toEqual([60, 54, 31]);
    expect(man("Bob Gibson", 1968, "1968SLN").pline!.era!.toFixed(2)).toBe("1.12");
    expect([man("Josh Gibson", 1943, "1943HG"), man("Satchel Paige", 1942, "1942KCM")].every(Boolean)).toBe(true);
  });

  it("plays the same game from the same link, and another with other luck", () => {
    const m = readMatch("1998NYA.1927NYA.k3f9x2")!, one = pair(m.away, m.home), first = play(begin(one, m, data), one, data);
    // Somebody else's device builds the two clubs for itself.
    const two = fixture({ ...data }, clubAt(data.teams, m.away)!, clubAt(data.teams, m.home)!);
    expect(story(play(begin(two, m, data), two, data))).toBe(story(first));
    expect(story(play(begin(one, { ...m, seed: "k3f9x3" }, data), one, data))).not.toBe(story(first));
    // Over and over, for "who's better": different games every time, and the same ones if asked again.
    const many = again(one, m, data, 0, 12);
    expect([new Set(many.map(String)).size > 6, again(one, m, data, 0, 12)]).toEqual([true, many]);
  });

  it("the 1927 Yankees bat in their order, at home, without a DH, and the 1998 club bats theirs", () => {
    const f = pair("1998NYA", "1927NYA"), [away, home] = lineups(f, { away: "1998NYA", home: "1927NYA", seed: "x", bestOf: 1 }, data)!;
    const last = (n: typeof home) => n.order.map((x) => x.card.name.replace(/^.* /, "")).join(" ");
    expect(last(home)).toMatch(/^Combs Koenig Ruth Gehrig Meusel Lazzeri Dugan Collins \S+$/);
    expect(last(away)).toMatch(/^Knoblauch Jeter O'Neill Williams Martinez /);
    expect([f.save.settings.rules.dh, f.save.clubs[1]!.park, f.save.clubs[1]!.real?.mgr, f.save.clubs[0]!.real?.mgr]).toEqual([false, { kind: "real", key: "NYC16-1920", name: "Yankee Stadium" }, "Miller Huggins", "Joe Torre"]);
    expect(billing(home).star.name).toBe("Babe Ruth");
  });

  it("a pitcher somebody picked starts, and is the man on the poster", () => {
    const f = pair("1927NYA", "1986NYN"), arms = starters(f, 1), m: Match = { away: "1927NYA", home: "1986NYN", seed: "x", bestOf: 1, arms: [0, 2] };
    const nine = lineups(f, m, data)!;
    expect(nine[1].arm).toBe(arms[2]);
    expect(billing(nine[1], true).star).toBe(arms[2]);
    expect(play(begin(f, m, data), f, data).game!.box.home.pitching[0]!.id.startsWith(arms[2]!.id)).toBe(true);
  });

  it("a best of seven opens at the home club's park, moves for the middle three, and ends at four", () => {
    const f = pair("2004BOS", "2004NYA"), m: Match = { away: "2004BOS", home: "2004NYA", seed: "s3", bestOf: 7 };
    let s = begin(f, m, data);
    const hosts: string[] = [];
    while (s.phase !== "done") { const r = play(s, f, data); hosts.push(r.game!.summary.home); s = r.save; }
    expect(hosts).toEqual(["c1", "c1", "c0", "c0", "c0", "c1", "c1"].slice(0, hosts.length));
    expect(Math.max(...wins(s))).toBe(4);
    expect(wins(s)[0] + wins(s)[1]).toBe(hosts.length);
  });

  it("any two clubs can play: a hundred drawn from all of history, the shortest rosters first", () => {
    const all = data.teams.teams.filter(canPlay), short = [...all].sort((a, b) => a.players - b.players).slice(0, 30);
    let x = 7;
    const random = () => (x = (x * 48271) % 2147483647) / 2147483647;
    const games: [string, string][] = [...short.map((t): [string, string] => [clubKey(t), "1927NYA"]), ...Array.from({ length: 70 }, (): [string, string] => { const m = surprise(data.teams, random); return [m.away, m.home]; })];
    for (const [a, h] of games) {
      const f = pair(a, h), g = play(begin(f, { away: a, home: h, seed: "q", bestOf: 1 }, data), f, data).game!;
      for (const side of [g.box.away, g.box.home]) {
        // With a DH, the pitchers have no place in the order.
        expect(new Set(side.batting.map((b) => b.slot).filter((x) => x !== undefined)).size, `${a} at ${h}`).toBe(9);
        expect(new Set(side.batting.map((b) => b.id)).size, `${a} at ${h}: a man twice`).toBe(side.batting.length);
      }
    }
  }, 60_000);

  it("the men who made the early clubs are on them (D-208)", () => {
    const f = pair("1883BSN", "1876CHN"), [boston, chicago] = lineups(f, { away: "1883BSN", home: "1876CHN", seed: "x", bestOf: 1 }, data)!;
    expect([boston.arm.name, chicago.arm.name]).toEqual(["Jim Whitney", "Al Spalding"]);
    expect(chicago.arm.pline!.gs).toBe(60);
    expect(starters(f, 1).length).toBe(1);
    expect(f.save.clubs[1]!.park).toEqual({ kind: "neutral", name: "23rd Street Grounds" });
  });
});
