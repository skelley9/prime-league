/** Who goes to the playoffs, and in what order (D-200): seeds by record, ties by the league's rule, and what the news says about them. */
import { describe, expect, it } from "vitest";
import { fromPreset, setPath, type LeagueSettings } from "@prime/league";
import type { SeasonState } from "@prime/season";
import { seasonSettings, seeds, tieNews } from "../src/game/league.js";
import { migrate } from "../src/game/store.js";
import { SAVE_VERSION, type LeagueSave } from "../src/game/model.js";

type Games = [away: string, home: string, awayRuns: number, homeRuns: number][];
const NAMES: Record<string, string> = { A: "Owls", B: "Gulls", C: "Ferrymen", D: "Badgers" };

/** A finished season of four clubs, A and B in the West, C and D in the East. */
function finished(games: Games, over: (s: LeagueSettings) => LeagueSettings = (s) => s): LeagueSave {
  let settings = fromPreset("standard", "Ties");
  settings = { ...settings, basics: { ...settings.basics, teams: 4, divisions: 2 }, playoffs: { ...settings.playoffs, teams: 3, rounds: [3, 5], byes: 1 } };
  settings = over(settings);
  const ids = ["A", "B", "C", "D"];
  const standings = ids.map((club) => ({ club, w: 0, l: 0, t: 0, rs: 0, ra: 0, homeW: 0, homeL: 0, last: [] as string[] }));
  for (const [away, home, ar, hr] of games) {
    const a = standings.find((r) => r.club === away)!, h = standings.find((r) => r.club === home)!;
    if (ar > hr) { a.w++; h.l++; } else { h.w++; a.l++; }
    a.rs += ar; a.ra += hr; h.rs += hr; h.ra += ar;
  }
  const season = { settings: seasonSettings(settings), standings, games: games.map(([away, home, awayRuns, homeRuns], i) => ({ away, home, awayRuns, homeRuns, day: i, innings: 9 })) } as unknown as SeasonState;
  return { v: SAVE_VERSION, id: "x", name: "Ties", seed: "s", settings, season, phase: "season", clubs: ids.map((id) => ({ id, name: NAMES[id]!, slots: {} })), divs: { of: [0, 0, 1, 1], names: ["West", "East"] }, news: [] } as unknown as LeagueSave;
}
const who = (save: LeagueSave) => seeds(save).map((i) => save.clubs[i]!.id).join("");
const by = (rule: "headToHead" | "runDiff") => (s: LeagueSettings) => setPath(s, "playoffs.tiebreak", rule);

describe("playoff seeds (D-200)", () => {
  it("division winners come first, the better record on top, whichever division is listed first", () => {
    // The East's C has the best record; A wins the West; B and D go 1-3 and 1-4.
    const save = finished([["C", "A", 2, 1], ["C", "B", 2, 1], ["C", "D", 2, 1], ["C", "D", 2, 1], ["A", "B", 3, 1], ["A", "B", 3, 1], ["B", "D", 4, 1], ["D", "A", 2, 1], ["A", "D", 5, 1]]);
    expect(save.season!.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["3-2", "1-3", "4-0", "1-4"]);
    expect(who(save)).toBe("CAB");
    expect(tieNews(save, seeds(save))).toEqual([]);
  });

  it("a division tie goes to the club that won the games between them, and the news says so", () => {
    // A and B finish 3-2; A won two of three; B has the better run difference.
    const games: Games = [["A", "B", 2, 1], ["B", "A", 9, 0], ["A", "B", 3, 2], ["A", "C", 0, 4], ["A", "C", 1, 0], ["B", "C", 8, 0], ["B", "C", 8, 0], ["C", "D", 3, 2], ["C", "D", 3, 2], ["D", "C", 3, 2]];
    const own = finished(games, by("headToHead")), runs = finished(games, by("runDiff"));
    expect(own.season!.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["3-2", "3-2", "3-4", "1-2"]);
    expect(who(own)).toBe("ACB");
    expect(who(runs)).toBe("BCA");
    expect(tieNews(own, seeds(own))).toEqual([{ clubs: ["A", "B"], text: "The Owls and the Gulls both finished 3-2. The Owls take first place in the West, 2-1 in the games between them." }]);
    expect(tieNews(runs, seeds(runs))[0]!.text).toBe("The Gulls and the Owls both finished 3-2. The Gulls take first place in the West, on run difference, +23.");
  });

  it("a tie for the last playoff spot is told once, with who missed it", () => {
    // A wins the West, C the East. B and D are both 2-3; B won their only game.
    const games: Games = [["B", "D", 1, 0], ["A", "B", 5, 0], ["A", "B", 5, 0], ["A", "D", 1, 0], ["C", "D", 5, 0], ["C", "B", 1, 0], ["B", "C", 1, 0], ["D", "A", 1, 0], ["D", "C", 9, 0]];
    const save = finished(games, by("headToHead"));
    expect(save.season!.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["3-1", "2-3", "2-2", "2-3"]);
    expect(who(save)).toBe("ACB");
    expect(tieNews(save, seeds(save)).map((x) => x.text)).toEqual(["The Gulls and the Badgers both finished 2-3. The Gulls take the last playoff spot, 1-0 in the games between them."]);
    // By run difference it's the Badgers' spot.
    expect(who(finished(games, by("runDiff")))).toBe("ACD");
  });

  it("a save from before keeps run difference, and carries nothing of the tiebreaker game that was never built", () => {
    const old = { v: 9, clubs: [], settings: { ...fromPreset("standard", "Old"), playoffs: { ...fromPreset("standard", "Old").playoffs, tiebreak: "game163" } } };
    const now = migrate(old);
    expect([now.v, now.settings.playoffs.tiebreak]).toEqual([SAVE_VERSION, "runDiff"]);
    expect(migrate({ ...old, settings: fromPreset("standard", "Chose it") }).settings.playoffs.tiebreak).toBe("headToHead");
  });
});
