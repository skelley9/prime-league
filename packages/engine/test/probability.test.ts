import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, HR, K, N_OUTCOMES, paProbabilities, type BattingCard, type PitchingCard } from "../src/index.js";
import { CTX_2019 } from "./helpers.js";

const neutral = { batterHand: "B" as const, pitcherHand: "R" as const, homeSign: 0, overStamina: 0 };
const avgBat: BattingCard = { rates: CTX_2019.rates, base: CTX_2019.rates, speed: 0, sbAtt: 0, sbSucc: 0.7 };
const avgPit: PitchingCard = { rates: CTX_2019.rates, base: CTX_2019.rates, bfPerOut: 1.4 };

describe("paProbabilities", () => {
  it("sums to 1", () => {
    const p = paProbabilities(avgBat, avgPit, CTX_2019, neutral, DEFAULT_CONFIG);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it("average batter vs average pitcher reproduces the league", () => {
    const p = paProbabilities(avgBat, avgPit, CTX_2019, neutral, DEFAULT_CONFIG);
    for (let i = 0; i < N_OUTCOMES; i++) expect(p[i]).toBeCloseTo(CTX_2019.rates[i]!, 10);
  });

  it("is the classic odds ratio when all weights are 1", () => {
    const cfg = { ...DEFAULT_CONFIG, pitcherWeights: new Array(8).fill(1), eraWeight: 1 };
    const b = [...CTX_2019.rates];
    b[HR] = b[HR]! * 2;
    const p = [...CTX_2019.rates];
    p[K] = p[K]! * 1.5;
    const bat = { ...avgBat, rates: norm(b) };
    const pit = { ...avgPit, rates: norm(p) };
    const out = paProbabilities(bat, pit, CTX_2019, neutral, cfg);
    const L = CTX_2019.rates;
    const w = L.map((l, i) => (bat.rates[i]! * pit.rates[i]!) / l);
    const s = w.reduce((a, c) => a + c, 0);
    for (let i = 0; i < N_OUTCOMES; i++) expect(out[i]).toBeCloseTo(w[i]! / s, 12);
  });

  it("era weight 1 ignores the target context's level for relative talent", () => {
    // A batter who doubled his league's HR rate keeps a 2x HR ratio in a new context.
    const oldLg = norm([0.08, 0.08, 0.005, 0.18, 0.04, 0.01, 0.005, 0.6]);
    const r = [...oldLg];
    r[HR] = r[HR]! * 2;
    const bat = { ...avgBat, rates: norm(r), base: oldLg };
    const out = paProbabilities(bat, avgPit, CTX_2019, neutral, { ...DEFAULT_CONFIG, eraWeight: 1 });
    expect(out[HR]! / CTX_2019.rates[HR]!).toBeGreaterThan(1.85);
    const raw = paProbabilities(bat, avgPit, CTX_2019, neutral, { ...DEFAULT_CONFIG, eraWeight: 0 });
    expect(raw[HR]!).toBeLessThan(CTX_2019.rates[HR]! * 0.5);
  });

  it("platoon advantage raises HR and lowers K for a lefty vs a righty", () => {
    const bat = { ...avgBat };
    const adv = paProbabilities(bat, avgPit, CTX_2019, { ...neutral, batterHand: "L", pitcherHand: "R" }, DEFAULT_CONFIG);
    const dis = paProbabilities(bat, avgPit, CTX_2019, { ...neutral, batterHand: "L", pitcherHand: "L" }, DEFAULT_CONFIG);
    expect(adv[HR]!).toBeGreaterThan(dis[HR]!);
    expect(adv[K]!).toBeLessThan(dis[K]!);
  });

  it("park factors shift the outcome", () => {
    const pf = [1, 1, 1, 1, 1, 1, 1.3, 1];
    const p = paProbabilities(avgBat, avgPit, CTX_2019, { ...neutral, park: pf }, DEFAULT_CONFIG);
    expect(p[HR]! / CTX_2019.rates[HR]!).toBeGreaterThan(1.25);
  });

  it("extreme parks (custom-park limits off, D-096, D-103) still give valid probabilities", () => {
    // D-103: limits off has no caps. Everest in a gale (HR 9x), a 200-ft wall (HR 0), and worse.
    for (const pf of [[0.25, 4, 1, 4, 4, 4, 4, 1], [4, 0.25, 1, 0.25, 0.25, 0.25, 0.25, 1], [1, 1, 1, 1, 1, 1, 4, 0.25], [0.5, 1.2, 1, 1.4, 1.7, 3.3, 9.1, 1], [1, 1, 1, 0.9, 0.8, 0.5, 0, 1], [0, 0, 1, 0, 0, 0, 0, 1], [40, 40, 1, 40, 40, 40, 40, 1]]) {
      const big = { ...avgBat, rates: norm([0.1, 0.15, 0.01, 0.2, 0.08, 0.02, 0.09, 0.35]) };
      const p = paProbabilities(big, avgPit, CTX_2019, { ...neutral, park: pf, batterHand: "L" }, DEFAULT_CONFIG);
      expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      for (const x of p) expect(x >= 0 && x <= 1 && Number.isFinite(x)).toBe(true);
    }
  });
});

function norm(a: number[]): number[] {
  const s = a.reduce((x, y) => x + y, 0);
  return a.map((x) => x / s);
}
