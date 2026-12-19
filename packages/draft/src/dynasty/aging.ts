/**
 * How players age, measured from history (D-162). For every pair of real
 * seasons a player played back to back, the change in his true-talent card
 * from one year to the next, by his age: each outcome's log-ratio to his
 * league (so era and league drop out), his speed, his outs per start and his
 * fielding grade. Weighted by the smaller of the two seasons' playing time,
 * and smoothed across neighboring ages.
 *
 * This is the "delta method": it sees only players who came back, so it
 * understates decline a little (the ones who fell off a cliff retired).
 * docs/DYNASTY.md has the measured curves and the misses.
 */
import { MIN_BASE } from "../translate.js";
import type { Card } from "../types.js";

/** Outcomes a talent vector covers, in card order: K BB HBP 1B 2B 3B HR (OUT is what's left). */
export const TALENT = 7;
export const AGE_FROM = 17;
export const AGE_TO = 46;
const AGES = AGE_TO - AGE_FROM + 1;

/** A side's talent: each outcome's log-ratio to the league the card was measured in. 0 = league average. */
export function talentOf(s: { rates: readonly number[]; base: readonly number[] }): number[] {
  const t: number[] = [];
  for (let i = 0; i < TALENT; i++) {
    const r = s.rates[i]!, b = s.base[i]!;
    t.push(b >= MIN_BASE && r > 0 ? Math.log(r / b) : 0);
  }
  return t;
}

/** Rates from a talent vector against a base: OUT is the remainder (at least 5% of PA), the whole normalized. */
export function ratesOf(t: readonly number[], base: readonly number[]): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < TALENT; i++) {
    const b = base[i]!;
    const r = b >= MIN_BASE ? b * Math.exp(Math.max(-4, Math.min(4, t[i]!))) : Math.max(0, b);
    out.push(r);
    sum += r;
  }
  out.push(Math.max(0.05, 1 - sum));
  const tot = sum + out[TALENT]!;
  return out.map((r) => r / tot);
}

export interface SideCurve {
  /** By age (index age - AGE_FROM): the mean one-year change per outcome, and its spread among players. */
  mean: number[][];
  sd: number[][];
  /** Weight behind each age (plate appearances or batters faced). */
  weight: number[];
}

export interface AgingModel {
  bat: SideCurve & { speed: number[]; speedSd: number[] };
  pit: SideCurve & { outs: number[] };
  /** One-year change in a fielder's Defense grade (20-80 points) by age. */
  def: number[];
  /** The age after which, on average, a hitter's value starts to fall (the one-year WAR change crosses zero). */
  peak: number;
  /**
   * Share of history's year-to-year spread that is real, lasting change, per
   * outcome: the rest is the noise in measuring each season (it shows up as a
   * change that undoes itself the next year). From back-to-back-to-back
   * seasons: lasting variance = var(change) + 2 cov(change, next change).
   */
  persist: { bat: number[]; pit: number[] };
  /** Share of players with a next season, by age and by how good they were: [age][band], bands < 0, 0-2, 2-4, 4+ WAR per 162. */
  goOn: number[][];
}

export const WAR_BANDS = [0, 2, 4];
export const bandOf = (war: number) => WAR_BANDS.filter((b) => war >= b).length;

const zeros = (n: number) => Array.from({ length: n }, () => 0);
const grid = (n: number, m: number) => Array.from({ length: n }, () => zeros(m));
const ageIx = (age: number) => Math.max(0, Math.min(AGES - 1, Math.round(age) - AGE_FROM));

/** Smooth a per-age series (1-2-1 weights across ages, by weight), filling thin ages from their neighbors. */
function smooth(sum: number[][], sq: number[][], w: number[], minW: number): { mean: number[][]; sd: number[][] } {
  const k = sum[0]!.length;
  const mean = grid(AGES, k), sd = grid(AGES, k);
  for (let a = 0; a < AGES; a++) {
    // Widen the window until it holds enough weight.
    for (let r = 1; r < AGES; r++) {
      let W = 0;
      const s = zeros(k), q = zeros(k);
      for (let b = Math.max(0, a - r); b <= Math.min(AGES - 1, a + r); b++) {
        const f = b === a ? 2 : 1;
        W += f * w[b]!;
        for (let i = 0; i < k; i++) { s[i]! += f * sum[b]![i]!; q[i]! += f * sq[b]![i]!; }
      }
      if (W >= minW || r === AGES - 1) {
        for (let i = 0; i < k; i++) {
          const m = W > 0 ? s[i]! / W : 0;
          mean[a]![i] = m;
          sd[a]![i] = W > 0 ? Math.sqrt(Math.max(0, q[i]! / W - m * m)) : 0;
        }
        break;
      }
    }
  }
  return { mean, sd };
}

/** Measure the aging model from a season pool (every real player-season). */
export function buildAging(cards: readonly Card[]): AgingModel {
  const by = new Map<string, Card>();
  for (const c of cards) by.set(`${c.person}|${c.year}`, c);
  const K = TALENT + 1;
  const bat = { sum: grid(AGES, K), sq: grid(AGES, K), w: zeros(AGES) };
  const pit = { sum: grid(AGES, K), sq: grid(AGES, K), w: zeros(AGES) };
  const def = { sum: zeros(AGES), w: zeros(AGES) };
  const war = { sum: zeros(AGES), w: zeros(AGES) };
  const go = { yes: grid(AGES, 4), all: grid(AGES, 4) };
  const lastYear = cards.reduce((m, c) => Math.max(m, c.year), 0);
  // Three seasons in a row: the two changes' variance and covariance, per outcome.
  const tri = { bat: { v: zeros(TALENT), c: zeros(TALENT), w: 0 }, pit: { v: zeros(TALENT), c: zeros(TALENT), w: 0 } };
  for (const c of cards) {
    if (c.age === undefined || c.age === null) continue;
    const a = ageIx(c.age);
    const n = by.get(`${c.person}|${c.year + 1}`);
    if (c.year < lastYear) {
      const b = bandOf(c.war);
      go.all[a]![b]! += 1;
      // Back within two seasons counts as going on (a war, an injury, a year in another league).
      if (n || by.has(`${c.person}|${c.year + 2}`)) go.yes[a]![b]! += 1;
    }
    if (!n) continue;
    const n2 = by.get(`${c.person}|${c.year + 2}`);
    for (const side of ["bat", "pit"] as const) {
      const x = c[side], y = n[side], z = n2?.[side];
      if (!x || !y || !z || (side === "bat" && c.pos === "P")) continue;
      const amt = (k: Card) => (side === "bat" ? (k.pa ?? 0) : (k.ip ?? 0) * 4.2);
      const w = Math.min(amt(c), amt(n), amt(n2!));
      if (w < (side === "bat" ? 200 : 150)) continue;
      const a0 = talentOf(x), a1 = talentOf(y), a2 = talentOf(z), T3 = tri[side];
      for (let i = 0; i < TALENT; i++) { const d1 = a1[i]! - a0[i]!, d2 = a2[i]! - a1[i]!; T3.v[i]! += w * (d1 * d1 + d2 * d2) / 2; T3.c[i]! += w * d1 * d2; }
      T3.w += w;
    }
    if (c.bat && n.bat && c.pos !== "P") {
      const w = Math.min(c.pa ?? 0, n.pa ?? 0);
      if (w >= 50) {
        const t0 = talentOf(c.bat), t1 = talentOf(n.bat);
        const d = [...t1.map((x, i) => x - t0[i]!), n.bat.speed - c.bat.speed];
        for (let i = 0; i < K; i++) { bat.sum[a]![i]! += w * d[i]!; bat.sq[a]![i]! += w * d[i]! * d[i]!; }
        bat.w[a]! += w;
        war.sum[a]! += w * ((n.batWar ?? n.war) - (c.batWar ?? c.war));
        war.w[a]! += w;
        const g0 = c.def?.[c.pos]?.[0], g1 = n.def?.[c.pos]?.[0];
        if (typeof g0 === "number" && typeof g1 === "number") { def.sum[a]! += w * (g1 - g0); def.w[a]! += w; }
      }
    }
    if (c.pit && n.pit) {
      const w = Math.min(c.ip ?? 0, n.ip ?? 0) * 3 * (c.pit.bfPerOut || 1.4);
      if (w >= 60) {
        const t0 = talentOf(c.pit), t1 = talentOf(n.pit);
        const o0 = c.pit.startOuts, o1 = n.pit.startOuts;
        const d = [...t1.map((x, i) => x - t0[i]!), o0 && o1 ? o1 - o0 : 0];
        for (let i = 0; i < K; i++) { pit.sum[a]![i]! += w * d[i]!; pit.sq[a]![i]! += w * d[i]! * d[i]!; }
        pit.w[a]! += w;
      }
    }
  }
  const b = smooth(bat.sum, bat.sq, bat.w, 60000);
  const p = smooth(pit.sum, pit.sq, pit.w, 60000);
  const d = smooth(def.sum.map((x) => [x]), def.sum.map(() => [0]), def.w, 60000);
  const wr = smooth(war.sum.map((x) => [x]), war.sum.map(() => [0]), war.w, 60000);
  let peak = 27;
  for (let a = ageIx(22); a < ageIx(34); a++) if (wr.mean[a]![0]! <= 0) { peak = a + AGE_FROM; break; }
  const goOn = go.all.map((row, a) => row.map((_, j) => {
    // Thin cells borrow from their neighbors by age.
    let y = 0, t = 0;
    for (let r = 0; r < AGES && t < 40; r++) for (const x of r ? [a - r, a + r] : [a]) if (x >= 0 && x < AGES) { y += go.yes[x]![j]!; t += go.all[x]![j]!; }
    return t > 0 ? y / t : 0.5;
  }));
  const persist = (T3: { v: number[]; c: number[]; w: number }) => T3.v.map((v, i) => (v > 0 ? Math.min(1, Math.max(0, (v + 2 * T3.c[i]!) / v)) : 0));
  return {
    persist: { bat: persist(tri.bat), pit: persist(tri.pit) },
    bat: { mean: b.mean.map((m) => m.slice(0, TALENT)), sd: b.sd.map((m) => m.slice(0, TALENT)), weight: bat.w, speed: b.mean.map((m) => m[TALENT]!), speedSd: b.sd.map((m) => m[TALENT]!) },
    pit: { mean: p.mean.map((m) => m.slice(0, TALENT)), sd: p.sd.map((m) => m.slice(0, TALENT)), weight: pit.w, outs: p.mean.map((m) => m[TALENT]!) },
    def: d.mean.map((m) => m[0]!),
    peak,
    goOn,
  };
}

/** The model's row for an age (ages past the ends use the end rows). */
export const atAge = <T,>(rows: readonly T[], age: number): T => rows[ageIx(age)]!;
