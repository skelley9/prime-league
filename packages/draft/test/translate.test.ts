import { describe, expect, it } from "vitest";
import { hitterProfile, spreadTable, translateCards, type Card, type SpreadTable } from "../src/index.js";
import { loadPool, loadSpread } from "../src/node.js";

const base = [0.08, 0.08, 0.005, 0.19, 0.04, 0.012, 0.008, 0.585];
const card = (lg: string, year: number, rates: number[], b = base): Card => ({
  id: `x-${year}`, person: "x", year, name: "X", bats: "R", throws: "R", pos: "1B", lg, war: 0, salary: 1, twoWay: false, stints: [["T", lg, 150]], posG: { "1B": 150 },
  bat: { rates, base: b, speed: 0.5, sbAtt: 0, sbSucc: 0, ratings: {} },
});

// A wide 1920s home-run spread vs a narrow modern one.
const table: SpreadTable = spreadTable([
  ...["K", "BB", "HBP", "1B", "2B", "3B"].flatMap((o) => [{ lgID: "AL", dec: 1920, outcome: o, v: 0.09, N: 500, side: "bat" }, { lgID: "AL", dec: 2010, outcome: o, v: 0.09, N: 500, side: "bat" }]),
  { lgID: "AL", dec: 1920, outcome: "HR", v: 1.0, N: 500, side: "bat" },
  { lgID: "AL", dec: 2010, outcome: "HR", v: 0.25, N: 500, side: "bat" },
]);

describe("era translation (D-098)", () => {
  it("leaves a card in its own league-decade alone", () => {
    const c = card("AL", 1921, [0.06, 0.15, 0.005, 0.15, 0.06, 0.02, 0.064, 0.491]);
    expect(translateCards([c], table, { lg: "AL", year: 1925 })[0]).toBe(c);
  });

  it("shrinks an edge from a wide spread into a narrow one, keeping its direction and order", () => {
    const ruth = card("AL", 1920, [0.06, 0.15, 0.005, 0.15, 0.06, 0.02, 0.064, 0.491]);
    const good = card("AL", 1920, [0.06, 0.1, 0.005, 0.18, 0.05, 0.015, 0.024, 0.566]);
    const [r, g] = translateCards([ruth, good], table, { lg: "AL", year: 2015 });
    const ratio = (c: Card) => c.bat!.rates[6]! / c.bat!.base[6]!;
    expect(ratio(r!)).toBeLessThan(ratio(ruth));
    expect(ratio(r!)).toBeGreaterThan(1.5);
    expect(ratio(r!)).toBeGreaterThan(ratio(g!));
    expect(r!.bat!.rates.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    // The other outcomes had the same spread: unchanged before renormalizing.
    expect(r!.bat!.rates[1]! / r!.bat!.rates[3]!).toBeCloseTo(0.15 / 0.15, 6);
  });

  it("plays an outcome the league never recorded (HBP before 1884) as average", () => {
    const noHbp = [0.02, 0.02, 0, 0.23, 0.036, 0.009, 0.0023, 0.6827];
    const c = card("NA", 1872, [0.014, 0.036, 0.00001, 0.27, 0.085, 0.012, 0.0033, 0.57999], noHbp);
    const [t] = translateCards([c], table, "ref");
    expect(t!.bat!.rates[2]).toBe(0);
  });
});

const pool = loadPool("season"), spread = loadSpread();
describe.skipIf(!pool || !spread)("era translation on the real pool", () => {
  it("keeps the legends on top and believable in a modern league", () => {
    const cards = translateCards(pool!.pool.cards, spread!, "ref");
    const find = (n: string, y: number) => hitterProfile(cards.find((c) => c.name === n && c.year === y)!)!;
    for (const [n, y] of [["Josh Gibson", 1943], ["Babe Ruth", 1920], ["Barry Bonds", 2001]] as const) {
      const p = find(n, y);
      expect(p.hr600, `${n} ${y}`).toBeGreaterThan(50);
      expect(p.hr600, `${n} ${y}`).toBeLessThan(90);
      expect(p.woba, `${n} ${y}`).toBeGreaterThan(0.5);
    }
    // Modern cards barely move.
    const before = hitterProfile(pool!.pool.cards.find((c) => c.name === "Barry Bonds" && c.year === 2001)!)!;
    expect(Math.abs(find("Barry Bonds", 2001).hr600 - before.hr600)).toBeLessThan(6);
    // No regular projects past .650 wOBA.
    const top = Math.max(...cards.filter((c) => (c.pa ?? 0) >= 300 && c.bat && c.pos !== "P").map((c) => hitterProfile(c)!.woba));
    expect(top).toBeLessThan(0.65);
  });
});
