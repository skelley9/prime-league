/**
 * 20-80 ratings for a card whose rates changed (a player who aged, or one who
 * was made up). The ETL grades every real card from its rates against its
 * league with one linear scale per rating (etl/prime_etl/value.py); this fits
 * the same lines back from the real cards, so a grown or generated card is
 * graded exactly like a real one with the same rates.
 */
import type { BatSide, Card, HitterRating, PitSide, PitcherRating } from "../types.js";

const lr = (a: number, b: number) => Math.log(Math.max(a, 1e-6) / Math.max(b, 1e-6));
const hitsBip = (r: readonly number[]) => (r[3]! + r[4]! + r[5]!) / Math.max(1e-9, r[3]! + r[4]! + r[5]! + r[7]!);
const xb = (r: readonly number[]) => (r[4]! + 2 * r[5]! + 3 * r[6]!) / Math.max(1e-9, 1 - r[0]! - r[1]! - r[2]!);

/** The measure each rating is a linear scale of. */
const BAT_X: Record<Exclude<HitterRating, never>, (s: BatSide) => number> = {
  contact: (s) => lr(hitsBip(s.rates), hitsBip(s.base)),
  power: (s) => lr(xb(s.rates), xb(s.base)),
  eye: (s) => lr(s.rates[1]! + s.rates[2]!, s.base[1]! + s.base[2]!),
  avoid_k: (s) => -lr(s.rates[0]!, s.base[0]!),
  speed: (s) => s.speed,
};
const PIT_X: Record<Exclude<PitcherRating, "stamina">, (s: PitSide) => number> = {
  stuff: (s) => lr(s.rates[0]!, s.base[0]!),
  control: (s) => -lr(s.rates[1]! + s.rates[2]!, s.base[1]! + s.base[2]!),
  hr_avoid: (s) => -lr(s.rates[6]!, s.base[6]!),
  contact_mgmt: (s) => -lr(hitsBip(s.rates), hitsBip(s.base)),
};

/** rating = a * x + b, per rating. */
export type RatingFit = Record<string, [number, number]>;

function line(xs: number[], ys: number[]): [number, number] {
  const n = xs.length;
  if (n < 2) return [10, 50];
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]!; sy += ys[i]!; }
  const mx = sx / n, my = sy / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i]! - mx) * (ys[i]! - my); sxx += (xs[i]! - mx) ** 2; }
  const a = sxx > 0 ? sxy / sxx : 0;
  return [a, my - a * mx];
}

/** Fit the rating lines from real cards (ratings off the 20/80 clip only). */
export function fitRatings(cards: readonly Card[]): RatingFit {
  const fit: RatingFit = {};
  for (const [k, f] of Object.entries(BAT_X)) {
    const xs: number[] = [], ys: number[] = [];
    for (const c of cards) { const r = c.bat?.ratings[k as HitterRating]; if (c.bat && typeof r === "number" && r > 21 && r < 79) { xs.push(f(c.bat)); ys.push(r); } }
    fit[`bat.${k}`] = line(xs, ys);
  }
  for (const [k, f] of Object.entries(PIT_X)) {
    const xs: number[] = [], ys: number[] = [];
    for (const c of cards) { const r = c.pit?.ratings[k as PitcherRating]; if (c.pit && typeof r === "number" && r > 21 && r < 79) { xs.push(f(c.pit)); ys.push(r); } }
    fit[`pit.${k}`] = line(xs, ys);
  }
  return fit;
}

const grade = (x: number, [a, b]: [number, number]) => Math.max(20, Math.min(80, Math.round(a * x + b)));

export function gradeBat(s: BatSide, fit: RatingFit): BatSide["ratings"] {
  const out: BatSide["ratings"] = {};
  for (const [k, f] of Object.entries(BAT_X)) { const l = fit[`bat.${k}`]; if (l) out[k as HitterRating] = grade(f(s), l); }
  return out;
}

export function gradePit(s: PitSide, fit: RatingFit): PitSide["ratings"] {
  const out: PitSide["ratings"] = {};
  for (const [k, f] of Object.entries(PIT_X)) { const l = fit[`pit.${k}`]; if (l) out[k as PitcherRating] = grade(f(s), l); }
  // Stamina is absolute (etl value.py): 20 = one inning an outing, 80 = nine.
  const outs = s.startOuts ?? s.reliefOuts ?? 3;
  out.stamina = Math.max(20, Math.min(80, Math.round(20 + (60 * (outs - 3)) / 24)));
  return out;
}

/** Overall on the 20-80 scale from WAR per 162 (etl value.py overall_rating, D-147). */
export const overallOf = (war: number) => Math.max(20, Math.min(80, Math.round(war <= 6 ? 50 + 5 * (war - 2) : 70 + 2.5 * (war - 6))));
