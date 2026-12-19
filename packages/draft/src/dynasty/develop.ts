/**
 * Player development (D-162): one player, one offseason older.
 *
 * Every player carries traits: the age he peaks, the age his decline starts,
 * how fast he grows before the peak and how fast he fades after it, and how
 * much one season can swing him. A real player's traits come from his own
 * career; a generated player's are drawn (prospects.ts) along with his
 * ceiling, the card he grows toward.
 *
 * A season's change is two halves:
 *  - his real arc: while his real career lasts, the change from this real
 *    season to his next one (a short next season counts for less, since its
 *    card is mostly regressed to average);
 *  - the league's history: the average change at his age (aging.ts), moved to
 *    his own peak and decline ages and scaled by his growth or fade (a
 *    generated player grows toward his ceiling instead).
 * Then a random swing the size of history's spread at that age (scaled by the
 * league's randomness), so no two leagues age a player the same way.
 */
import { Rng } from "@prime/engine";
import type { Card, Pos } from "../types.js";
import { AGE_FROM, AGE_TO, TALENT, atAge, bandOf, ratesOf, talentOf, type AgingModel } from "./aging.js";
import { gradeBat, gradePit, type RatingFit } from "./ratings.js";

export interface DevTraits {
  /** Age at his peak. */
  peak: number;
  /** Age his decline starts (at least the peak). */
  decline: number;
  /** Growth before the peak: 1 = history's average pace. */
  growth: number;
  /** Decline after it: 1 = history's average pace. */
  fade: number;
  /** How far a season can swing him: 1 = typical. */
  swing: number;
  /** A generated player's talent at his peak, per side (log-ratios to the league), and his peak speed. */
  ceiling?: { bat?: number[]; pit?: number[]; speed?: number };
}

/** League randomness for development: 0 = by the book, 1 = history's spread, 2 = wild. */
export interface DevOptions {
  random: number;
  /** His real current and next seasons, while the real career lasts (real players only). */
  real?: { now: Card; next: Card };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sideWeight = (c: Card, side: "bat" | "pit") => side === "bat" ? (c.pa ?? 0) : (c.ip ?? 0) * 3 * (c.pit?.bfPerOut ?? 1.4);

/** How far into history's curve an age sits for this player: growth ages map onto the league's, decline ages onto its decline. */
function curveAge(age: number, t: DevTraits, m: AgingModel): { a: number; phase: "grow" | "hold" | "fade" } {
  if (age < t.peak) return { a: age + (m.peak - t.peak), phase: "grow" };
  if (age < t.decline) return { a: m.peak, phase: "hold" };
  return { a: m.peak + 1 + (age - t.decline), phase: "fade" };
}

/** Share of the gap to his ceiling a generated player at his peak closes in a season. */
export const HOLD_PULL = 0.35;

/** The model half of a side's change (no randomness). */
function modelDelta(cur: number[], side: "bat" | "pit", age: number, t: DevTraits, m: AgingModel): number[] {
  const { a, phase } = curveAge(age, t, m);
  const mean = atAge(m[side].mean, a);
  const ceil = t.ceiling?.[side];
  if (phase === "grow" && ceil) {
    // Close the gap to the ceiling over the years left before the peak, at his pace.
    const k = clamp(t.growth / Math.max(1, t.peak - age), 0, 1);
    return cur.map((x, i) => (ceil[i]! - x) * k);
  }
  // At his peak a generated player stays near his ceiling: a lucky or unlucky year partly wears off.
  if (phase === "hold") return ceil ? cur.map((x, i) => (ceil[i]! - x) * HOLD_PULL) : mean.map(() => 0);
  return mean.map((x) => x * (phase === "grow" ? t.growth : t.fade));
}

/** One normal draw (Box-Muller on the seeded stream). */
function normal(rng: Rng): number {
  const u = Math.max(1e-12, rng.next()), v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * How much of history's lasting swing a season draws, per side. The lasting
 * share is measured (aging.ts persist), but true-talent cards share a prior
 * from year to year, which makes the measure run high; tuned with the dynasty
 * bench so players built on real careers peak like those careers
 * (docs/DYNASTY.md).
 */
export const SWING = { bat: 0.5, pit: 1 };

/** The player one season older. `rng` should be forked per player and season. */
export function develop(c: Card, t: DevTraits, m: AgingModel, fit: RatingFit, rng: Rng, o: DevOptions, season: number): Card {
  const age = c.age ?? 27;
  const out: Card = { ...c, age: age + 1, posG: { ...c.posG } };
  const real = o.real;
  // A season's swing: history's spread at his age, only the lasting part of it (aging.ts persist), scaled by the league and by him.
  const swing = o.random * t.swing;
  for (const side of ["bat", "pit"] as const) {
    const s = c[side];
    if (!s) continue;
    const cur = talentOf(s);
    const md = modelDelta(cur, side, age, t, m);
    let rd: number[] | null = null, wr = 0;
    const rn = real?.next[side], rc = real?.now[side];
    if (rn && rc && real) {
      // A short next season is mostly regression to average: let it count for less.
      wr = 0.5 * clamp(Math.min(sideWeight(real.next, side), sideWeight(real.now, side)) / 400, 0, 1);
      const a = talentOf(rc), b = talentOf(rn);
      rd = b.map((x, i) => x - a[i]!);
    }
    const sd = atAge(m[side].sd, age), keep = m.persist[side];
    // The real arc already carries its own swing (wr of history's spread); draw only the rest.
    const left = (i: number) => Math.sqrt(Math.max(0, keep[i]! * (SWING[side] * swing) ** 2 - wr * wr));
    const next = cur.map((x, i) => x + wr * (rd?.[i] ?? 0) + (1 - wr) * md[i]! + left(i) * sd[i]! * normal(rng));
    const rates = ratesOf(next, s.base);
    if (side === "bat") {
      const bs = c.bat!;
      const { a, phase } = curveAge(age, t, m);
      const sm = phase === "hold" ? 0 : atAge(m.bat.speed, a) * (phase === "grow" ? t.growth : t.fade);
      const ceil = t.ceiling?.speed;
      const model = phase === "grow" && ceil !== undefined ? (ceil - bs.speed) * clamp(t.growth / Math.max(1, t.peak - age), 0, 1) : sm;
      const rs = real?.next.bat && real.now.bat ? real.next.bat.speed - real.now.bat.speed : 0;
      const speed = bs.speed + wr * rs + (1 - wr) * model + Math.sqrt(Math.max(0, 0.5 * (SWING.bat * swing) ** 2 - wr * wr)) * atAge(m.bat.speedSd, age) * normal(rng);
      const nb = { ...bs, rates, speed, sbAtt: bs.sbAtt * Math.exp(0.6 * (speed - bs.speed)) };
      out.bat = { ...nb, ratings: gradeBat(nb, fit) };
    } else {
      const ps = c.pit!;
      const { a, phase } = curveAge(age, t, m);
      // Outs per start: history's change once the decline starts; a real next season's when there is one.
      const dm = phase === "fade" ? atAge(m.pit.outs, a) * t.fade : 0;
      const ro = real?.now.pit?.startOuts && real.next.pit?.startOuts ? real.next.pit.startOuts - real.now.pit.startOuts : 0;
      const startOuts = ps.startOuts !== undefined ? clamp(ps.startOuts + wr * ro + (1 - wr) * dm, 6, 27) : undefined;
      const outRate = (r: readonly number[]) => r[0]! + r[7]!;
      const np = { ...ps, rates, ...(startOuts !== undefined ? { startOuts } : {}), bfPerOut: ps.bfPerOut * (outRate(ps.rates) / Math.max(0.05, outRate(rates))) };
      out.pit = { ...np, ratings: gradePit(np, fit) };
    }
  }
  // Fielding: history's change in a Defense grade at his age (the real next grade when there is one), on every position he plays.
  if (c.def) {
    const { a, phase } = curveAge(age, t, m);
    const dm = phase === "hold" ? 0 : atAge(m.def, a) * (phase === "grow" ? t.growth : t.fade);
    const def: NonNullable<Card["def"]> = {};
    const jitter = 2 * swing * normal(rng);
    for (const [p, g] of Object.entries(c.def) as [Pos, (number | null)[]][]) {
      const rn = real?.next.def?.[p]?.[0], rc = real?.now.def?.[p]?.[0];
      const step = typeof rn === "number" && typeof rc === "number" ? 0.5 * (rn - rc) + 0.5 * dm : dm;
      def[p] = g.map((x) => (typeof x === "number" ? clamp(Math.round(x + step + jitter), 20, 80) : x));
    }
    out.def = def;
  }
  out.id = `${c.person}~${season}`;
  out.dyn = { from: c.dyn?.from ?? c.id, season, ...(c.dyn?.gen ? { gen: true } : {}) };
  return out;
}

/** Odds he plays another season: history's share of players his age and quality who came back. */
export function goOnChance(c: Card, m: AgingModel): number {
  const age = c.age ?? 27;
  if (age >= AGE_TO) return 0;
  return atAge(m.goOn, age)[bandOf(c.war)]!;
}

/**
 * A real player's traits from his real career: the age of his best seasons,
 * how long he stayed there, and how fast he got there and fell away compared
 * with history. `career` is every real season of his, any order.
 */
export function realTraits(career: readonly Card[], m: AgingModel): DevTraits {
  const seasons = career.filter((c) => typeof c.age === "number").sort((a, b) => a.year - b.year);
  if (seasons.length < 3) return { peak: m.peak, decline: m.peak + 2, growth: 1, fade: 1, swing: 1 };
  const best = Math.max(...seasons.map((c) => c.war));
  const near = seasons.filter((c) => c.war >= 0.8 * best || c.war >= best - 1);
  const peak = clamp(Math.round(near.reduce((s, c) => s + c.age!, 0) / near.length), 22, 34);
  const decline = clamp(Math.max(peak, ...near.map((c) => c.age!)), peak, 37);
  const first = seasons[0]!, last = seasons[seasons.length - 1]!;
  // Against history's pace: about 0.3 WAR a year gained before the peak and lost after the decline starts (docs/DYNASTY.md).
  const pre = peak - first.age!, post = last.age! - decline;
  const growth = pre >= 2 ? clamp((best - first.war) / (0.3 * pre), 0.5, 1.8) : 1;
  const fade = post >= 2 ? clamp((best - last.war) / (0.3 * post), 0.4, 2) : 1;
  return { peak, decline, growth, fade, swing: 1 };
}

/** League-to-league randomness in traits: the same player can peak a year early or fade a little faster in another league. */
export function jitterTraits(t: DevTraits, rng: Rng, random: number): DevTraits {
  if (random <= 0) return t;
  const peak = clamp(Math.round(t.peak + random * normal(rng)), 21, 35);
  return {
    ...t,
    peak,
    decline: clamp(Math.round(t.decline + random * normal(rng)), peak, 38),
    growth: clamp(t.growth * Math.exp(0.15 * random * normal(rng)), 0.4, 2),
    fade: clamp(t.fade * Math.exp(0.15 * random * normal(rng)), 0.3, 2.2),
  };
}

export { AGE_FROM, TALENT };
export { normal as normalDraw };
