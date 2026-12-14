import { describe, expect, it } from "vitest";
import type { Card } from "@prime/draft";
import { fromPreset, setPath, validate, type LeagueSettings } from "@prime/league";
import { books, deadFor, nextBonus, signingProblem } from "../src/game/money.js";
import { migrate } from "../src/game/store.js";
import type { LeagueSave } from "../src/game/model.js";

const card = (salary: number) => ({ id: `x${salary}`, salary }) as unknown as Card;
const roster = (...s: number[]) => s.map(card);
const soft = (over: (s: LeagueSettings) => LeagueSettings = (s) => s) => over(setPath(fromPreset("standard", "Money"), "economy.capType", "soft"));

describe("the cap as a game (D-138)", () => {
  it("payroll counts salaries, trade cash and dead money against the club's own cap", () => {
    const s = fromPreset("standard", "Money");
    const b = books(s, { capAdj: 5, dead: 10, capBonus: -20 }, roster(100, 50));
    expect(b.cap).toBe(180);
    expect(b.payroll).toBe(165);
    expect(b.room).toBe(15);
    expect(b.tax).toBe(0); // a hard cap has no tax
    expect(b.ceiling).toBe(180);
  });

  it("soft cap: over the cap you owe tax, stop at the apron, and sign only minimum-salary players", () => {
    const s = soft();
    const b = books(s, {}, roster(150, 60)); // $210M on a $200M cap
    expect(b.room).toBe(-10);
    expect(b.tax).toBe(15); // 1.5 x $10M
    expect(b.ceiling).toBe(230); // 15% apron
    expect(signingProblem(s, b, card(0.5))).toBeNull();
    expect(signingProblem(s, b, card(3))).toMatch(/only minimum-salary/);
    expect(signingProblem(s, books(s, {}, roster(150, 75)), card(8))).toMatch(/apron/);
    // Under the cap, any signing that stays under it is fine; one that crosses it is allowed on a soft cap
    // only at the minimum salary.
    const under = books(s, {}, roster(150, 40));
    expect(signingProblem(s, under, card(9))).toBeNull();
    expect(signingProblem(s, under, card(12))).toMatch(/only minimum-salary/);
    // A hard cap refuses anything past the cap.
    const h = fromPreset("standard", "Money");
    expect(signingProblem(h, books(h, {}, roster(150, 45)), card(6))).toMatch(/over the cap/);
  });

  it("next season's cap: tax comes off, unspent room rolls over, both bounded", () => {
    const s = soft((x) => setPath(x, "economy.rollover", 0.5));
    expect(nextBonus(s, books(s, {}, roster(150, 60)))).toBe(-15);
    expect(nextBonus(s, books(s, {}, roster(150, 30)))).toBe(10); // half of $20M unspent
    expect(nextBonus(s, books(s, {}, roster(100)))).toBe(20); // half of $100M, capped at 10% of the cap
    const steep = soft((x) => setPath(x, "economy.luxuryTax", 3));
    expect(nextBonus(steep, books(steep, {}, roster(229)))).toBe(-50); // tax hit capped at a quarter of the cap
  });

  it("the floor and dead money", () => {
    const s = setPath(fromPreset("standard", "Money"), "economy.floor", 0.6);
    expect(books(s, {}, roster(100)).floor).toBe(120);
    const season = { clubs: ["a", "b"], next: 4, schedule: Array.from({ length: 10 }, (_, i) => ({ day: i, home: i % 2, away: 1 - (i % 2) })) };
    const save = { settings: s, phase: "season", season } as unknown as LeagueSave;
    expect(deadFor(save, "a", 20)).toBe(12); // 6 of 10 games left
    expect(deadFor({ ...save, settings: setPath(s, "economy.deadMoney", "full") }, "a", 20)).toBe(20);
    expect(deadFor({ ...save, settings: setPath(s, "economy.deadMoney", "none") }, "a", 20)).toBe(0);
    expect(deadFor({ ...save, phase: "build" } as LeagueSave, "a", 20)).toBe(0); // before Opening Day a release is free
  });

  it("a soft cap with no tax and no apron is flagged, and the consequences say what the cap does", () => {
    const s = soft((x) => setPath(setPath(x, "economy.luxuryTax", 0), "economy.apron", 0));
    expect(validate(s).some((i) => i.path === "economy.luxuryTax" && i.level === "warning")).toBe(true);
  });

  it("an old save keeps the money rules it was played under", () => {
    const old = { v: 4, clubs: [], news: [], settings: { ...fromPreset("standard", "Old"), economy: { cap: 200, capType: "soft", luxuryTax: 2, floor: 0, minSalary: 0.5, scale: "sim", curveA: 0.5, curveB: 3.6, curveC: 0.03, cashInTrades: true } } };
    const m = migrate(old);
    expect(m.v).toBe(5);
    expect(m.settings.economy).toMatchObject({ luxuryTax: 0, apron: 0, deadMoney: "none", rollover: 0 });
    expect(books(m.settings, {}, roster(250)).ceiling).toBe(Infinity);
  });
});
