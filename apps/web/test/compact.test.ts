import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repriceForSim } from "@prime/draft";
import { buildDir } from "@prime/draft/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";

const dir = buildDir();
const ctxOf = () => {
  const p = JSON.parse(readFileSync(join(dir!, "packs", "2019.json"), "utf8")).leagues.AL;
  return { ctx: { rates: p.rates, pitRates: p.pitRates, pitcherBatRates: p.pitcherBatRates, roePerBipOut: p.roePerBipOut, wpPbBkPerPA: p.wpPbBkPerPA, sbPerPA: p.sbPerPA, gidpPerPA: p.gidpPerPA, startOuts: p.startOuts, reliefOutsPerApp: p.reliefOutsPerApp, bfPerOut: p.bfPerOut }, rpg: p.rPerG as number };
};

describe.skipIf(!dir)("browser pool format (D-097)", () => {
  const cards = dir ? (JSON.parse(readFileSync(join(dir, "season_pool.json"), "utf8")).cards as WebCard[]) : [];
  const back = decodePool(JSON.parse(JSON.stringify(encodePool(cards, { dataset: "t", mode: "season" }))));

  it("round-trips every card: identity, labels and counts exactly; rates within 1%", () => {
    expect(back.length).toBe(cards.length);
    let worst = 0;
    for (let i = 0; i < cards.length; i++) {
      const a = cards[i]!, b = back[i]!;
      expect([b.id, b.person, b.name, b.year, b.pos, b.lg, b.bats, b.throws, b.team, b.twoWay, b.age, b.ovr, b.pa]).toEqual([a.id, a.person, a.name, a.year, a.pos, a.lg, a.bats, a.throws, a.team, a.twoWay, a.age, a.ovr, a.pa]);
      expect(b.stints).toEqual(a.stints);
      expect(b.posG).toEqual(a.posG);
      expect(b.spot).toBe(a.spot);
      expect(b.salary).toBeCloseTo(a.salary, 2);
      expect(b.war).toBeCloseTo(a.war, 3);
      if (a.ip !== undefined) expect(Math.abs(b.ip! - a.ip)).toBeLessThan(0.035); // stored as outs; the build rounds some IP to 0.1
      for (const k of ["ab", "h", "hr", "bb", "so", "sb"] as const) expect(b.line?.[k]).toBe(a.line?.[k]);
      if (a.line?.ab) expect(Math.abs(b.line!.avg! - a.line.avg!)).toBeLessThanOrEqual(0.0015);
      for (const k of ["w", "l", "sv", "so"] as const) expect(b.pline?.[k]).toBe(a.pline?.[k]);
      for (const k of ["g", "cs", "hbp", "sf", "gidp", "opsPlus"] as const) expect(b.line?.[k]).toBe(a.line?.[k]);
      for (const k of ["cg", "sho", "er", "bf", "eraPlus"] as const) expect(b.pline?.[k]).toBe(a.pline?.[k]);
      if (a.pline?.fip !== undefined) expect(Math.abs(b.pline!.fip! - a.pline.fip)).toBeLessThanOrEqual(0.0051);
      expect(b.bio).toEqual(a.bio);
      for (const side of ["bat", "pit"] as const) {
        const x = a[side], y = b[side];
        expect(!!y).toBe(!!x);
        if (!x || !y) continue;
        expect(y.ratings).toEqual(x.ratings);
        expect(y.rates.reduce((s, r) => s + r, 0)).toBeCloseTo(1, 6);
        for (let k = 0; k < 7; k++) {
          const floor = Math.max(x.base[k]!, 1e-4) * 0.005 + 1e-9;
          worst = Math.max(worst, Math.abs(y.rates[k]! - x.rates[k]!) / floor);
        }
      }
      expect(b.def).toEqual(a.def);
    }
    expect(worst).toBeLessThanOrEqual(1.01);
  });

  it("prices the same: sim value from decoded cards matches the original", () => {
    const { ctx, rpg } = ctxOf();
    const opts = { runsPerGame: rpg, teams: 12, curve: [0.5, 3.6, 0.03] as [number, number, number], usage: { cap: 1.25, games: 162, rotation: 5 } };
    const a = repriceForSim(cards, ctx, opts), b = repriceForSim(back, ctx, opts);
    let max = 0, sum = 0;
    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i]!.salary - b[i]!.salary); max = Math.max(max, d); sum += d; }
    console.log(`sim price drift from 1% rate steps: mean $${(sum / a.length).toFixed(3)}M, max $${max.toFixed(2)}M`);
    expect(sum / a.length).toBeLessThan(0.05);
    expect(max).toBeLessThan(0.6);
  });
});
