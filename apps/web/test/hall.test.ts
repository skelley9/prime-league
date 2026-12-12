import { describe, expect, it } from "vitest";
import { ballot, careers, inductions } from "../src/game/hall.js";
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

  it("managers: three titles, never a CPU club", () => {
    const h = [rec(1, "a", []), rec(2, "a", []), rec(3, "a", [])];
    const ins = inductions(save(), h);
    expect(ins).toHaveLength(1);
    expect(ins[0]).toMatchObject({ kind: "manager", name: "Ann", season: 3 });
    const cpu = [rec(1, "b", [], 40), rec(2, "b", [], 40), rec(3, "b", [], 40)];
    expect(inductions(save(), cpu)).toEqual([]);
  });
});
