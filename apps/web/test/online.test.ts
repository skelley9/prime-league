import { describe, expect, it } from "vitest";
import type { ClubSave, LeagueSave } from "../src/game/model.js";
import { asCopy } from "../src/game/store.js";
import { claimClub, commissioner, editsOf, inviteCode, mergeLeague, openClubs, releaseClub, runs, sameLeague } from "../src/online/merge.js";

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

  it("claiming a club: one per person, only open ones", () => {
    const s = league();
    expect(openClubs(s).map((c) => c.id)).toEqual(["c2"]);
    const c = claimClub(s, "c2", "cy", "Cy");
    expect(c.clubs[2]).toMatchObject({ uid: "cy", human: true, manager: "Cy" });
    expect(openClubs(c)).toEqual([]);
    expect(() => claimClub(s, "c1", "cy", "Cy")).toThrow(/just took/);
    // Switching clubs gives the first one back to the CPU.
    const moved = claimClub(claimClub(league({ clubs: [...s.clubs, club("c3")] }), "c2", "cy", "Cy"), "c3", "cy", "Cy");
    expect(moved.clubs[2]).toMatchObject({ human: false, uid: undefined });
    expect(moved.clubs[3]).toMatchObject({ human: true, uid: "cy" });
  });

  it("a late friend takes over a CPU club mid-season, as it stands; nobody hops clubs once it's on (D-191)", () => {
    const on = league({ phase: "season", season: { next: 40, games: [{ day: 7 }], clubs: ["c0", "c1", "c2"], depth: [] } as unknown as LeagueSave["season"] });
    const cy = claimClub(on, "c2", "cy", "Cy");
    expect(cy.clubs[2]).toMatchObject({ uid: "cy", human: true, manager: "Cy" });
    expect(cy.season).toBe(on.season);
    expect(cy.news[0]).toMatchObject({ day: 7, text: "Cy takes over the Club c2." });
    expect(() => claimClub(on, "c2", "bo", "Bo")).toThrow(/already run a club this season/);
    // And it holds when the copies meet, with the league a week further along on the server.
    const later = league({ phase: "season", season: { next: 90, games: [], clubs: ["c0", "c1", "c2"], depth: [] } as unknown as LeagueSave["season"] });
    const m = mergeLeague(cy, later, "cy");
    expect(m.season!.next).toBe(90);
    expect(m.clubs[2]).toMatchObject({ uid: "cy", human: true, manager: "Cy" });
  });

  it("two people take the same seat at once: the one the server heard first keeps it (D-191)", () => {
    const s = league();
    const first = claimClub(s, "c2", "cy", "Cy");
    // Dee's phone took it later, without seeing Cy.
    const second = claimClub(s, "c2", "dee", "Dee");
    second.seats!.c2!.at = first.seats!.c2!.at + 5000;
    const m = mergeLeague(second, first, "dee");
    expect(m.clubs[2]).toMatchObject({ uid: "cy", manager: "Cy" });
    expect(m.clubs.some((c) => c.uid === "dee")).toBe(false);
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

describe("save codes of online leagues (D-191)", () => {
  it("bring in a copy of your own, not a second seat in the league", () => {
    const s = claimClub(claimClub(league({ clubs: [club("c0", { human: true, uid: "ann", manager: "Ann" }), club("c1"), club("c2")] }), "c1", "bo", "Bo"), "c2", "cy", "Cy");
    const c = asCopy(s, () => false);
    expect(c.id).not.toBe(s.id);
    expect(c.online).toBeUndefined();
    expect(c.seats).toBeUndefined();
    expect(c.clubs.every((x) => !("uid" in x))).toBe(true);
    expect(c.clubs.map((x) => [x.human, x.manager])).toEqual([[true, "Ann"], [true, "Bo"], [true, "Cy"]]);
    // A manager in it goes on with their own club; the friends' clubs are the CPU's from here (D-196).
    const bo = asCopy(s, () => false, "bo");
    expect(bo.clubs.map((x) => x.human)).toEqual([false, true, false]);
    expect(bo.clubs[1]!.manager).toBe("Bo");
    expect(bo.clubs.filter((x) => !x.human).every((x) => x.manager.startsWith("CPU"))).toBe(true);
    expect(asCopy(s, () => false, "nobody").clubs.every((x) => x.human)).toBe(true);
    // An offline league keeps its id unless it's already here.
    const off = { ...s, online: undefined } as LeagueSave;
    expect(asCopy(off, () => false).id).toBe("L");
    expect(asCopy(off, (id) => id === "L").id).not.toBe("L");
  });
});

describe("giving a club back (D-190)", () => {
  it("a freed seat stays free when the old manager's stale copy saves later", () => {
    const base = league();
    // Bo's device still has his club, with an edit made after the commissioner freed it.
    const bos = { ...base, clubs: base.clubs.map((c) => (c.id === "c1" ? { ...c, slots: { C: "late-pick" } } : c)) };
    const freed = releaseClub(base, "c1", "ann");
    expect(freed.clubs[1]!.uid).toBeUndefined();
    expect(freed.clubs[1]!.manager).toBe("CPU · Power Bats");
    expect(openClubs(freed).map((c) => c.id)).toEqual(["c1", "c2"]);
    for (const m of [mergeLeague(bos, freed, "bo"), mergeLeague(freed, bos, "ann")]) {
      expect(m.clubs[1]!.uid).toBeUndefined();
      expect(m.clubs[1]!.human).toBe(false);
    }
    // Someone new takes the seat; that sticks too, from either side.
    const cy = claimClub(freed, "c1", "cy", "Cy");
    expect(mergeLeague(bos, cy, "bo").clubs[1]!.uid).toBe("cy");
    expect(mergeLeague(cy, bos, "cy").clubs[1]!.uid).toBe("cy");
  });

  it("a manager can leave; only the commissioner frees someone else's seat; the commissioner keeps a club", () => {
    const base = league();
    expect(releaseClub(base, "c1", "bo").clubs[1]!.uid).toBeUndefined();
    expect(() => releaseClub(base, "c0", "bo")).toThrow();
    expect(() => releaseClub(base, "c0", "ann")).toThrow(/keeps at least one/);
    // During the season a manager can leave too: the CPU plays on with the club (D-191).
    const left = releaseClub({ ...base, phase: "season" } as LeagueSave, "c1", "bo");
    expect(left.clubs[1]).toMatchObject({ human: false, uid: undefined });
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

describe("what each device changed (D-191)", () => {
  const edit = (s: LeagueSave, id: string, patch: Partial<ClubSave>): LeagueSave => ({ ...s, clubs: s.clubs.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const sent = (s: LeagueSave): LeagueSave => ({ ...s, online: { ...s.online!, version: s.online!.version + 1 } });
  /** Ann's league after Bo and Cy joined: every club that changed hands has a seat record. */
  const joined = () => claimClub(claimClub(league({ clubs: [club("c0", { human: true, uid: "ann", manager: "Ann", slots: { C: "a1", SP1: "a2", SP2: "a3" } }), club("c1", { slots: { C: "b1", SP1: "b2", SP2: "b3" } }), club("c2", { slots: { C: "d1", SP1: "d2", SP2: "d3" } }), club("c3")] }), "c1", "bo", "Bo"), "c2", "cy", "Cy");

  it("a friend's picks show up for everyone, and nobody's next save puts the old ones back", () => {
    const base = joined();
    const server = sent(edit(base, "c2", { slots: { C: "new-catcher", SP1: "d2", SP2: "d3" } }));
    // Ann changed nothing: she sees Cy's new catcher.
    expect(mergeLeague(base, server, "ann", []).clubs[2]!.slots.C).toBe("new-catcher");
    // Ann changed her own club while Cy's pick was on its way: both stand.
    const anns = edit(base, "c0", { slots: { C: "ann-pick", SP1: "a2", SP2: "a3" } });
    const m = mergeLeague(anns, server, "ann", editsOf(base, anns));
    expect(m.clubs[0]!.slots.C).toBe("ann-pick");
    expect(m.clubs[2]!.slots.C).toBe("new-catcher");
    // The same when it isn't known what this device changed.
    expect(mergeLeague(anns, server, "ann").clubs.map((c) => c.slots.C)).toEqual(["ann-pick", "b1", "new-catcher", undefined]);
  });

  it("one person on a phone and a computer: the untouched copy takes the other's changes", () => {
    const base = joined();
    const phone = sent(edit(base, "c1", { slots: { C: "from-the-phone", SP1: "b2", SP2: "b3" }, tactics: { steal: 3 } as ClubSave["tactics"] }));
    const laptop = edit(base, "c1", { name: "Bo's Bruisers" });
    const m = mergeLeague(laptop, phone, "bo", editsOf(base, laptop));
    expect(m.clubs[1]).toMatchObject({ name: "Bo's Bruisers", slots: { C: "from-the-phone" }, tactics: { steal: 3 } });
  });

  it("the commissioner's settings hold when a friend saves at the same moment, and a friend's stale copy never brings the old ones back", () => {
    const base = { ...joined(), settings: { basics: { visibility: "link" }, season: { advance: "manual" } } } as unknown as LeagueSave;
    const boss = { ...base, name: "New name", settings: { ...base.settings, basics: { ...base.settings.basics, visibility: "public" } } } as LeagueSave;
    const friend = sent(edit(base, "c1", { ready: true }));
    const m = mergeLeague(boss, friend, "ann", editsOf(base, boss));
    expect(m.settings.basics.visibility).toBe("public");
    expect(m.name).toBe("New name");
    expect(m.clubs[1]!.ready).toBe(true);
    const bos = edit(base, "c1", { name: "Bo's" });
    const n = mergeLeague(bos, sent(boss), "bo", editsOf(base, bos));
    expect(n.settings.basics.visibility).toBe("public");
    expect(n.name).toBe("New name");
    expect(n.clubs[1]!.name).toBe("Bo's");
  });

  it("a new lineup in season survives a day played at the same moment, from either side", () => {
    const on = (next: number, depth: unknown[]) => ({ next, clubs: ["c0", "c1", "c2", "c3"], depth, games: [] }) as unknown as LeagueSave["season"];
    const base = { ...joined(), phase: "season", season: on(10, ["ann-chart", "bo-chart", "cy-chart", "cpu"]) } as LeagueSave;
    // Bo swaps his starters; Ann's device plays a day before she has heard of it.
    const bos = { ...edit(base, "c1", { slots: { C: "b1", SP1: "b3", SP2: "b2" } }), season: on(10, ["ann-chart", "bo-new-chart", "cy-chart", "cpu"]) } as LeagueSave;
    const anns = { ...base, season: on(16, ["ann-chart", "bo-chart", "cy-chart", "cpu"]) } as LeagueSave;
    const a = mergeLeague(anns, sent(bos), "ann", editsOf(base, anns));
    const b = mergeLeague(bos, sent(anns), "bo", editsOf(base, bos));
    for (const m of [a, b]) {
      expect(m.season!.next).toBe(16);
      expect(m.clubs[1]!.slots).toEqual({ C: "b1", SP1: "b3", SP2: "b2" });
      expect(m.season!.depth).toEqual(["ann-chart", "bo-new-chart", "cy-chart", "cpu"]);
    }
    // A roster itself only changes by the league's moves.
    const cheat = edit(base, "c1", { slots: { C: "ringer", SP1: "b2", SP2: "b3" } });
    expect(mergeLeague(cheat, sent(anns), "bo", editsOf(base, cheat)).clubs[1]!.slots.C).toBe("b1");
  });

  it("phones that played the same due day have nothing left to send once one of them has (D-193)", () => {
    const before = league({ phase: "season", season: { next: 6, clubs: ["c0", "c1", "c2"], depth: [], games: [{ day: 1, home: "c0" }] } as unknown as LeagueSave["season"], clock: { start: 5, done: 0, tz: 0 } });
    const play = (s: LeagueSave, updated: number): LeagueSave => ({ ...s, updated, season: { ...s.season!, next: 12, games: [...s.season!.games, { day: 2, home: "c1" }] } as unknown as LeagueSave["season"], clock: { ...s.clock!, done: 1 } });
    const ann = play(before, 20), bo = { ...play(before, 30), active: 1 };
    // The database hands objects back with their fields in another order.
    const flip = (x: unknown): unknown => (Array.isArray(x) ? x.map(flip) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).reverse().map(([k, v]) => [k, flip(v)])) : x);
    const server = { ...(flip(ann) as LeagueSave), online: { ...ann.online!, version: 4 } };
    const merged = mergeLeague(bo, server, "bo", editsOf(before, bo));
    expect(sameLeague(merged, server)).toBe(true);
    // A lineup changed in the same moment still has to go.
    const own = { ...bo, clubs: bo.clubs.map((c) => (c.id === "c1" ? { ...c, orderStyle: "speed" } : c)) } as LeagueSave;
    expect(sameLeague(mergeLeague(own, server, "bo", editsOf(before, own)), server)).toBe(false);
  });

  it("nobody else can change your club, whatever their copy says", () => {
    const base = joined();
    const meddled = edit(base, "c1", { slots: { C: "sabotage" }, name: "Losers" });
    const m = mergeLeague(meddled, sent(base), "ann", editsOf(base, meddled));
    expect(m.clubs[1]).toMatchObject({ name: "Club c1", slots: { C: "b1" } });
    // The CPU's clubs are the commissioner's business.
    const homes = edit(base, "c3", { name: "Moved Club" });
    expect(mergeLeague(homes, sent(base), "ann", editsOf(base, homes)).clubs[3]!.name).toBe("Moved Club");
  });

  it("a rookie pick isn't lost when someone else saves at the same moment", () => {
    const draft = (picks: (string | null)[]) => ({ cards: [], traits: {}, draft: { season: 2, class: ["r1", "r2"], order: ["c0", "c1"], picks } }) as unknown as LeagueSave["dyn"];
    const base = { ...joined(), dyn: draft([]) };
    const pick = { ...edit(base, "c0", { farm: ["r1"] }), dyn: draft(["r1"]) };
    const friend = sent(edit(base, "c1", { name: "Bo's" }));
    const m = mergeLeague(pick, friend, "ann", editsOf(base, pick));
    expect(m.dyn!.draft!.picks).toEqual(["r1"]);
    expect(m.clubs[0]!.farm).toEqual(["r1"]);
    expect(m.clubs[1]!.name).toBe("Bo's");
  });

  it("a club's reserve and the draft board tell the same story, whichever copy each comes from", () => {
    const draft = (picks: (string | null)[]) => ({ cards: [], traits: {}, draft: { season: 2, class: ["r1", "r2", "r3"], order: ["c0", "c1", "c2"], picks } }) as unknown as LeagueSave["dyn"];
    const base = { ...joined(), dyn: draft([]) };
    // The commissioner's phone lets Bo's scout pick r2 while Bo takes r1: the server heard the scout first.
    const start = { ...edit(base, "c0", { farm: ["r3"] }), dyn: draft(["r3"]) };
    const scout = sent({ ...edit(start, "c1", { farm: ["old", "r2"] }), dyn: draft(["r3", "r2"]) });
    const bos = { ...edit(start, "c1", { farm: ["old", "r1"] }), dyn: draft(["r3", "r1"]) };
    const m = mergeLeague(bos, scout, "bo", editsOf(start, bos));
    expect(m.dyn!.draft!.picks).toEqual(["r3", "r2"]);
    expect(m.clubs[1]!.farm).toEqual(["old", "r2"]);
    // Ann's copy ran the scout for Bo's club too; Bo saved something else meanwhile. His pick still lands in his reserve.
    const anns = { ...edit(edit(start, "c0", { farm: ["r3"] }), "c1", { farm: ["r1"], autoPick: true }), dyn: draft(["r3", "r1"]) };
    const bo2 = sent(edit(start, "c1", { autoPick: true, name: "Bo's" }));
    const n = mergeLeague(anns, bo2, "ann", editsOf(start, anns));
    expect(n.dyn!.draft!.picks).toEqual(["r3", "r1"]);
    expect(n.clubs[1]).toMatchObject({ name: "Bo's", autoPick: true, farm: ["r1"] });
  });

  it("a line in the news for a club that moves town comes along", () => {
    const base = joined();
    const moved = { ...edit(base, "c1", { name: "Moved" }), news: [{ day: 0, kind: "league" as const, clubs: ["c1"], text: "The Club c1 move to Dover." }, ...base.news] };
    const m = mergeLeague(moved, sent(edit(base, "c2", { ready: true })), "bo", editsOf(base, moved));
    expect(m.news.map((n) => n.text)).toContain("The Club c1 move to Dover.");
    expect(m.news).toHaveLength(base.news.length + 1);
    // Sent already: it isn't written twice.
    expect(mergeLeague(moved, sent(moved), "bo", editsOf(base, moved)).news).toHaveLength(base.news.length + 1);
  });

  it("notes what a change touched, and nothing else", () => {
    const base = joined();
    expect(editsOf(base, { ...base, updated: 5 })).toEqual(["@"]);
    expect(editsOf(base, edit(base, "c0", { slots: { C: "a1", SP1: "a2", SP2: "a3" } }))).toEqual(["@"]);
    expect(editsOf(base, edit(base, "c0", { ready: true }))).toEqual(["@", "c0.ready"]);
    expect(editsOf(null, base)).toEqual(["*"]);
    expect(editsOf({ ...base, id: "other" }, base)).toEqual(["*"]);
  });
});
