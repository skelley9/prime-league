import { describe, expect, it } from "vitest";
import type { ClubSave, LeagueSave } from "../src/game/model.js";
import { claimClub, commissioner, inviteCode, mergeLeague, openClubs, runs } from "../src/online/merge.js";

const club = (id: string, extra: Partial<ClubSave> = {}): ClubSave => ({ id, name: `Club ${id}`, abbr: id.toUpperCase(), human: false, manager: "CPU · Power", style: "power", color: 0, slots: {}, ...extra } as ClubSave);
const league = (extra: Partial<LeagueSave> = {}): LeagueSave => ({
  id: "L", name: "Test", phase: "build", updated: 1, news: [],
  clubs: [club("c0", { human: true, uid: "ann", manager: "Ann" }), club("c1", { human: true, uid: "bo", manager: "Bo" }), club("c2")],
  online: { id: "L", code: "ABC234", owner: "ann", version: 3 },
  ...extra,
} as unknown as LeagueSave);

describe("online leagues (D-106)", () => {
  it("each person keeps their own club's edits; nobody's work is lost", () => {
    const base = league();
    const mine = { ...base, clubs: base.clubs.map((c) => (c.id === "c0" ? { ...c, slots: { C: "ann-pick" } } : c)) };
    const theirs = { ...base, clubs: base.clubs.map((c) => (c.id === "c1" ? { ...c, slots: { C: "bo-pick" } } : c)), online: { ...base.online!, version: 4 } };
    const m = mergeLeague(mine, theirs, "ann");
    expect(m.clubs[0]!.slots).toEqual({ C: "ann-pick" });
    expect(m.clubs[1]!.slots).toEqual({ C: "bo-pick" });
    expect(m.online!.version).toBe(4);
    // And from Bo's side the same league comes out.
    const n = mergeLeague(theirs, mine, "bo");
    expect(n.clubs[0]!.slots).toEqual({ C: "ann-pick" });
    expect(n.clubs[1]!.slots).toEqual({ C: "bo-pick" });
  });

  it("someone else's club can't be changed from my device", () => {
    const base = league();
    const meddled = { ...base, clubs: base.clubs.map((c) => (c.id === "c1" ? { ...c, name: "Hijacked" } : c)) };
    expect(mergeLeague(meddled, base, "ann").clubs[1]!.name).toBe("Club c1");
  });

  it("the copy further along the schedule is the base; rosters stay locked after Opening Day", () => {
    const build = league();
    const started = league({ phase: "season", season: { next: 40 } as LeagueSave["season"] });
    const lateEdit = { ...build, clubs: build.clubs.map((c) => (c.id === "c0" ? { ...c, slots: { C: "too-late" }, tactics: { steal: 2 } as ClubSave["tactics"] } : c)) };
    const m = mergeLeague(lateEdit, started, "ann");
    expect(m.phase).toBe("season");
    expect(m.clubs[0]!.slots).toEqual({});
    expect(m.clubs[0]!.tactics).toEqual({ steal: 2 });
  });

  it("claiming a club: one per person, only open ones, only before the season", () => {
    const s = league();
    expect(openClubs(s).map((c) => c.id)).toEqual(["c2"]);
    const c = claimClub(s, "c2", "cy", "Cy");
    expect(c.clubs[2]).toMatchObject({ uid: "cy", human: true, manager: "Cy" });
    expect(openClubs(c)).toEqual([]);
    expect(() => claimClub(s, "c1", "cy", "Cy")).toThrow(/already runs/);
    // Switching clubs gives the first one back to the CPU.
    const moved = claimClub(claimClub(league({ clubs: [...s.clubs, club("c3")] }), "c2", "cy", "Cy"), "c3", "cy", "Cy");
    expect(moved.clubs[2]).toMatchObject({ human: false, uid: undefined });
    expect(moved.clubs[3]).toMatchObject({ human: true, uid: "cy" });
    expect(() => claimClub(league({ phase: "season" }), "c2", "cy", "Cy")).toThrow(/before the season/);
  });

  it("who runs what, and who's the commissioner", () => {
    const s = league();
    expect(runs(s, s.clubs[0]!, "ann")).toBe(true);
    expect(runs(s, s.clubs[1]!, "ann")).toBe(false);
    expect(runs(s, s.clubs[2]!, "ann")).toBe(false);
    expect(commissioner(s, "ann")).toBe(true);
    expect(commissioner(s, "bo")).toBe(false);
    // Offline, the device runs every human club.
    const off = { ...s, online: undefined };
    expect(runs(off, off.clubs[1]!, null)).toBe(true);
    expect(commissioner(off, null)).toBe(true);
  });

  it("invite codes are six characters with no look-alikes", () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 500; i++) expect(inviteCode(rand)).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
  });
});

describe("done drafting (D-148)", () => {
  it("a friend's 'done' travels to my copy, and a roster change reopens the draft", async () => {
    const { setSlot, updateClub } = await import("../src/game/league.js");
    const base = league();
    const bo = { ...base, clubs: base.clubs.map((c) => (c.id === "c1" ? { ...c, ready: true } : c)), updated: 2 };
    expect(mergeLeague(base, bo, "ann").clubs[1]!.ready).toBe(true);
    const done = updateClub(base, 0, { ready: true });
    expect(done.clubs[0]!.ready).toBe(true);
    expect(setSlot(done, 0, "C", "x").clubs[0]!.ready).toBeUndefined();
    expect(updateClub(done, 0, { slots: { C: "y" } }).clubs[0]!.ready).toBeUndefined();
    expect(updateClub(done, 0, { name: "New name" }).clubs[0]!.ready).toBe(true);
  });
});
