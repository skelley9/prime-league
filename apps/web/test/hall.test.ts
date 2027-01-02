import { describe, expect, it } from "vitest";
import { ballot, careers, hallClub, inductions } from "../src/game/hall.js";
import type { SeasonRecord } from "../src/game/history.js";
import type { LeagueSave } from "../src/game/model.js";

const rec = (n: number, champion: string, players: SeasonRecord["players"], w = 100): SeasonRecord => ({
  n, ended: n, games: 972, champion, pennant: champion, awards: [], leaders: [], lg: { rpg: 4.5, avg: 0.26, era: 4 },
  standings: [{ club: "a", name: "Aces", abbr: "ACE", manager: "Ann", human: true, color: 0, w, l: 162 - w, rs: 800, ra: 600 },
              { club: "b", name: "Bats", abbr: "BAT", manager: "CPU · Power", human: false, color: 1, w: 162 - w, l: w, rs: 600, ra: 800 }],
  players,
});
const p = (person: string, club: string, war: number, extra = {}) => ({ person, card: `${person}-1927`, name: person, club, war, line: "1927 card: .356/.486/.772, 47 HR", ...extra });
const save = (extra: Partial<LeagueSave> = {}) => ({
  settings: { social: { hallOfFame: true } },
  clubs: [{ id: "a", name: "Aces", manager: "Ann", human: true }, { id: "b", name: "Bats", manager: "CPU · Power", human: false }],
  ...extra,
}) as unknown as LeagueSave;

describe("Hall of Fame (D-115)", () => {
  it("careers are per club, scaled to 162 games", () => {
    const h = [rec(1, "a", [p("ruth", "a", 9), p("ruth", "b", 4)], 50)];
    // A 100-game season (50-50): 9 WAR scales to 14.6.
    h[0]!.standings[0]!.l = 50; h[0]!.standings[1]!.w = 50; h[0]!.standings[1]!.l = 50;
    const c = careers(h);
    expect(c.map((x) => x.key)).toEqual(["ruth|a", "ruth|b"]);
    expect(c[0]!.war).toBeCloseTo(9 * 1.62, 5);
  });

  it("inducts on the bar, once; needs two seasons; an MVP lowers the bar", () => {
    const h1 = [rec(1, "b", [p("ruth", "a", 16), p("gibson", "a", 7, { cy: true })])];
    expect(inductions(save(), h1)).toEqual([]); // one season isn't a career
    const h2 = [...h1, rec(2, "b", [p("ruth", "a", 2), p("gibson", "a", 4), p("joe", "b", 6)])];
    const ins = inductions(save(), h2);
    expect(ins.map((x) => x.name).sort()).toEqual(["gibson", "ruth"]);
    expect(ins.find((x) => x.name === "gibson")!.line).toMatch(/1 Cy Young/);
    expect(inductions(save({ hall: ins }), h2)).toEqual([]);
    expect(ballot(save({ hall: ins }), h2).map((x) => x.name)).toEqual(["joe"]);
    expect(inductions(save({ settings: { social: { hallOfFame: false } } } as Partial<LeagueSave>), h2)).toEqual([]);
  });

  it("three players a winter, the best careers first; the rest wait in line (D-207)", () => {
    const five = [p("amos", "a", 9), p("bill", "a", 8.5), p("cal", "b", 8), p("dan", "b", 7.6), p("ed", "a", 6, { mvp: true }), p("fred", "b", 5)];
    const h = [rec(1, "a", five), rec(2, "b", five.map((x) => ({ ...x, mvp: undefined })))];
    // Before the winter: who goes in, and who waits. Ed's MVP counts like 5 WAR: 12 + 5 is ahead of Cal's 16.
    expect(ballot(save(), h, true).map((c) => [c.name, c.need])).toEqual([
      ["amos", "goes in when season 3 opens"], ["bill", "goes in when season 3 opens"], ["ed", "goes in when season 3 opens"],
      ["cal", "clears the bar, No. 4 in line"], ["dan", "clears the bar, No. 5 in line"], ["fred", "5.0 WAR to go"],
    ]);
    const one = inductions(save(), h);
    expect(one.map((x) => x.name)).toEqual(["amos", "bill", "ed"]);
    expect(one[0]).toMatchObject({ card: "amos-1927", span: [1, 2], season: 2, clubs: ["Aces"] });
    // The next winter those who waited are first, unless somebody passed them.
    const next = [...h, rec(3, "a", [p("fred", "b", 7)])], two = inductions(save({ hall: one }), next);
    expect(two.map((x) => x.name)).toEqual(["fred", "cal", "dan"]);
    expect(ballot(save({ hall: [...one, ...two] }), next)).toEqual([]);
    expect(two.map(hallClub)).toEqual(["b", "b", "b"]);
  });

  it("managers: three titles, never a CPU club", () => {
    const h = [rec(1, "a", []), rec(2, "a", []), rec(3, "a", [])];
    const ins = inductions(save(), h);
    expect(ins).toHaveLength(1);
    expect(ins[0]).toMatchObject({ kind: "manager", name: "Ann", season: 3 });
    expect(hallClub(ins[0]!)).toBe("a");
    const cpu = [rec(1, "b", [], 40), rec(2, "b", [], 40), rec(3, "b", [], 40)];
    expect(inductions(save(), cpu)).toEqual([]);
  });
});
