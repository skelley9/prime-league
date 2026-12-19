import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Rng } from "@prime/engine";
import {
  buildAging, develop, draftClass, fitRatings, goOnChance, gradeBat, gradePit, makeProspect, prospectSource, realTraits, talentOf,
  type Card, type DevTraits, type Frame,
} from "../src/index.js";
import { buildDir, loadSpread } from "../src/node.js";

const dir = buildDir();

describe.skipIf(!dir)("dynasty development and generated players (D-162)", () => {
  const cards = dir ? (JSON.parse(readFileSync(join(dir, "season_pool.json"), "utf8")).cards as Card[]) : [];
  const m = buildAging(cards);
  const fit = fitRatings(cards);
  const pack = dir ? JSON.parse(readFileSync(join(dir, "packs", "2019.json"), "utf8")) : null;
  const frame: Frame = { lg: "AL", year: 2019, bat: pack?.leagues.AL.rates, pit: pack?.leagues.AL.pitRates };
  const by = new Map(cards.map((c) => [c.id, c]));
  const valid = (r: number[]) => r.length === 8 && r.every((x) => x >= 0) && Math.abs(r.reduce((s, x) => s + x, 0) - 1) < 1e-9;

  it("measures aging the way history runs", () => {
    expect(m.peak).toBeGreaterThanOrEqual(25);
    expect(m.peak).toBeLessThanOrEqual(29);
    // Young hitters cut strikeouts and add walks; old ones lose power and speed.
    expect(m.bat.mean[22 - 17]![0]).toBeLessThan(0);
    expect(m.bat.mean[22 - 17]![1]).toBeGreaterThan(0);
    expect(m.bat.mean[34 - 17]![6]).toBeLessThan(0);
    expect(m.bat.speed[34 - 17]).toBeLessThan(0);
    // Old players retire more, and good players less.
    expect(m.goOn[38 - 17]![1]).toBeLessThan(m.goOn[26 - 17]![1]!);
    expect(m.goOn[30 - 17]![3]).toBeGreaterThan(m.goOn[30 - 17]![0]!);
    for (const side of ["bat", "pit"] as const) for (const x of m.persist[side]) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1); }
  });

  it("grades rates back to the ETL's own ratings", () => {
    let err = 0, n = 0;
    for (const c of cards.slice(0, 20000)) {
      if (c.bat) for (const [k, v] of Object.entries(gradeBat(c.bat, fit))) { const r = c.bat.ratings[k as keyof typeof c.bat.ratings]; if (typeof r === "number") { err += Math.abs(r - v!); n++; } }
      if (c.pit) for (const [k, v] of Object.entries(gradePit(c.pit, fit))) { const r = c.pit.ratings[k as keyof typeof c.pit.ratings]; if (typeof r === "number") { err += Math.abs(r - v!); n++; } }
    }
    expect(err / n).toBeLessThan(0.1);
  });

  it("ages a real player half by his real arc and half by history, the same way every time", () => {
    const now = by.get("griffke02-1993")!, next = by.get("griffke02-1994")!;
    const career = cards.filter((c) => c.person === "griffke02");
    const t = realTraits(career, m);
    expect(t.peak).toBeGreaterThanOrEqual(24);
    expect(t.peak).toBeLessThanOrEqual(30);
    const a = develop(now, t, m, fit, new Rng("x"), { random: 1, real: { now, next } }, 2);
    const b = develop(now, t, m, fit, new Rng("x"), { random: 1, real: { now, next } }, 2);
    expect(a).toEqual(b);
    expect(a.age).toBe(now.age! + 1);
    expect(a.id).toBe("griffke02~2");
    expect(a.dyn).toEqual({ from: "griffke02-1993", season: 2 });
    expect(valid(a.bat!.rates)).toBe(true);
    // With no randomness and a full real next season, every outcome lands halfway between the real next card and the model's.
    const flat = develop(now, t, m, fit, new Rng("y"), { random: 0, real: { now, next } }, 2);
    const model = develop(now, t, m, fit, new Rng("y"), { random: 0 }, 2);
    const [tf, tm, tn] = [talentOf(flat.bat!), talentOf(model.bat!), talentOf(next.bat!)];
    const t0 = talentOf(now.bat!);
    for (const i of [0, 1, 6]) expect(tf[i]! - t0[i]!).toBeCloseTo(0.5 * (tn[i]! - t0[i]!) + 0.5 * (tm[i]! - t0[i]!), 3);
  });

  it("lets an old player fade and a young one grow, on average", () => {
    const dflt: DevTraits = { peak: m.peak, decline: m.peak, growth: 1, fade: 1, swing: 1 };
    const kOf = (c: Card) => c.bat!.rates[0]!, hrOf = (c: Card) => c.bat!.rates[6]!;
    const young = cards.filter((c) => c.age === 22 && c.bat && c.pos !== "P" && (c.pa ?? 0) >= 300).slice(0, 200);
    const old = cards.filter((c) => c.age === 35 && c.bat && c.pos !== "P" && (c.pa ?? 0) >= 300).slice(0, 200);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean(young.map((c) => kOf(develop(c, dflt, m, fit, new Rng(c.id), { random: 0 }, 2)) - kOf(c)))).toBeLessThan(0);
    expect(mean(old.map((c) => hrOf(develop(c, dflt, m, fit, new Rng(c.id), { random: 0 }, 2)) - hrOf(c)))).toBeLessThan(0);
    expect(goOnChance({ ...old[0]!, age: 45 }, m)).toBeLessThan(goOnChance({ ...old[0]!, age: 27 }, m));
  });

  it("makes prospects that are valid cards with names no real player had", () => {
    const src = prospectSource(cards, loadSpread(dir!)!);
    const real = new Set(cards.map((c) => c.name.toLowerCase()));
    const cls = draftClass(src, frame, m, fit, "t", { size: 60, season: 2, mix: { real: 1, random: 1, mix: 1 }, prefix: "g" });
    expect(cls).toHaveLength(60);
    expect(draftClass(src, frame, m, fit, "t", { size: 60, season: 2, mix: { real: 1, random: 1, mix: 1 }, prefix: "g" })).toEqual(cls);
    expect(new Set(cls.map((p) => p.card.id)).size).toBe(60);
    for (const p of cls) {
      const c = p.card;
      expect(real.has(c.name.toLowerCase())).toBe(false);
      expect(c.dyn?.gen).toBe(true);
      expect(c.age).toBeGreaterThanOrEqual(18);
      expect(c.age).toBeLessThanOrEqual(22);
      const s = c.bat ?? c.pit!;
      expect(valid(s.rates)).toBe(true);
      for (const v of Object.values(s.ratings)) { expect(v).toBeGreaterThanOrEqual(20); expect(v).toBeLessThanOrEqual(80); }
      expect(p.traits.decline).toBeGreaterThanOrEqual(p.traits.peak);
      expect(p.traits.ceiling?.bat ?? p.traits.ceiling?.pit).toHaveLength(7);
      if (p.kind !== "random") expect(p.comp).toBeTruthy();
    }
    // Each kind of prospect can be asked for.
    for (const kind of ["real", "random", "mix"] as const) {
      const p = makeProspect(src, frame, m, fit, new Rng(kind), { kind, role: "bat", person: `k-${kind}`, season: 1, taken: new Set() });
      expect(p.kind).toBe(kind);
      expect(p.card.bat).toBeTruthy();
      expect(p.card.def?.[p.card.pos]?.[0]).toBeTypeOf("number");
    }
  });
});
