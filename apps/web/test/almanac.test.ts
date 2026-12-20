import { describe, expect, it } from "vitest";
import type { GameSummary, SeasonState } from "@prime/season";
import type { LeagueSave } from "../src/game/model.js";
import type { SeasonRecord } from "../src/game/history.js";
import { almanacDays, bestOf, featsOf, gameStory, onThisDate } from "../src/game/almanac.js";

const g = (day: number, away: number, home: number, innings = 9, ls?: [number[], number[]]): GameSummary =>
  ({ day, away: "a", home: "b", awayRuns: away, homeRuns: home, innings, wp: null, lp: null, sv: null, seed: "", ...(ls ? { ls } : {}) });
const clubs = [{ id: "a", name: "Akron Streetcars" }, { id: "b", name: "Canton Gales" }];

describe("the almanac (D-186)", () => {
  it("rates games: duels, marathons and walk-offs over a plain win", () => {
    const plain = gameStory(g(0, 5, 3)).score;
    expect(gameStory(g(0, 0, 1)).score).toBeGreaterThan(plain);
    expect(gameStory(g(0, 3, 4, 13)).why).toContain("13 innings");
    const wo = gameStory(g(0, 3, 4, 9, [[0, 0, 0, 1, 0, 2, 0, 0, 0], [0, 0, 1, 0, 0, 0, 0, 1, 2]]));
    expect(wo.why).toContain("walk-off");
  });

  it("keeps the feats and the best game of each day", () => {
    const save = { clubs, notes: featsOf([{ day: 1, kind: "milestone", clubs: [], text: "No-hitter! Joe holds the Gales hitless." }, { day: 1, kind: "game", clubs: [], text: "plain" }]) } as unknown as LeagueSave;
    const st = { games: [g(0, 5, 3), g(0, 1, 0), g(1, 2, 0)] } as unknown as SeasonState;
    const days = almanacDays(save, st);
    expect(days.filter((x) => x.k === "game")).toHaveLength(2);
    expect(days.find((x) => x.d === 0)!.t).toBe("The Akron Streetcars beat the Canton Gales 1-0, a 1-0 duel.");
    expect(days.find((x) => x.d === 1)!.k).toBe("feat");
    expect(bestOf({ days } as SeasonRecord)[0]!.k).toBe("feat");
  });

  it("looks back on the same day, the same way every time", () => {
    const rec = (n: number) => ({ n, days: [{ d: 4, t: `Season ${n}, day 5.`, k: "game" }, { d: 5, t: "x", k: "game" }] }) as SeasonRecord;
    const save = { seed: "s", history: [rec(1), rec(2)] } as unknown as LeagueSave;
    const a = onThisDate(save, 4)!;
    expect(a.day).toBe(4);
    expect(a.text).toBe(`Season ${a.season}, day 5.`);
    expect(onThisDate(save, 4)).toEqual(a);
    expect(onThisDate(save, 40)).toBeNull();
    expect(onThisDate({ seed: "s", history: [] } as unknown as LeagueSave, 4)).toBeNull();
  });
});
