import { describe, expect, it } from "vitest";
import { changes, clubEdit, rebase, type ClubEdit } from "../src/game/clubedit.js";
import { back, step, type Steps } from "../src/ui/keep.js";

const club: ClubEdit = clubEdit({ name: "Harbor City Foghorns", abbr: "HCF", color: 2, logo: undefined, home: undefined, park: { kind: "neutral" }, identity: { colors: ["#111111", "#222222", "#333333"] } });

describe("the club builder saves as it goes (D-202)", () => {
  it("sends only what was changed", () => {
    expect(changes(club, club)).toEqual({});
    expect(changes({ ...club, color: 5 }, club)).toEqual({ color: 5 });
    expect(changes({ ...club, identity: { ...club.identity, motto: "Wait till next year" } }, club)).toEqual({ identity: { ...club.identity, motto: "Wait till next year" } });
    // Taking something away is a change: no logo any more.
    const logo = { shape: "circle", bg: "#111111", fg: "#ffffff", accent: "#333333", mark: "HC" } as unknown as NonNullable<ClubEdit["logo"]>;
    const gone = changes(club, { ...club, logo });
    expect("logo" in gone).toBe(true);
    expect(gone.logo).toBeUndefined();
  });

  it("a name being typed isn't a change until it says something new, and never saves with stray spaces", () => {
    expect(changes({ ...club, name: "Harbor City Foghorns " }, club)).toEqual({});
    expect(changes({ ...club, name: " Bay Ridge Pilots ", abbr: "BRP" }, club)).toEqual({ name: "Bay Ridge Pilots", abbr: "BRP" });
    // Scoreboard letters wiped out go back to the ones its name makes.
    expect(changes({ ...club, abbr: "" }, club)).toEqual({});
  });

  it("takes what another device changed and keeps what's being changed here", () => {
    const here = { ...club, color: 5 }, there = { ...club, name: "Harbor City Pilots", abbr: "HCP" };
    const now = rebase(here, club, there);
    expect(now).toEqual({ ...club, color: 5, name: "Harbor City Pilots", abbr: "HCP" });
    // So only this page's own change goes out, not the old name with it.
    expect(changes(now, there)).toEqual({ color: 5 });
    // Both changed the same thing: this page's stands.
    expect(rebase({ ...club, color: 5 }, club, { ...club, color: 7 }).color).toBe(5);
    // Saved a moment ago and still typing: the space at the end stays.
    expect(rebase({ ...club, name: "Bay Ridge ", abbr: "BAR" }, club, { ...club, name: "Bay Ridge", abbr: "BAR" }).name).toBe("Bay Ridge ");
  });

  it("undo takes back one step at a time, and a run of quick changes is one step", () => {
    let s: Steps<string> = { now: "", past: [], at: 0 };
    s = step(s, "B", 10_000); s = step(s, "Ba", 10_200); s = step(s, "Bay", 10_400);
    s = step(s, "Bay Ridge", 20_000);
    expect(step(s, "Bay Ridge", 30_000)).toBe(s);
    s = back(s); expect(s.now).toBe("Bay");
    // What's typed right after an undo is a step of its own.
    s = step(s, "Bay City", 20_100); s = back(s); expect(s.now).toBe("Bay");
    s = back(s); expect(s.now).toBe("");
    expect(back(s)).toBe(s);
  });
});
