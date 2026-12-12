import { describe, expect, it } from "vitest";
import { autoFill, DEFAULT_RULES, rosterSlots, winsAt } from "../src/autofill.js";
import { eligible } from "../src/positions.js";
import { STYLES } from "../src/styles.js";
import { summarize } from "../src/summary.js";
import { syntheticPool } from "./fixtures.js";

const pool = syntheticPool();
const slots = rosterSlots(DEFAULT_RULES);
const lineupOf = (r: ReturnType<typeof autoFill>) => r.picks.filter((p) => p.slot.group === "lineup").map((p) => p.card);
const rotationOf = (r: ReturnType<typeof autoFill>) => r.picks.filter((p) => p.slot.group === "rotation").map((p) => p.card);

describe("autoFill", () => {
  it("fills every slot, under the cap, with eligible players, one card per person", () => {
    const r = autoFill({ pool, seed: 1 });
    expect(r.picks).toHaveLength(slots.length);
    expect(r.empty).toHaveLength(0);
    expect(r.payroll).toBeLessThanOrEqual(DEFAULT_RULES.cap + 1e-9);
    for (const p of r.picks) expect(eligible(p.card, p.slot.pos)).toBe(true);
    expect(new Set(r.picks.map((p) => p.card.person)).size).toBe(r.picks.length);
  });

  it("uses the budget instead of leaving most of it on the table", () => {
    const r = autoFill({ pool, seed: 2 });
    expect(r.left).toBeLessThan(0.1 * DEFAULT_RULES.cap);
  });

  it("is deterministic per seed and varies across seeds", () => {
    const ids = (s: string) => autoFill({ pool, seed: s }).picks.map((p) => p.card.id).join();
    expect(ids("a")).toBe(ids("a"));
    const distinct = new Set(["a", "b", "c", "d", "e"].map(ids));
    expect(distinct.size).toBeGreaterThanOrEqual(4);
  });

  it("wildness 0 is the same club every time", () => {
    const a = autoFill({ pool, seed: "x", wildness: 0 }).picks.map((p) => p.card.id);
    const b = autoFill({ pool, seed: "y", wildness: 0 }).picks.map((p) => p.card.id);
    expect(b).toEqual(a);
  });

  it("keeps locked players and fills only the requested slots", () => {
    const full = autoFill({ pool, seed: 3 });
    const c = full.picks.find((p) => p.slot.id === "C")!.card;
    const sp1 = full.picks.find((p) => p.slot.id === "SP1")!.card;
    const r = autoFill({ pool, seed: 4, locked: { C: c, SP1: sp1 }, fill: ["SS", "CF", "CL"] });
    expect(r.picks.find((p) => p.slot.id === "C")!.card).toBe(c);
    expect(r.picks.filter((p) => !p.locked).map((p) => p.slot.id).sort()).toEqual(["CF", "CL", "SS"]);
    expect(r.empty.length).toBe(slots.length - 5);
    // Money is held back so the rest of the roster can still be filled at the minimum.
    expect(r.payroll + r.empty.length * DEFAULT_RULES.minSalary).toBeLessThanOrEqual(DEFAULT_RULES.cap + 1e-9);
  });

  it("never picks people already taken in the league", () => {
    const first = autoFill({ pool, seed: 5 });
    const taken = new Set(first.picks.map((p) => p.card.person));
    const second = autoFill({ pool, seed: 5, taken });
    for (const p of second.picks) expect(taken.has(p.card.person)).toBe(false);
  });

  it("respects a tight cap", () => {
    const rules = { ...DEFAULT_RULES, cap: 30 };
    const r = autoFill({ pool, seed: 6, rules });
    expect(r.payroll).toBeLessThanOrEqual(30 + 1e-9);
    expect(r.empty).toHaveLength(0);
  });

  it("every style produces a legal roster", () => {
    for (const s of STYLES) {
      const r = autoFill({ pool, seed: `style-${s.id}`, styles: [{ id: s.id }] });
      expect(r.empty, s.id).toHaveLength(0);
      expect(r.payroll, s.id).toBeLessThanOrEqual(DEFAULT_RULES.cap + 1e-9);
    }
  });

  it("Lefty Heavy is more left-handed than By the Book across seeds", () => {
    let lefty = 0, book = 0;
    for (let i = 0; i < 8; i++) {
      lefty += summarize({ lineup: lineupOf(autoFill({ pool, seed: i, styles: [{ id: "lefty" }] })), rotation: [] }).lefty;
      book += summarize({ lineup: lineupOf(autoFill({ pool, seed: i })), rotation: [] }).lefty;
    }
    expect(lefty).toBeGreaterThan(book + 8 * 0.15);
  });

  it("Power Bats has more power than By the Book across seeds", () => {
    let pw = 0, book = 0;
    for (let i = 0; i < 8; i++) {
      pw += summarize({ lineup: lineupOf(autoFill({ pool, seed: i, styles: [{ id: "power" }] })), rotation: [] }).grades.power;
      book += summarize({ lineup: lineupOf(autoFill({ pool, seed: i })), rotation: [] }).grades.power;
    }
    expect(pw).toBeGreaterThan(book + 8 * 3);
  });

  it("Ace Rotation spends more on starters; Stars & Scrubs concentrates money", () => {
    const pay = (r: ReturnType<typeof autoFill>) => rotationOf(r).reduce((s, c) => s + c.salary, 0);
    let ace = 0, book = 0, topStars = 0, topBook = 0;
    for (let i = 0; i < 6; i++) {
      const b = autoFill({ pool, seed: i });
      ace += pay(autoFill({ pool, seed: i, styles: [{ id: "ace" }] }));
      book += pay(b);
      const top3 = (r: ReturnType<typeof autoFill>) => r.picks.map((p) => p.card.salary).sort((x, y) => y - x).slice(0, 3).reduce((s, x) => s + x, 0);
      topStars += top3(autoFill({ pool, seed: i, styles: [{ id: "stars" }] }));
      topBook += top3(b);
    }
    expect(ace).toBeGreaterThan(book);
    expect(topStars).toBeGreaterThan(topBook);
  });

  it("Time Machine rolls a decade from the seed and leans into it", () => {
    const r = autoFill({ pool, seed: 11, styles: [{ id: "time" }] });
    const d = r.styles[0]!.params.decade!;
    expect(d % 10).toBe(0);
    const inDecade = r.picks.filter((p) => p.card.year >= d && p.card.year < d + 10).length;
    expect(inDecade).toBeGreaterThan(r.picks.length / 3);
    expect(r.notes.join(" ")).toContain(`${d}s`);
  });

  it("a team filter fills from that club and goes outside it only when it must", () => {
    const teams = Array.from({ length: 40 }, (_, i) => `${1940 + i}:T3`);
    const r = autoFill({ pool, seed: 12, filters: { teams } });
    expect(r.empty).toHaveLength(0);
    let inside = 0;
    for (const p of r.picks) {
      const inClub = p.card.stints.some(([t]) => t === "T3") && p.card.year >= 1940 && p.card.year < 1980;
      expect(inClub || p.outsideFilter).toBe(true);
      if (inClub) inside++;
    }
    expect(inside).toBeGreaterThan(3);
  });

  it("values a hitter's own position over a move, and starters in relief at a discount", () => {
    const ss = pool.cards.find((c) => c.pos === "SS" && c.war > 3)!;
    const atSS = winsAt(ss, slots.find((s) => s.id === "SS")!)!.wins;
    const atDH = winsAt(ss, slots.find((s) => s.id === "DH")!)!.wins;
    expect(atDH).toBeCloseTo(atSS - 2.5, 5);
    const sp = pool.cards.find((c) => c.pline?.gs === 32 && c.war > 2)!;
    expect(winsAt(sp, slots.find((s) => s.id === "RP1")!)!.wins).toBeCloseTo(0.45 * sp.war, 5);
  });
});
