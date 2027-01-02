import { describe, expect, it } from "vitest";
import { seasonNews, springNews, type LeagueSave } from "../src/game/model.js";
import { markOf, missed, starOf } from "../src/game/since.js";

type Game = { day: number; away: string; home: string; awayRuns: number; homeRuns: number; innings: number };
const g = (day: number, away: string, awayRuns: number, home: string, homeRuns: number, innings = 9): Game => ({ day, away, home, awayRuns, homeRuns, innings });

/** A four-club league as it looks after these games: standings worked out from the scores. */
function league(games: Game[], over: Partial<LeagueSave> = {}): LeagueSave {
  const ids = ["a", "b", "c", "d"], names = ["Owls", "Herons", "Badgers", "Foxes"], who = ["ann", "bo", "cy", undefined];
  const standings = ids.map((club) => {
    const mine = games.filter((x) => x.home === club || x.away === club), won = mine.map((x) => (x.homeRuns > x.awayRuns) === (x.home === club));
    return { club, w: won.filter(Boolean).length, l: won.filter((x) => !x).length, rs: 0, ra: 0, last: won.slice(-10).map((x) => (x ? "W" : "L")) };
  });
  return {
    id: "L", active: 0, phase: "season", seasonNo: 1, news: [], online: { id: "L", code: "ABC234", owner: "ann", version: 1 },
    settings: { basics: { divisions: 0 }, playoffs: { rounds: [5] }, moves: {}, pool: {} },
    clubs: ids.map((id, i) => ({ id, name: names[i], abbr: id.toUpperCase(), manager: who[i] ?? "CPU", human: !!who[i], uid: who[i], slots: {} })),
    season: { settings: { ties: "headToHead" }, games, standings, schedule: games.map(({ day, away, home }) => ({ day, away, home })), next: games.length },
    ...over,
  } as unknown as LeagueSave;
}
const name = (id: string) => id;

describe("what you missed (D-195)", () => {
  it("says where the club stands, ties included, and how far back it was", () => {
    // Owls 3-1, Herons 2-2, Badgers 2-2, Foxes 1-3.
    const all = [g(0, "a", 5, "b", 2), g(0, "c", 1, "d", 3), g(1, "a", 4, "c", 1), g(1, "b", 6, "d", 0), g(2, "a", 2, "d", 1), g(2, "b", 3, "c", 4), g(3, "a", 0, "b", 1), g(3, "c", 7, "d", 6, 11)];
    const now = league(all), from = markOf(league(all.slice(0, 4)));
    const see = (uid: string) => missed(now, uid, from, name)!;
    expect(see("ann").stand).toBe("3-1 now, 1st in the league by 1.");
    expect(see("bo").stand).toBe("2-2 now, tied for 2nd in the league, 1 back.");
    expect(see("cy").stand).toBe("2-2 now, tied for 2nd in the league, 1 back (was 2 back).");
    expect(see("cy")).toMatchObject({ club: "Badgers", days: [2, 3], w: 2, l: 0 });
    expect(see("cy").games.map((x) => [x.key, x.home, x.vs, x.us, x.them, x.note])).toEqual([["L:r:5", true, "b", 4, 3, ""], ["L:r:7", false, "d", 7, 6, "11 innings"]]);
    // The friends' same days, best first; the CPU's club isn't one of them.
    expect(see("ann").friends).toEqual([{ who: "cy", w: 2, l: 0 }, { who: "bo", w: 1, l: 1 }]);
    // Level at the top.
    expect(missed(league(all.slice(0, 2)), "ann", { n: 1, g: 0, p: 0 }, name)!.stand).toBe("1-0 now, tied for 1st in the league.");
    // Somebody without a club, or whose club hasn't played: no card.
    expect(missed(now, "gus", from, name)).toBeNull();
    expect(missed(now, "ann", markOf(now), name)).toBeNull();
  });

  it("the club's own news since then, but not its manager's own moves, and a claim that failed", () => {
    const games = [g(0, "a", 5, "b", 2), g(1, "a", 4, "c", 1), g(2, "a", 2, "d", 1)];
    const line = (day: number, text: string, clubs = ["a"], kind = "league") => ({ day, kind, clubs, text });
    const old = line(0, "The Owls sign Old News.");
    const now = league(games, {
      news: [line(2, "TRADE: the Owls send A to the Foxes for B.", ["a", "d"]), line(2, "The Owls claim Rube Waddell '04 off waivers."), line(1, "The Owls release Somebody."), line(1, "A crowd of 30,000.", ["a"], "game"), line(1, "The Foxes sign Nobody.", ["d"]), old],
      tx: [{ id: "r", kind: "release", at: 1, day: 0, club: "d", card: "x-1" }, { id: "q", kind: "claim", at: 2, day: 0, club: "a", card: "x-1", slot: "BN1", status: "lost", note: "A club with a worse record claimed him first." }],
      done: ["r", "q"],
    } as unknown as Partial<LeagueSave>);
    const x = missed(now, "ann", { n: 1, g: 1, p: 0, top: "0|The Owls sign Old News." }, (id) => (id === "x-1" ? "Cy Young '01" : id))!;
    expect(x.lines).toEqual(["TRADE: the Owls send A to the Foxes for B.", "You claimed Rube Waddell '04 off waivers.", "Your claim on Cy Young '01 fell through. A club with a worse record claimed him first."]);
  });

  it("last season's news stays in last season", () => {
    const line = (day: number, text: string, clubs = ["a"], kind = "milestone") => ({ day, kind, clubs, text });
    const now = league([g(0, "a", 5, "b", 2), g(1, "a", 4, "c", 1)], {
      seasonNo: 3, name: "Bleacher Club",
      news: [
        line(1, "Pedro strikes out 15 for the Owls."), line(0, "Play ball! Opening Day for Bleacher Club.", [], "league"), line(0, "The scouts fill 2 open spots on the Owls.", ["a"], "league"),
        line(0, "Season 3 of Our League is open for building. The Herons are the champions to beat.", [], "league"), line(0, "HALL OF FAME: Pedro (Owls) is inducted.", [], "league"), line(0, "RELOCATION: the Owls move to Akron, OH.", ["a"], "league"),
        line(176, "CHAMPIONS! The Herons win the title."), line(5, "Pedro strikes out 17 for the Owls."), line(0, "Season 2 of Our League is open for building.", [], "league"), line(0, "The scouts fill 9 open spots on the Owls.", ["a"], "league"),
      ],
    } as unknown as Partial<LeagueSave>);
    expect(seasonNews(now)).toHaveLength(6);
    // This device last saw season 2: season 3 counts from its Opening Day, and only its own news is news.
    const x = missed(now, "ann", { n: 3, g: 0, p: 0 }, name)!;
    expect(x.lines).toEqual(["Pedro strikes out 15 for the Owls.", "The scouts fill 2 open spots on the Owls.", "RELOCATION: the Owls move to Akron, OH."]);
    // A first season has no such line, and neither has a season so long that its line is gone.
    expect(seasonNews({ seasonNo: 1, news: now.news })).toBe(now.news);
    expect(seasonNews({ seasonNo: 4, news: now.news })).toBe(now.news);
  });

  it("the star is the club's best, in numbers that don't break from their units", () => {
    const bat = (id: string, o: Record<string, number>) => ({ id, AB: 4, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, RBI: 0, ...o });
    const box = (batting: unknown[], pitching: unknown[]) => ({ summary: g(0, "a", 5, "b", 2), box: { away: { batting, pitching }, home: { batting: [bat("theirs@b", { H: 4, HR: 4, RBI: 9 })], pitching: [] } } }) as never;
    const arm = (o: Record<string, number>) => ({ id: "arm@a", outs: 27, H: 3, R: 0, SO: 9, ...o });
    expect(starOf([box([bat("bat@a", { H: 1 })], [arm({})])], "a")).toEqual({ id: "arm@a", pit: true, line: "9\u00a0IP, 3\u00a0H, 0\u00a0R, 9\u00a0K" });
    expect(starOf([box([bat("bat@a", { H: 3, HR: 2, RBI: 5 })], [arm({ outs: 16, R: 4 })]), box([bat("bat@a", { H: 2, HR: 1, RBI: 1, BB: 1 })], [])], "a")).toEqual({ id: "bat@a", pit: false, line: "5 for 8, 3\u00a0HR, 6\u00a0RBI, BB" });
    // Nobody did much: no star.
    expect(starOf([box([bat("bat@a", {})], [arm({ outs: 9, R: 6 })])], "a")).toBeNull();
  });
});

describe("the wire before Opening Day (D-207)", () => {
  const at = (day: number, text: string) => ({ day, text, clubs: [], kind: "league" as const });
  const winter = [at(0, "Season 2 of X is open for building."), at(0, "HALL OF FAME: Amos is inducted.")];
  it("is spring until the first game, and the days count from it", () => {
    expect([...springNews({ phase: "build" }, winter)]).toEqual(winter);
    const all = [at(3, "Amos homers twice."), at(0, "The Owls win the opener."), at(0, "Play ball! Opening Day for X."), ...winter];
    expect([...springNews({ phase: "season" }, all)]).toEqual(winter);
    // A list cut short, or from before the line was written: every line keeps its day.
    expect(springNews({ phase: "season" }, all.slice(0, 2)).size).toBe(0);
  });
});
