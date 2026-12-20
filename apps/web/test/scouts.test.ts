import { describe, expect, it } from "vitest";
import type { Card } from "@prime/draft";
import { SCOUTS, scoutTake, settled } from "../src/game/scouts.js";

const hitter = (person: string, year = 1990) => ({ person, year, pos: "SS", name: person } as unknown as Card);
const starter = (person: string) => ({ person, year: 1990, pos: "P", name: person, pit: {}, pline: { g: 30, gs: 30 } } as unknown as Card);
const SLUGGER = { ovr: 80, power: 95, contact: 50, avoidK: 12, eye: 55, gap: 60, speed: 40, steal: 30, glove: 45, arm: 50, range: 45, durability: 80 };

describe("scouts with opinions (D-184)", () => {
  it("writes one line from the best and worst tools, with a verdict", () => {
    const t = scoutTake(hitter("a"), SLUGGER, "L1")!;
    expect(t.text.length).toBeGreaterThan(20);
    expect(t.text).toMatch(/\.$/);
    expect(SCOUTS).toContain(t.scout);
    const ace = scoutTake(starter("p"), { ovr: 95, stuff: 98, control: 70, hrAvoid: 60, hitPrevent: 55, stamina: 90 }, "L1")!;
    if (!ace.wrong) expect(ace.text).toMatch(/ace\.|front-line/i);
  });

  it("is the same in one league and can differ in another", () => {
    expect(scoutTake(hitter("a"), SLUGGER, "L1")).toEqual(scoutTake(hitter("a"), SLUGGER, "L1"));
    const seen = new Set(Array.from({ length: 30 }, (_, i) => scoutTake(hitter("a"), SLUGGER, `L${i}`)!.text));
    expect(seen.size).toBeGreaterThan(3);
  });

  it("misses about as often as each scout's record says", () => {
    let wrong = 0;
    const n = 3000;
    for (let i = 0; i < n; i++) { const t = scoutTake(hitter(`p${i}`), SLUGGER, "L")!; if (t.wrong) { wrong++; expect(t.miss).toBeTruthy(); } }
    const expected = 1 - SCOUTS.reduce((s, x) => s + x.hits, 0) / SCOUTS.length;
    expect(Math.abs(wrong / n - expected)).toBeLessThan(0.03);
  });

  it("waits for enough of a season to say who was right", () => {
    expect(settled({ pa: 100, done: false })).toBe(false);
    expect(settled({ pa: 260, done: false })).toBe(true);
    expect(settled({ outs: 200, done: false })).toBe(true);
    expect(settled({ done: true })).toBe(true);
  });
});
