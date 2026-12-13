/**
 * Era translation (D-098): moving a card into another league's talent spread.
 *
 * A card's rates are measured against its own league (rate / base). That
 * ratio means different things in different eras: a hitter at 8x the league's
 * home-run rate in the 1920s AL or the 1940s Negro Leagues stood out from a
 * talent spread twice as wide as today's, because home runs were rare and a
 * few men hit nearly all of them. Played as 8x in a modern league (where the
 * spread is narrow) he hits 100+ home runs.
 *
 * So when a card plays in a league other than its own, each outcome's
 * log-ratio is scaled by how wide that outcome's true-talent spread is in the
 * target league compared with the card's own (talent_spread.csv, per league
 * and decade, from the ETL):
 *
 *   ratio' = ratio ^ clip((sd_target / sd_card)^LAMBDA, MIN, MAX)
 *
 * Every card keeps its shape and its rank (Ruth is still the home-run king);
 * only the size of the edge is put in the target's units. A card in its own
 * era-league is unchanged, so season replays (the validation suite) are not
 * touched. The card's base stays the same; only its rates move.
 */
import { leagueFamily, type BatSide, type Card, type PitSide } from "./types.js";

/** Outcomes the spread table covers, in card order (OUT is the remainder). */
export const SPREAD_OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR"] as const;

/** sd of true talent (relative deviation from league) per outcome, in SPREAD_OUTCOMES order. */
export type Spread = number[];

export interface SpreadTable {
  /** The reference spread: AL/NL 1990-2025, used for the all-time neutral league. */
  ref: { bat: Spread; pit: Spread };
  /** By "LG|decade" (e.g. "AL|1920"). */
  groups: Record<string, { bat?: Spread; pit?: Spread }>;
  /** By decade, every league pooled (a fallback for thin leagues). */
  decades: Record<string, { bat?: Spread; pit?: Spread }>;
}

/** 0 keeps raw ratios; 1 fully equalizes each outcome's spread. Chosen with docs/REGULARIZATION.md section 3. */
export const TRANSLATE_LAMBDA = 0.75;
export const TRANSLATE_CLIP: [number, number] = [0.35, 1.15];

/**
 * A Negro Leagues card playing in a major-league or neutral environment keeps
 * this share of its edge (in log space) on top of the spread translation
 * (D-123). Negro Leagues rosters were thinner, so a star's ratios against his
 * league overstate his edge against a major-league field; with the spread
 * alone they played a touch too well.
 */
export const NEGRO_LEAGUES_EDGE = 0.93;

export type Side = "bat" | "pit";

/** Below this league rate an outcome counts as unrecorded. */
export const MIN_BASE = 1e-4;

export function spreadFor(t: SpreadTable, lg: string, year: number, side: Side): Spread {
  const dec = Math.floor(year / 10) * 10;
  return t.groups[`${lg}|${dec}`]?.[side] ?? t.decades[String(dec)]?.[side] ?? t.ref[side];
}

/** Target league for translation: a real league-season, or the reference (all-time neutral, the modern game). */
export type TranslateTarget = { lg: string; year: number } | "ref";

function exponents(src: Spread, dst: Spread, lambda: number): number[] {
  return src.map((s, i) => {
    const d = dst[i]!;
    if (!(s > 0) || !(d > 0)) return 1;
    const f = Math.pow(d / s, lambda);
    return Math.min(TRANSLATE_CLIP[1], Math.max(TRANSLATE_CLIP[0], f));
  });
}

function side<T extends BatSide | PitSide>(s: T, f: number[]): T {
  const rates = s.rates.slice();
  let sum = 0;
  for (let i = 0; i < SPREAD_OUTCOMES.length; i++) {
    const r = rates[i]!, b = s.base[i]!;
    // An outcome the league didn't record (hit by pitch before 1884): no information, play it as average.
    if (!(b >= MIN_BASE)) rates[i] = b > 0 ? b : 0;
    else if (r > 0 && f[i] !== 1) rates[i] = b * Math.exp(f[i]! * Math.log(r / b));
    sum += rates[i]!;
  }
  // OUT is the remainder; keep at least 5% of PA as outs, then renormalize.
  rates[7] = Math.max(0.05, 1 - sum);
  const tot = sum + rates[7]!;
  for (let i = 0; i < rates.length; i++) rates[i] = rates[i]! / tot;
  return { ...s, rates };
}

const unrecorded = (s?: BatSide | PitSide) => !!s && s.base.some((b, i) => i < 7 && !(b >= MIN_BASE) && (s.rates[i] ?? 0) !== b);

/** Translate cards into the target league's talent spread. Cards already in the target's league-decade come back unchanged. */
export function translateCards(cards: Card[], table: SpreadTable, target: TranslateTarget, lambda = TRANSLATE_LAMBDA): Card[] {
  if (lambda === 0) return cards;
  const dst = (sd: Side) => (target === "ref" ? table.ref[sd] : spreadFor(table, target.lg, target.year, sd));
  const dBat = dst("bat"), dPit = dst("pit");
  const memo = new Map<string, { bat: number[]; pit: number[] }>();
  const intoMajors = target === "ref" || leagueFamily(target.lg) === "mlb";
  return cards.map((c) => {
    const key = `${c.lg}|${Math.floor(c.year / 10)}`;
    let f = memo.get(key);
    if (!f) {
      const k = intoMajors && leagueFamily(c.lg) === "negro" ? NEGRO_LEAGUES_EDGE : 1;
      f = { bat: exponents(spreadFor(table, c.lg, c.year, "bat"), dBat, lambda).map((x) => x * k), pit: exponents(spreadFor(table, c.lg, c.year, "pit"), dPit, lambda).map((x) => x * k) };
      memo.set(key, f);
    }
    if (f.bat.every((x) => x === 1) && f.pit.every((x) => x === 1) && !unrecorded(c.bat) && !unrecorded(c.pit)) return c;
    return { ...c, bat: c.bat ? side(c.bat, f.bat) : c.bat, pit: c.pit ? side(c.pit, f.pit) : c.pit };
  });
}

/** Build the table from talent_spread.csv rows (lgID, dec, outcome, v, N, side). */
export function spreadTable(rows: { lgID: string; dec: number; outcome: string; v: number; N: number; side: string }[], refLeagues = ["AL", "NL"], refFrom = 1990): SpreadTable {
  const idx = (o: string) => SPREAD_OUTCOMES.indexOf(o as (typeof SPREAD_OUTCOMES)[number]);
  const groups: SpreadTable["groups"] = {};
  const acc = new Map<string, { v: number[]; n: number[] }>();
  const refAcc = { bat: { v: [0, 0, 0, 0, 0, 0, 0], n: [0, 0, 0, 0, 0, 0, 0] }, pit: { v: [0, 0, 0, 0, 0, 0, 0], n: [0, 0, 0, 0, 0, 0, 0] } };
  for (const r of rows) {
    const i = idx(r.outcome);
    if (i < 0 || (r.side !== "bat" && r.side !== "pit")) continue;
    const sd = r.side as Side;
    const g = (groups[`${r.lgID}|${r.dec}`] ??= {});
    (g[sd] ??= [0, 0, 0, 0, 0, 0, 0])[i] = Math.sqrt(r.v);
    const dk = `${r.dec}|${sd}`;
    const a = acc.get(dk) ?? { v: [0, 0, 0, 0, 0, 0, 0], n: [0, 0, 0, 0, 0, 0, 0] };
    a.v[i]! += r.v * r.N; a.n[i]! += r.N;
    acc.set(dk, a);
    if (refLeagues.includes(r.lgID) && r.dec >= refFrom) { refAcc[sd].v[i]! += r.v * r.N; refAcc[sd].n[i]! += r.N; }
  }
  const decades: SpreadTable["decades"] = {};
  for (const [k, a] of acc) {
    const [dec, sd] = k.split("|") as [string, Side];
    (decades[dec] ??= {})[sd] = a.v.map((v, i) => Math.sqrt(v / Math.max(a.n[i]!, 1)));
  }
  const ref = { bat: refAcc.bat.v.map((v, i) => Math.sqrt(v / Math.max(refAcc.bat.n[i]!, 1))), pit: refAcc.pit.v.map((v, i) => Math.sqrt(v / Math.max(refAcc.pit.n[i]!, 1))) };
  return { ref, groups, decades };
}
