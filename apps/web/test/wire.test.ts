import { describe, expect, it } from "vitest";
import { Rng, type GameResult, type PbpEvent } from "@prime/engine";
import { fromPreset, nicknameOf } from "@prime/league";
import type { GameSummary, SeasonState } from "@prime/season";
import { seeds } from "../src/game/league.js";
import type { LeagueSave } from "../src/game/model.js";
import { fates, magic, racesOf, settled } from "../src/game/race.js";
import { dayNews, gameNews, postNews, runOf } from "../src/game/wire.js";

/** A season with only what the standings and the races read: clubs in divisions, a schedule, and how many of its games are played. */
function league(rng: Rng, clubs: number, divs: number, teams: number, played: number, games = 18): { save: LeagueSave; st: SeasonState } {
  const ids = Array.from({ length: clubs }, (_, i) => `c${i}`);
  const schedule: { day: number; away: number; home: number }[] = [];
  for (let day = 0; day < games; day++) {
    const order = ids.map((_, i) => ({ i, k: rng.next() })).sort((a, b) => a.k - b.k).map((x) => x.i);
    for (let k = 0; k + 1 < order.length; k += 2) schedule.push({ day, away: order[k]!, home: order[k + 1]! });
  }
  const st = { clubs: ids, schedule, next: 0, games: [], settings: { ties: "headToHead" }, standings: ids.map((club) => ({ club, w: 0, l: 0, t: 0, rs: 0, ra: 0, homeW: 0, homeL: 0, last: [] })) } as unknown as SeasonState;
  const base = fromPreset("standard", "Races");
  const settings = { ...base, basics: { ...base.basics, teams: clubs, divisions: divs }, playoffs: { ...base.playoffs, teams }, season: { ...base.season, games } };
  const save = { id: "r", seed: "r", settings, clubs: ids.map((id) => ({ id, name: `Town ${id}` })), phase: "season", season: st, news: [] } as unknown as LeagueSave;
  // Clubs of uneven strength, so races get settled before the last day.
  const force = ids.map(() => 0.2 + rng.next());
  play(st, played, (a, h) => rng.next() < force[h]! / (force[a]! + force[h]!));
  return { save, st };
}

const pct = (r: { w: number; l: number }) => r.w / Math.max(1, r.w + r.l);

/** Play games on; `homeWins` says who takes each one. */
function play(st: SeasonState, n: number, homeWins: (away: number, home: number) => boolean) {
  for (let k = 0; k < n && st.next < st.schedule.length; k++) {
    const x = st.schedule[st.next++]!, home = homeWins(x.away, x.home), W = st.standings[home ? x.home : x.away]!, L = st.standings[home ? x.away : x.home]!;
    W.w++; L.l++; W.rs += 2; W.ra += 1; L.rs += 1; L.ra += 2;
    st.games.push({ day: x.day, away: st.clubs[x.away]!, home: st.clubs[x.home]!, awayRuns: home ? 1 : 2, homeRuns: home ? 2 : 1, innings: 9, wp: null, lp: null, sv: null, seed: "" } as GameSummary);
  }
}

describe("who has clinched, and who is out (D-205)", () => {
  it("is never proved wrong, however the rest of the season goes", () => {
    const rng = new Rng("races");
    const seen = { won: 0, in: 0, out: 0 };
    const shapes: [number, number, number][] = [[6, 2, 3], [8, 2, 4], [6, 0, 2], [8, 0, 4], [9, 3, 4], [6, 3, 2], [6, 2, 1], [5, 0, 1], [6, 2, 6]];
    for (let n = 0; n < 270; n++) {
      const [clubs, divs, teams] = shapes[n % shapes.length]!;
      const a = league(rng, clubs, divs, teams, 0);
      const { save, st } = league(rng, clubs, divs, teams, Math.floor(a.st.schedule.length * (0.45 + 0.5 * rng.next())));
      const now = fates(save, st), pennant = teams <= 1;
      for (const f of now.values()) seen[f]++;
      for (let t = 0; t < 24; t++) {
        // The worst and the best that can happen to one club at a time, then plain luck.
        const end = structuredClone(st), who = t < clubs * 2 ? Math.floor(t / 2) : -1, wins = t % 2 === 1;
        play(end, Infinity, (away, home) => (who === home ? wins : who === away ? !wins : rng.next() < 0.5));
        const done = { ...save, season: end } as LeagueSave, sd = new Set(seeds(done).map((i) => save.clubs[i]!.id));
        for (const [id, f] of now) {
          const me = end.standings.find((r) => r.club === id)!;
          const mine = racesOf(save).find((x) => x.clubs.includes(id))!.clubs.filter((x) => x !== id).map((x) => end.standings.find((r) => r.club === x)!);
          if (f === "won") expect(mine.every((r) => pct(r) < pct(me)), `${id} won ${clubs}/${divs}/${teams}`).toBe(true);
          if (pennant) { if (f === "out") expect(mine.some((r) => pct(r) > pct(me))).toBe(true); continue; }
          if (f === "in" || (f === "won" && teams >= divs)) expect(sd.has(id), `${id} in ${clubs}/${divs}/${teams}`).toBe(true);
          if (f === "out") expect(sd.has(id), `${id} out ${clubs}/${divs}/${teams}`).toBe(false);
        }
      }
    }
    // It has to say something, too.
    expect(seen.won).toBeGreaterThan(40);
    expect(seen.in).toBeGreaterThan(40);
    expect(seen.out).toBeGreaterThan(80);
  });

  it("counts the magic number down to a clinch, and not one game early", () => {
    const rng = new Rng("magic");
    let checked = 0;
    for (let n = 0; n < 60; n++) {
      const { save, st } = league(rng, 8, 2, 4, 40);
      for (const m of magic(save, st)) {
        // The leader wins out and every other club in its race loses only when it must: that is the rival winning whenever it doesn't play the leader.
        const end = structuredClone(st), L = end.clubs.indexOf(m.club);
        let wins = 0;
        while (end.next < end.schedule.length && wins < m.n) { const x = end.schedule[end.next]!; if (x.home === L || x.away === L) wins++; play(end, 1, (_a, h) => (x.home === L || x.away === L ? h === L : rng.next() < 0.5)); }
        if (wins === m.n) { expect(fates({ ...save, season: end } as LeagueSave, end).get(m.club)).toBe("won"); checked++; }
        // The rival wins every game it has: with one leader win fewer than the number, it can still catch up.
        const rival = st.standings.find((r) => r.club === m.rival)!, top = st.standings.find((r) => r.club === m.club)!;
        const left = st.schedule.slice(st.next).filter((x) => st.clubs[x.home] === m.rival || st.clubs[x.away] === m.rival).length;
        expect(rival.w + left).toBeGreaterThanOrEqual(top.w + m.n - 1);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("marks who won and who got in once the season is over", () => {
    const { save, st } = league(new Rng("over"), 8, 2, 4, Infinity);
    const over = { ...save, phase: "post", post: { seeds: seeds(save) } } as unknown as LeagueSave, marks = settled(over);
    expect([...marks.values()].filter((x) => x === "won")).toHaveLength(2);
    expect([...marks.values()].filter((x) => x === "in")).toHaveLength(2);
    expect(settled({ ...save, phase: "build" } as LeagueSave).size).toBe(0);
    expect(st.next).toBe(st.schedule.length);
  });
});

const LINE = { PA: 4, AB: 4, R: 0, H: 1, "2B": 0, "3B": 0, HR: 0, RBI: 0, BB: 0, SO: 0, HBP: 0 };
type Side = { line: number[]; hits?: number; errors?: number; bat?: Partial<typeof LINE & { id: string }>[]; pit?: { id: string; SO?: number; BB?: number; HBP?: number }[] };
function game(away: Side, home: Side, pbp: Partial<PbpEvent>[] = []): { g: GameSummary; r: GameResult } {
  const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
  const box = (id: string, x: Side) => ({ id, runs: sum(x.line), hits: x.hits ?? 8, errors: x.errors ?? 0, lineScore: x.line, batting: (x.bat ?? []).map((b) => ({ ...LINE, ...b })), pitching: (x.pit ?? [{ id: "p1@" + id }, { id: "p2@" + id }]).map((p) => ({ SO: 5, BB: 1, HBP: 0, ...p })) });
  const innings = Math.max(away.line.length, home.line.length), a = sum(away.line), h = sum(home.line);
  return {
    g: { day: 9, away: "a", home: "b", awayRuns: a, homeRuns: h, innings, wp: null, lp: null, sv: null, seed: "" } as GameSummary,
    r: { away: box("a", away), home: box("b", home), innings, winner: a > h ? "away" : "home", pbp: pbp as PbpEvent[] } as unknown as GameResult,
  };
}
const save = { settings: fromPreset("standard", "Wire"), clubs: [{ id: "a", name: "Silver Lake Anglers" }, { id: "b", name: "Northside Streetcars" }], news: [] } as unknown as LeagueSave;
const who = (id: string) => id.split("@")[0]!;
const nine = (...x: number[]) => [...x, ...Array.from({ length: 9 - x.length }, () => 0)];

describe("what a game puts on the wire (D-205)", () => {
  const told = (x: { g: GameSummary; r: GameResult }) => { const n = gameNews(x.g, x.r, save, who); return [...(n.game ? [n.game.text] : []), ...n.stars.map((y) => y.text)]; };

  it("says how a walk-off ended, who did it and the score", () => {
    const end = (event: string, runs = 1, line = [0, 0, 1, 0, 0, 0, 2, 0, 1]) => told(game({ line: nine(0, 3) }, { line }, [{ event: "HR", batter: "Nobody@b", runs: 2 }, { event, batter: "Gibson@b", runs }, { event: "SUB:PH", batter: "x", runs: 0 }]))[0];
    expect(end("HR")).toBe("Gibson ends it with a home run in the 9th: Streetcars 4, Anglers 3.");
    expect(end("2B")).toBe("Gibson doubles in the winner in the 9th: Streetcars 4, Anglers 3.");
    expect(end("WP")).toBe("A wild pitch ends it in the 9th: Streetcars 4, Anglers 3.");
    expect(end("BB")).toBe("Gibson walks with the bases loaded to end it in the 9th: Streetcars 4, Anglers 3.");
    expect(end("HR", 4, [0, 0, 1, 0, 0, 0, 1, 0, 4])).toBe("Gibson ends it with a grand slam in the 9th: Streetcars 6, Anglers 3.");
    expect(told(game({ line: nine(6) }, { line: [0, 0, 0, 0, 0, 0, 3, 3, 0, 1] }, [{ event: "1B", batter: "Gibson@b", runs: 1 }]))[0]).toBe("Gibson singles in the winner in the 10th: Streetcars 7, Anglers 6, from six down.");
  });

  it("has nothing to say about a plain game", () => {
    expect(told(game({ line: nine(1, 2) }, { line: nine(0, 0, 4, 1) }))).toEqual([]);
    // The home club was already ahead when it came up last: no walk-off.
    expect(told(game({ line: nine(1) }, { line: nine(2) }))).toEqual([]);
  });

  it("tells comebacks, long games and routs in words of their own", () => {
    expect(told(game({ line: nine(0, 7) }, { line: nine(0, 0, 4, 4) }))[0]).toBe("The Northside Streetcars come from seven down to beat the Silver Lake Anglers 8-7.");
    expect(told(game({ line: [...nine(1), 0, 0, 0, 0, 0, 0, 2] }, { line: [...nine(1), 0, 0, 0, 0, 0, 0, 0] }))[0]).toBe("It takes 16 innings: Anglers 3, Streetcars 1.");
    expect(told(game({ line: nine(9, 6) }, { line: nine(1) }))[0]).toMatch(/^The Silver Lake Anglers (pound|bury|flatten|maul) the Northside Streetcars 15-1\.$/);
  });

  it("gives players their days: no-hitters, shutouts, strikeouts, homers, the cycle", () => {
    const quiet: Side = { line: nine(), hits: 0 }, one = (p: object): Side => ({ line: nine(1), pit: [{ id: "Hahn@b", ...p }] });
    expect(told(game(quiet, one({})))).toEqual(["No-hitter! Hahn of the Northside Streetcars holds the Silver Lake Anglers hitless."]);
    expect(told(game(quiet, one({ BB: 0 })))).toEqual(["Perfect game! Hahn of the Northside Streetcars retires every one of the Silver Lake Anglers."]);
    expect(told(game(quiet, { line: nine(1), pit: [{ id: "x" }, { id: "y" }, { id: "z" }] }))).toEqual(["No-hitter! Three Streetcars hold the Silver Lake Anglers hitless."]);
    expect(told(game({ line: nine(), hits: 1 }, one({ SO: 16 })))).toEqual(["Hahn strikes out 16 and shuts out the Silver Lake Anglers on one hit."]);
    const bat = (b: object) => told(game({ line: nine(5), bat: [{ id: "Lou@a", ...b }] }, { line: nine(2) }));
    expect(bat({ H: 4, "2B": 1, "3B": 1, HR: 1 })).toEqual(["Lou hits for the cycle for the Silver Lake Anglers."]);
    expect(bat({ H: 3, HR: 3, RBI: 8 })).toEqual(["Lou hits three home runs and drives in eight for the Silver Lake Anglers."]);
    expect(bat({ H: 5, AB: 6 })).toEqual(["Lou goes 5 for 6 for the Silver Lake Anglers."]);
  });

  it("says where a playoff series stands after every game", () => {
    const x = game({ line: nine(1, 2) }, { line: nine(0, 0, 4, 1) });
    expect(postNews(x.g, x.r, save, who, "The semifinal is tied at 1.")[0]!.text).toBe("Streetcars 5, Anglers 3. The semifinal is tied at 1.");
  });

  it("calls a real club by its whole nickname", () => {
    expect(["Boston Red Sox", "Chicago White Sox", "Toronto Blue Jays", "Baltimore Elite Giants", "St. Louis Cardinals", "Los Angeles Angels of Anaheim", "Cuban Stars of Havana"].map(nicknameOf)).toEqual(["Red Sox", "White Sox", "Blue Jays", "Elite Giants", "Cardinals", "Angels", "Cuban Stars"]);
  });
});

describe("a day on the wire (D-205)", () => {
  const empty = { clubs: ["a", "b"], schedule: [], next: 0, games: [], bat: {}, pit: {}, standings: [] } as unknown as SeasonState;
  const day = (games: { g: GameSummary; r: GameResult }[], after: object = {}, before: object = {}) => dayNews(save, { ...empty, ...before } as SeasonState, { ...empty, games: games.map((x) => x.g), ...after } as SeasonState, games, who);

  it("runs at most three lines, the biggest on top, and keeps every feat for the almanac", () => {
    const feat = (id: string, hr: number) => game({ line: nine(5), bat: [{ id, H: hr, HR: hr }] }, { line: nine(2) });
    const out = day([feat("One@a", 3), feat("Two@a", 3), feat("Three@a", 4), feat("Four@a", 3), feat("Five@a", 3)]);
    expect(out.news).toHaveLength(3);
    expect(out.news.at(-1)!.text).toBe("Three hits four home runs for the Silver Lake Anglers.");
    expect(out.news.at(-1)!.big).toBe(true);
    expect(out.feats).toHaveLength(5);
  });

  it("marks the season's round numbers once, and only the first man to some", () => {
    const x = game({ line: nine(1, 2) }, { line: nine(0, 0, 4, 1) });
    const of = (was: object, now: object) => day([x], { bat: now }, { bat: was }).news.map((n) => n.text);
    expect(of({ "Ruth@a": { HR: 49 } }, { "Ruth@a": { HR: 50 } })).toEqual(["Ruth hits home run No. 50 for the Silver Lake Anglers."]);
    expect(of({ "Ruth@a": { HR: 50 } }, { "Ruth@a": { HR: 51 } })).toEqual([]);
    expect(of({ "Ruth@a": { HR: 29 }, "Foxx@b": { HR: 12 } }, { "Ruth@a": { HR: 30 }, "Foxx@b": { HR: 12 } })).toEqual(["Ruth of the Silver Lake Anglers is the first to 30 home runs."]);
    expect(of({ "Ruth@a": { HR: 30 }, "Foxx@b": { HR: 29 } }, { "Ruth@a": { HR: 30 }, "Foxx@b": { HR: 30 } })).toEqual([]);
  });

  it("follows streaks, and ends them", () => {
    const g = (d: number, home: boolean) => ({ day: d, away: "a", home: "b", awayRuns: home ? 1 : 2, homeRuns: home ? 2 : 1, innings: 9 }) as GameSummary;
    const run = Array.from({ length: 8 }, (_, d) => g(d, true));
    expect(runOf(run, "b")).toEqual({ won: true, n: 8 });
    expect(runOf(run, "a")).toEqual({ won: false, n: 8 });
    expect(runOf([], "a")).toBeNull();
    const x = game({ line: nine(1, 2) }, { line: nine(0, 1) });
    const text = day([x], { games: [...run, x.g] }, { games: run }).news.map((n) => n.text);
    expect(text).toContain("The Silver Lake Anglers beat the Northside Streetcars 3-1, their first win after eight losses.");
    expect(text).toContain("The Silver Lake Anglers end the eight-game winning streak of the Northside Streetcars.");
  });
});
