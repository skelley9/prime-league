import { describe, expect, it } from "vitest";
import { isThisGame } from "../src/game/boxes.js";
import { localHours } from "../src/game/clock.js";
import type { StoredGame } from "../src/game/league.js";
import type { LeagueSave } from "../src/game/model.js";
import { inRing, packGame, replayRows, ringKey, ringSize, unpackGame } from "../src/game/replay.js";

const game = (key: string, day: number, pbp: string[] = ["Smith singles."]): StoredGame => ({ key, summary: { day, away: "c0", home: "c1", awayRuns: 3, homeRuns: 2 }, box: { innings: 9 }, pbp }) as unknown as StoredGame;
const save = (played: number, clubs = 12): LeagueSave => ({ clubs: Array.from({ length: clubs }, (_, i) => ({ id: `c${i}` })), season: { games: Array.from({ length: played }, (_, i) => ({ day: Math.floor(i / 6), away: "c0", home: "c1", awayRuns: 3, homeRuns: 2 })) } }) as unknown as LeagueSave;

describe("replays everyone can watch (D-191)", () => {
  it("a season's games share a ring of rows, and the playoffs have their own", () => {
    expect(ringSize(12)).toBe(72);
    expect(ringSize(30)).toBe(180);
    expect(ringKey("abc:r:5", 12)).toBe("replay:r5");
    expect(ringKey("abc:r:77", 12)).toBe("replay:r5");
    expect(ringKey("abc:p:77", 12)).toBe("replay:p77");
    expect(ringKey("nonsense", 12)).toBeNull();
    // Only games whose row hasn't been used again can still be watched.
    const s = save(100);
    expect(inRing(s, "abc:r:99")).toBe(true);
    expect(inRing(s, "abc:r:28")).toBe(true);
    expect(inRing(s, "abc:r:27")).toBe(false);
    expect(inRing(s, "abc:p:0")).toBe(true);
  });

  it("a game comes out of its row as it went in", async () => {
    const g = game("abc:r:5", 1, Array.from({ length: 80 }, (_, i) => `Batter ${i % 9} flies out to center.`));
    const row = await packGame(g);
    expect(row.k).toBe("abc:r:5");
    expect(JSON.stringify(row).length).toBeLessThan(JSON.stringify(g).length / 3);
    expect(await unpackGame(row)).toEqual(g);
    expect(await unpackGame({ k: "x", g })).toEqual(g);
    expect(await unpackGame({ k: "x" })).toBeNull();
  });

  it("only games with play-by-play are shared, the newest one per row", async () => {
    const rows = await replayRows("L", 12, [game("L:r:5", 0), game("L:r:6", 1, []), game("L:r:77", 12)]);
    expect(rows.map((r) => [r.key, r.box.k, r.day])).toEqual([["replay:r5", "L:r:77", 12]]);
  });

  it("last season's box under the same key isn't taken for this season's game", () => {
    const s = save(10);
    const x = { day: 0, away: "c0", home: "c1", ar: 3, hr: 2 };
    expect(isThisGame(s, "L:r:4", x)).toBe(true);
    expect(isThisGame(s, "L:r:4", { ...x, hr: 5 })).toBe(false);
    expect(isThisGame(s, "L:r:40", x)).toBe(false);
  });
});

describe("the league's game times on my clock (D-191)", () => {
  it("shows the commissioner's hours in this device's time zone, earliest first", () => {
    // getTimezoneOffset counts minutes behind UTC: New York in winter is 300, Los Angeles 480, India -330.
    expect(localHours([12, 21], 300, 300)).toEqual([12, 21]);
    expect(localHours([12, 21], 300, 480)).toEqual([9, 18]);
    expect(localHours([1, 21], 300, 480)).toEqual([18, 22]);
    expect(localHours([21], 300, -330)).toEqual([7.5]);
    expect(localHours([9, 9], undefined, 0)).toEqual([9]);
  });
});
