/**
 * What a card is like, in two currencies: 20-80 grades as z-scores (50 = 0,
 * 60 = +1) and a projection of the card into one common modern run
 * environment, so a 1911 hitter and a 2011 hitter can be compared on
 * "home runs per 600 PA" without either era's context getting in the way.
 */
import { O, type Card, type HitterRating, type PitcherRating } from "./types.js";

/** A typical modern league (per PA): K BB HBP 1B 2B 3B HR OUT. */
export const REFERENCE_RATES = [0.223, 0.085, 0.011, 0.142, 0.045, 0.005, 0.034, 0.455];

export const z = (grade: number | undefined) => (grade === undefined || grade === null ? 0 : (grade - 50) / 10);
export const hz = (c: Card, k: HitterRating) => z(c.bat?.ratings[k]);
export const pz = (c: Card, k: PitcherRating) => z(c.pit?.ratings[k]);

/** The card's rates moved into the reference environment (sums to 1). */
export function projected(side: { rates: number[]; base: number[] } | undefined): number[] | null {
  if (!side) return null;
  // Same guards as the engine: an unrecorded outcome plays average, and no ratio past 1/20x or 20x.
  const ratio = (i: number) => { const b = side.base[i] ?? 0; if (!(b >= 1e-4)) return 1; return Math.min(20, Math.max(0.05, (side.rates[i] ?? 0) / b)); };
  const p = REFERENCE_RATES.map((r, i) => (i === O.OUT ? 0 : r * ratio(i)));
  const nonOut = p.reduce((a, b) => a + b, 0);
  p[O.OUT] = Math.max(1 - nonOut, 0.2);
  const s = p.reduce((a, b) => a + b, 0);
  return p.map((x) => x / s);
}

export interface HitterProfile {
  obp: number;
  slg: number;
  /** wOBA-style run value per PA in the reference environment. */
  woba: number;
  hr600: number;
  k600: number;
  bb600: number;
  sbAtt: number;
}

const W = { BB: 0.69, HBP: 0.72, B1: 0.89, B2: 1.27, B3: 1.62, HR: 2.1 };

export function hitterProfile(c: Card): HitterProfile | null {
  const p = projected(c.bat);
  if (!p) return null;
  const on = p[O.BB]! + p[O.HBP]! + p[O.B1]! + p[O.B2]! + p[O.B3]! + p[O.HR]!;
  const ab = 1 - p[O.BB]! - p[O.HBP]!;
  const tb = p[O.B1]! + 2 * p[O.B2]! + 3 * p[O.B3]! + 4 * p[O.HR]!;
  return {
    obp: on,
    slg: tb / Math.max(ab, 1e-9),
    woba: W.BB * p[O.BB]! + W.HBP * p[O.HBP]! + W.B1 * p[O.B1]! + W.B2 * p[O.B2]! + W.B3 * p[O.B3]! + W.HR * p[O.HR]!,
    hr600: 600 * p[O.HR]!,
    k600: 600 * p[O.K]!,
    bb600: 600 * p[O.BB]!,
    sbAtt: c.bat?.sbAtt ?? 0,
  };
}

export interface PitcherProfile {
  k9: number;
  bb9: number;
  hr9: number;
  /** Run value allowed per PA (lower is better). */
  woba: number;
}

export function pitcherProfile(c: Card): PitcherProfile | null {
  const p = projected(c.pit);
  if (!p) return null;
  const perOut = 1 / Math.max(p[O.OUT]! + p[O.K]!, 0.3);
  return {
    k9: 27 * p[O.K]! * perOut,
    bb9: 27 * p[O.BB]! * perOut,
    hr9: 27 * p[O.HR]! * perOut,
    woba: W.BB * p[O.BB]! + W.HBP * p[O.HBP]! + W.B1 * p[O.B1]! + W.B2 * p[O.B2]! + W.B3 * p[O.B3]! + W.HR * p[O.HR]!,
  };
}
