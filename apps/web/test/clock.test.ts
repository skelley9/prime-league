import { describe, expect, it } from "vitest";
import { fromPreset, spreadHours, validate } from "@prime/league";
import { due, nextSlot, slotsBetween } from "../src/game/clock.js";
import { SAVE_VERSION, type LeagueSave } from "../src/game/model.js";
import { migrate } from "../src/game/store.js";

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe("league calendar (D-100)", () => {
  it("counts the sim times that have passed", () => {
    const hours = [9, 15, 21];
    expect(slotsBetween(at(2026, 4, 1, 8), at(2026, 4, 1, 8, 59), hours)).toBe(0);
    expect(slotsBetween(at(2026, 4, 1, 8), at(2026, 4, 1, 9), hours)).toBe(1);
    expect(slotsBetween(at(2026, 4, 1, 9), at(2026, 4, 1, 9, 30), hours)).toBe(0);
    expect(slotsBetween(at(2026, 4, 1, 8), at(2026, 4, 2, 8), hours)).toBe(3);
    expect(slotsBetween(at(2026, 4, 1, 8), at(2026, 4, 8, 8), hours)).toBe(21);
    // A real season: one game day a day for six months.
    expect(slotsBetween(at(2026, 4, 1, 12), at(2026, 9, 28, 12), [19])).toBe(180);
    expect(nextSlot(at(2026, 4, 1, 22), hours)!.getTime()).toBe(at(2026, 4, 2, 9));
    expect(nextSlot(at(2026, 4, 1, 10), hours)!.getTime()).toBe(at(2026, 4, 1, 15));
  });

  it("a league clock reads the same on every member's device (D-118)", () => {
    // 9 pm on a clock five hours behind UTC is 02:00 UTC the next day, wherever this device is.
    const utc = (y: number, m: number, d: number, h: number) => Date.UTC(y, m - 1, d, h);
    expect(slotsBetween(utc(2026, 4, 2, 1), utc(2026, 4, 2, 2), [21], 300)).toBe(1);
    expect(slotsBetween(utc(2026, 4, 2, 2), utc(2026, 4, 3, 1, ), [21], 300)).toBe(0);
    expect(nextSlot(utc(2026, 4, 1, 12), [9, 21], 300)!.getTime()).toBe(utc(2026, 4, 1, 14));
    expect(nextSlot(utc(2026, 4, 1, 15), [9, 21], 300)!.getTime()).toBe(utc(2026, 4, 2, 2));
    // A clock ahead of UTC (Tokyo, -540).
    expect(nextSlot(utc(2026, 4, 1, 12), [19], -540)!.getTime()).toBe(utc(2026, 4, 2, 10));
    expect(slotsBetween(utc(2026, 4, 1, 0), utc(2026, 4, 8, 0), [9, 15, 21], 300)).toBe(21);
  });

  it("every pace has as many distinct sim times as game days a day, and validates", () => {
    for (let n = 1; n <= 24; n++) {
      const h = spreadHours(n);
      expect(new Set(h).size, `pace ${n}`).toBe(n);
      expect(h.every((x) => x >= 0 && x <= 23)).toBe(true);
      const s = fromPreset("standard", "Pace");
      s.season.simsPerDay = n;
      s.season.simHours = h;
      expect(validate(s).filter((i) => i.path.startsWith("season.sim") && i.level !== "info")).toEqual([]);
    }
  });

  it("a manual league never plays by itself; a scheduled one owes the passed sim times", () => {
    const settings = fromPreset("standard", "Clock");
    const base = { phase: "season", settings, clock: { start: at(2026, 4, 1, 8), done: 0 } } as unknown as LeagueSave;
    expect(due(base, at(2026, 4, 2, 8))).toBe(3);
    expect(due({ ...base, clock: { start: at(2026, 4, 1, 8), done: 3 } }, at(2026, 4, 2, 8))).toBe(0);
    expect(due({ ...base, settings: { ...settings, season: { ...settings.season, advance: "manual" } } }, at(2026, 4, 9, 8))).toBe(0);
    expect(due({ ...base, phase: "done" } as LeagueSave, at(2026, 4, 9, 8))).toBe(0);
  });
});

describe("save migrations", () => {
  it("fills the new settings without changing an old league's rules", () => {
    const s = fromPreset("standard", "Old") as unknown as Record<string, Record<string, unknown>>;
    delete s.roster!.maxPitchers;
    delete s.draft!.scouting;
    delete s.season!.advance;
    const old = { v: 1, id: "x", name: "Old", clubs: [], settings: s, news: [] };
    const m = migrate(old);
    expect(m.v).toBe(SAVE_VERSION);
    expect(m.settings.roster.maxPitchers).toBe(0);
    expect(m.settings.draft.scouting).toBe("stats");
    expect(m.settings.season.advance).toBe("manual");
    expect(m.settings.roster.active).toBe(s.roster!.active);
    // 2 -> 3 (D-101): the season counter and an empty archive.
    expect(m.seasonNo).toBe(1);
    expect(m.history).toEqual([]);
  });

  it("3 -> 4 (D-104): the reserved backup-catcher spot becomes an ordinary bench spot", () => {
    const s = fromPreset("standard", "Old");
    const old = { v: 3, id: "x", name: "Old", settings: s, news: [], seasonNo: 1, history: [], clubs: [
      { id: "c0", slots: { C: "a", "BN-C": "c2", BN1: "b1", BN3: "b3" } },
    ] };
    const m = migrate(old);
    expect(m.v).toBe(SAVE_VERSION);
    expect(m.clubs[0]!.slots).toEqual({ C: "a", BN1: "c2", BN2: "b1", BN3: "b3" });
  });
});
