/**
 * "Plays most like": the real park-seasons nearest a design, by how they
 * play (log factors, weighted toward what decides games).
 */
import type { ParkFactors } from "./model.js";

export type FactorName = "R" | "HR" | "2B" | "3B" | "1B" | "K" | "BB";

/** One real park over a span of seasons. */
export interface RealPark {
  key: string;
  name: string;
  city?: string;
  league: "mlb" | "nel";
  from: number;
  to: number;
  games: number;
  f: Record<FactorName, number>;
  /** Splits from play-by-play (D-120), where Retrosheet has it: majors parks, 1900s on. */
  s?: ParkSplits;
}

/**
 * How a park plays by field and by hand, as factors (1 = average): home runs
 * to left, center and right; run value for left- and right-handed batters and
 * pitchers; home runs for left- and right-handed batters.
 */
export interface ParkSplits { LF: number; CF: number; RF: number; LHB: number; RHB: number; LHP: number; RHP: number; HRL: number; HRR: number }

const WEIGHT: Record<FactorName, number> = { R: 2, HR: 1.5, "2B": 1, "3B": 0.6, "1B": 1, K: 1, BB: 0.5 };

export function distance(a: Record<FactorName, number>, b: Record<FactorName, number>): number {
  let d = 0;
  for (const k of Object.keys(WEIGHT) as FactorName[]) d += WEIGHT[k] * Math.log(a[k] / b[k]) ** 2;
  return Math.sqrt(d);
}

/** The `n` nearest real parks (one span per park), nearest first, with a 0-100 likeness. */
export function playsLike(pf: ParkFactors, catalog: RealPark[], n = 3): { park: RealPark; likeness: number }[] {
  const me = pf.named;
  const best = new Map<string, { park: RealPark; d: number }>();
  for (const park of catalog) {
    const d = distance(me, park.f);
    const cur = best.get(park.key);
    if (!cur || d < cur.d) best.set(park.key, { park, d });
  }
  return [...best.values()].sort((a, b) => a.d - b.d).slice(0, n)
    .map(({ park, d }) => ({ park, likeness: Math.round(100 * Math.exp(-d / 0.15)) }));
}
