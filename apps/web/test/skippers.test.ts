/** The made-up skippers of the CPU clubs (D-205). */
import { describe, expect, it } from "vitest";
import type { Pool } from "@prime/draft";
import type { SeasonRecord } from "../src/game/history.js";
import type { ClubSave, LeagueSave } from "../src/game/model.js";
import { letGo, runBy, runLine, skipperOf } from "../src/game/skippers.js";

const pool = (names: string[]) => ({ cards: names.map((name) => ({ name })) }) as unknown as Pool;
const club = (i: number, over: Partial<ClubSave> = {}) => ({ id: `c${i}`, name: `Club ${i}`, human: false, manager: "CPU · Bat control", ...over }) as ClubSave;
const season = (n: number, lines: [string, number, number, boolean?][]) => ({ n, standings: lines.map(([c, w, l, human]) => ({ club: c, w, l, human: !!human })) }) as unknown as SeasonRecord;
const league = (seed: string, history: SeasonRecord[] = []) => ({ seed: history.length ? `${seed}#${history.length + 1}` : seed, seasonNo: history.length + 1, history }) as unknown as LeagueSave;

describe("skippers of the CPU clubs (D-205)", () => {
  it("gives every CPU club a name of its own, the same each time and every season", () => {
    const p = pool(["Babe Ruth"]), clubs = Array.from({ length: 30 }, (_, i) => club(i)), names = clubs.map((c) => skipperOf(league("lamp"), c, p));
    expect(new Set(names).size).toBe(30);
    expect(names).toEqual(clubs.map((c) => skipperOf(league("lamp"), c, pool(["Babe Ruth"]))));
    for (const x of names) expect(x).toMatch(/^[A-Z]\S+ [A-Z]/);
    // A winter without a firing changes nobody, though the season's seed does.
    const quiet = season(1, [["c0", 90, 72], ["c1", 81, 81], ["c2", 75, 87]]);
    expect(skipperOf(league("lamp", [quiet]), clubs[0]!, p)).toBe(names[0]);
    // Another league has other skippers.
    expect(skipperOf(league("other"), clubs[0]!, p)).not.toBe(names[0]);
  });

  it("never borrows a real player's name", () => {
    const c = club(4), was = skipperOf(league("lamp"), c, pool([]))!, now = skipperOf(league("lamp"), c, pool([was]))!;
    expect(now).not.toBe(was);
  });

  it("gives a real club the man who really ran it, until a lost season (D-208)", () => {
    const p = pool([]), red = club(2, { manager: "CPU · the 1927 roster", real: { year: 1927, id: "BOS", lg: "AL", mgr: "Bill Carrigan" } });
    expect(runLine(league("lamp"), red, p)).toBe("Bill Carrigan · CPU · the 1927 roster");
    const rec = season(1, [["c0", 110, 44], ["c1", 82, 70], ["c2", 51, 103]]), next = skipperOf(league("lamp", [rec]), red, p);
    expect(next).toMatch(/^[A-Z]\S+ [A-Z]/);
    expect([next === "Bill Carrigan", skipperOf(league("lamp", [rec]), red, p, 1)]).toEqual([false, "Bill Carrigan"]);
  });

  it("leaves people and real clubs with no manager on file alone", () => {
    const p = pool([]), kit = club(1, { human: true, manager: "Kit" }), real = club(2, { manager: "CPU · the 1927 roster", real: { year: 1927 } as ClubSave["real"] });
    expect(skipperOf(league("lamp"), kit, p)).toBeNull();
    expect([runBy(league("lamp"), kit, p), runLine(league("lamp"), kit, p)]).toEqual(["Kit", "Kit"]);
    expect([runBy(league("lamp"), real, p), runLine(league("lamp"), real, p)]).toEqual(["CPU · the 1927 roster", "CPU · the 1927 roster"]);
    const s = skipperOf(league("lamp"), club(3), p);
    expect([runBy(league("lamp"), club(3), p), runLine(league("lamp"), club(3), p), runLine(league("lamp"), club(3), null)]).toEqual([`${s} (CPU)`, `${s} · CPU · Bat control`, "CPU · Bat control"]);
  });

  it("lets a skipper go after the worst season in the league, or a lost one", () => {
    const rec = season(1, [["c0", 100, 62], ["c1", 65, 97], ["c2", 60, 102], ["c3", 40, 122, true]]);
    // c3 had the worst record, but a person runs it; c2 lost more than three in five; c1 survives.
    expect(["c0", "c1", "c2", "c3"].map((id) => letGo(rec, id))).toEqual([false, false, true, false]);
    expect(letGo(season(1, [["c0", 90, 72], ["c1", 72, 90]]), "c1")).toBe(true);
    // Level at the bottom: nobody had the worst season. A series league keeps no standings.
    expect(letGo(season(1, [["c0", 90, 72], ["c1", 72, 90], ["c2", 72, 90]]), "c1")).toBe(false);
    expect(letGo(season(1, [["c0", 0, 0], ["c1", 0, 0]]), "c1")).toBe(false);
    const p = pool([]), c2 = club(2), before = skipperOf(league("lamp"), c2, p), after = skipperOf(league("lamp", [rec]), c2, p);
    expect(after).not.toBe(before);
    // The archive still knows who it was.
    expect(skipperOf(league("lamp", [rec]), c2, p, 1)).toBe(before);
  });
});
