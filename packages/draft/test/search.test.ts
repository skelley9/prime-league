import { describe, expect, it } from "vitest";
import { autoFill } from "../src/autofill.js";
import { loadPool } from "../src/node.js";
import { summarize } from "../src/summary.js";

const prime = loadPool("prime");
const d = prime ? describe : describe.skip;

d("search on the real pool (skipped without a data build)", () => {
  // describe.skip still runs this body to collect tests, so do not assume a build here.
  const { pool, teams } = prime ?? ({} as NonNullable<typeof prime>);

  it('"1986 red sox" is the 1986 Boston club', () => {
    const r = pool.search({ text: "1986 red sox" });
    expect(r.teams[0]!.team.id).toBe("BOS");
    expect(r.teams[0]!.team.year).toBe(1986);
    expect(r.teams).toHaveLength(1);
    const names = pool.search({ text: "1986 red sox" }).cards.map((c) => c.name);
    expect(names.length).toBeGreaterThan(5);
    expect(names.every((n) => typeof n === "string")).toBe(true);
  });

  it('"86 sox" finds both Sox clubs', () => {
    const ids = new Set(pool.search({ text: "86 sox" }).teams.map((m) => m.team.id));
    expect(ids).toEqual(new Set(["BOS", "CHA"]));
  });

  it("finds a club by what people call it, and a name with an apostrophe (D-208)", () => {
    const ids = (text: string) => [...new Set(pool.search({ text }).teams.map((m) => `${m.team.year} ${m.team.name}`))];
    expect(ids("redsox 1986")).toEqual(["1986 Boston Red Sox"]);
    expect(ids("1972 A's")).toEqual(["1972 Oakland Athletics"]);
    expect(ids("’98 yanks")).toEqual(["1998 New York Yankees"]);
    expect(ids("1985 kc")).toEqual(["1985 Kansas City Royals"]);
    expect(pool.search({ text: "Paul O'Neill" }).cards[0]!.name).toBe("Paul O'Neill");
  });

  it('"red ruffing" is a name, not the Reds', () => {
    const r = pool.search({ text: "red ruffing" });
    expect(r.teams).toHaveLength(0);
    expect(r.cards[0]!.name).toBe("Red Ruffing");
  });

  it("names, years and franchises", () => {
    expect(pool.search({ text: "babe ruth" }).cards[0]!.person).toBe("ruthba01");
    expect(pool.search({ text: "homestead grays" }).teams.length).toBeGreaterThan(3);
    expect(pool.search({ text: "1984-86 tigers" }).teams.map((m) => m.team.year).sort()).toEqual([1984, 1985, 1986]);
  });

  it("an auto-filled club is legal and Lefty Heavy leans left on real cards", () => {
    let lefty = 0, book = 0;
    for (let i = 0; i < 3; i++) {
      const L = autoFill({ pool, teams, seed: i, styles: [{ id: "lefty" }] });
      const B = autoFill({ pool, teams, seed: i });
      for (const r of [L, B]) expect(r.empty).toHaveLength(0);
      lefty += summarize({ lineup: L.picks.filter((p) => p.slot.group === "lineup").map((p) => p.card), rotation: [] }).lefty;
      book += summarize({ lineup: B.picks.filter((p) => p.slot.group === "lineup").map((p) => p.card), rotation: [] }).lefty;
    }
    expect(lefty).toBeGreaterThan(book);
  });

  it("Hometown with a chosen franchise fills mostly from it", () => {
    const r = autoFill({ pool, teams, seed: 9, styles: [{ id: "hometown", params: { franch: "BOS" } }] });
    const keys = new Set(teams.franchise("BOS").map((t) => `${t.year}:${t.id}`));
    const home = r.picks.filter((p) => p.card.stints.some(([t]) => keys.has(`${p.card.year}:${t}`))).length;
    expect(home).toBeGreaterThan(r.picks.length / 2);
  });
});
