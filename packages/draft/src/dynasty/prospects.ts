/**
 * Generated players (D-162): the rookies a dynasty drafts every year, and
 * every player of a fully made-up league.
 *
 * Three kinds, as the league asks:
 *  - "real": built on a real player's career, attribute by attribute. His
 *    ceiling is that player's best season (in modern units), nudged; his
 *    traits are that career's peak age, growth and fade. He has his own
 *    name; the scouting report says who he is built on.
 *  - "random": every attribute drawn from the modern talent spread, with the
 *    real correlations between them (power with strikeouts, and so on), at a
 *    quality drawn to match the real-template classes.
 *  - "mix": half of each.
 * A prospect starts raw, below his ceiling by history's average growth from
 * his age to his peak plus some rawness, and grows toward it (develop.ts).
 */
import { Rng } from "@prime/engine";
import { translateCards, type SpreadTable } from "../translate.js";
import type { Card, Hand, PitSide, BatSide, Pos } from "../types.js";
import { FIELD_POSITIONS } from "../types.js";
import { TALENT, atAge, ratesOf, talentOf, type AgingModel } from "./aging.js";
import { jitterTraits, normalDraw, realTraits, type DevTraits } from "./develop.js";
import { makeName } from "./names.js";
import { gradeBat, gradePit, type RatingFit } from "./ratings.js";

/** The league a generated card is measured against: a modern one (its talent is drawn in modern units); the league's pool translates it from there. */
export interface Frame { lg: string; year: number; bat: readonly number[]; pit: readonly number[] }

interface Gauss { mu: number[]; L: number[][]; sd: number[] }

export interface ProspectSource {
  /** Real careers to build on, each in modern units, oldest season first. */
  hitters: Card[][];
  pitchers: Card[][];
  bat: Gauss;
  pit: Gauss;
  speed: [number, number];
  /** Modern starters' outs per start and relievers' outs per outing: mean, sd. */
  startOuts: [number, number];
  reliefOuts: [number, number];
  /** bfPerOut * (K + OUT rate), a near constant. */
  bfK: number;
  /** Regulars' positions, by how often. */
  positions: [Pos, number][];
  /** How regulars at each position hit, against all regulars (talent units): a random catcher's bat is a catcher's (D-166). */
  posBat: Partial<Record<Pos, number[]>>;
  births: string[];
  bodies: [number, number][];
  /** Every real player's name, lower case: no generated player gets one. */
  names: Set<string>;
}

export type ProspectKind = "real" | "random" | "mix";

export interface Prospect {
  card: Card;
  traits: DevTraits;
  kind: ProspectKind;
  /** The real player a "real" or "mix" prospect is built on: name and best season. */
  comp?: string;
}

/** Value direction of each outcome, per side: +1 where more is better for the player. */
const BAT_GOOD = [-1, 1, 1, 1, 1, 1, 1];
const PIT_GOOD = [1, -1, -1, -1, -1, -1, -1];

function cholesky(a: number[][]): number[][] {
  const n = a.length, L = a.map(() => a.map(() => 0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = a[i]![j]!;
    for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
    L[i]![j] = i === j ? Math.sqrt(Math.max(s, 1e-9)) : s / L[j]![j]!;
  }
  return L;
}

function gauss(rows: number[][], w: number[]): Gauss {
  const n = rows[0]?.length ?? TALENT, W = w.reduce((s, x) => s + x, 0) || 1;
  const mu = Array.from({ length: n }, (_, i) => rows.reduce((s, r, k) => s + w[k]! * r[i]!, 0) / W);
  const cov = mu.map((_, i) => mu.map((__, j) => rows.reduce((s, r, k) => s + w[k]! * (r[i]! - mu[i]!) * (r[j]! - mu[j]!), 0) / W));
  return { mu, L: cholesky(cov), sd: cov.map((r, i) => Math.sqrt(r[i]!)) };
}

/** Build the generator's inputs from the real season pool (once per data load). */
export function prospectSource(cards: readonly Card[], spread: SpreadTable): ProspectSource {
  const modern = cards.filter((c) => c.year >= 1990 && (c.lg === "AL" || c.lg === "NL"));
  const hit = modern.filter((c) => c.bat && c.pos !== "P" && (c.pa ?? 0) >= 300);
  const pit = modern.filter((c) => c.pit && (c.ip ?? 0) >= 50);
  const posCount = new Map<Pos, number>();
  for (const c of hit) if (FIELD_POSITIONS.includes(c.pos)) posCount.set(c.pos, (posCount.get(c.pos) ?? 0) + 1);
  const starters = pit.filter((c) => (c.pline?.gs ?? 0) >= 15 && c.pit!.startOuts);
  const relievers = pit.filter((c) => (c.pline?.gs ?? 0) === 0 && c.pit!.reliefOuts);
  const ms = (xs: number[]): [number, number] => { const m = xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length); return [m, Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length))]; };
  // Careers to build on: real players with three seasons or more, every season moved into modern units.
  const byPerson = new Map<string, Card[]>();
  for (const c of cards) if (typeof c.age === "number") (byPerson.get(c.person) ?? byPerson.set(c.person, []).get(c.person)!).push(c);
  const hitters: Card[][] = [], pitchers: Card[][] = [];
  for (const list of byPerson.values()) {
    if (list.length < 3) continue;
    const pitcher = list.filter((c) => c.pos === "P").length * 2 > list.length;
    const keep = list.filter((c) => (pitcher ? !!c.pit : !!c.bat && c.pos !== "P"));
    if (keep.length < 3) continue;
    const t = translateCards(keep, spread, "ref").sort((a, b) => a.year - b.year);
    (pitcher ? pitchers : hitters).push(t);
  }
  const bat = gauss(hit.map((c) => talentOf(c.bat!)), hit.map((c) => c.pa ?? 0));
  const posBat: Partial<Record<Pos, number[]>> = {};
  for (const p of FIELD_POSITIONS) {
    const at = hit.filter((c) => c.pos === p);
    if (at.length < 30) continue;
    const mu = gauss(at.map((c) => talentOf(c.bat!)), at.map((c) => c.pa ?? 0)).mu;
    posBat[p] = mu.map((m, i) => m - bat.mu[i]!);
  }
  return {
    hitters, pitchers,
    bat, posBat,
    pit: gauss(pit.map((c) => talentOf(c.pit!)), pit.map((c) => c.ip ?? 0)),
    speed: ms(hit.map((c) => c.bat!.speed)),
    startOuts: ms(starters.map((c) => c.pit!.startOuts!)),
    reliefOuts: ms(relievers.map((c) => c.pit!.reliefOuts!)),
    bfK: ms(pit.map((c) => c.pit!.bfPerOut * (c.pit!.rates[0]! + c.pit!.rates[7]!)))[0],
    positions: [...posCount.entries()],
    births: [...new Set(modern.map((c) => c.bio?.born).filter((x): x is string => !!x))].sort(),
    bodies: modern.filter((c) => c.bio?.ht && c.bio?.wt).map((c) => [c.bio!.ht!, c.bio!.wt!] as [number, number]),
    names: new Set(cards.map((c) => c.name.toLowerCase())),
  };
}

const pickW = <T,>(rng: Rng, xs: [T, number][]): T => xs[rng.pick(xs.map((x) => x[1]))]![0];
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng.next() * xs.length)]!;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Quality of a random prospect's ceiling: a shift along the value direction, in
 * standard deviations of the modern regulars' spread, and how much of that
 * spread a random ceiling draws (hitters three quarters of it: the full spread
 * gave random hitters a long top tail, D-166). Tuned with the dynasty bench so
 * random classes match real-template classes in peak WAR (docs/DYNASTY.md).
 */
/** How far a random bat moves toward what regulars at his position hit (D-166): all the way overshoots first base's tail. */
const POS_SHIFT = 0.85;
export const RANDOM_TIER = { bat: { mean: -0.4, sd: 0.4, spread: 0.75 }, pit: { mean: -0.2, sd: 0.75, spread: 1 } };

/** Age a prospect is drafted at: high school, junior college or college. */
const DRAFT_AGES: [number, number][] = [[18, 20], [19, 8], [20, 10], [21, 37], [22, 25]];

function randomCeiling(g: Gauss, good: number[], rng: Rng, q: { mean: number; sd: number; spread: number }, shift?: number[]): number[] {
  const z = g.mu.map(() => normalDraw(rng));
  const tier = q.mean + q.sd * normalDraw(rng);
  return g.mu.map((m, i) => m + POS_SHIFT * (shift?.[i] ?? 0) + q.spread * g.L[i]!.reduce((s, l, k) => s + l * z[k]!, 0) + tier * good[i]! * g.sd[i]! * 0.5);
}

function randomTraits(m: AgingModel, rng: Rng): DevTraits {
  const peak = clamp(Math.round(m.peak + 1.5 * normalDraw(rng)), 23, 32);
  return {
    peak,
    decline: clamp(peak + Math.round(Math.abs(2 * normalDraw(rng))), peak, 36),
    growth: clamp(Math.exp(0.3 * normalDraw(rng)), 0.4, 2),
    fade: clamp(Math.exp(0.3 * normalDraw(rng)), 0.3, 2.2),
    swing: clamp(Math.exp(0.2 * normalDraw(rng)), 0.6, 1.6),
  };
}

const best = (career: Card[]) => career.reduce((b, c) => (c.war > b.war ? c : b), career[0]!);

/**
 * A career's peak talent: the average of its three best seasons (by WAR). One
 * best season is partly a lucky year; the prospect's own seasons bring their
 * own luck on top.
 */
function peakTalent(career: Card[], side: "bat" | "pit"): number[] {
  const top = career.filter((c) => c[side]).sort((a, b) => b.war - a.war).slice(0, 3);
  const sum = Array.from({ length: TALENT }, () => 0);
  for (const c of top) talentOf(c[side]!).forEach((x, i) => (sum[i]! += x / top.length));
  return sum;
}

export interface ProspectOptions {
  kind: ProspectKind;
  role: "bat" | "pit";
  /** The new player's id (unique in the league). */
  person: string;
  season: number;
  /** Names already handed out in this league (added to). */
  taken?: Set<string>;
  /** Age, when not drawn (a made-up league's veterans). */
  age?: number;
  /** A hitter's position, when not drawn (a made-up league deals its positions so none runs short). */
  pos?: Pos;
}

/** One generated player at his draft age (or the age asked), raw, with his traits and ceiling. */
export function makeProspect(src: ProspectSource, frame: Frame, m: AgingModel, fit: RatingFit, rng: Rng, o: ProspectOptions): Prospect {
  const side = o.role;
  const g = side === "bat" ? src.bat : src.pit;
  const good = side === "bat" ? BAT_GOOD : PIT_GOOD;
  const pool = side === "bat" ? src.hitters : src.pitchers;
  const useReal = o.kind !== "random" && pool.length > 0;
  // A dealt position (D-166) takes a career played there: a first baseman's bat doesn't become a shortstop.
  let template = useReal ? pick(rng, pool) : null;
  for (let k = 0; template && o.pos && best(template).pos !== o.pos && k < 40; k++) template = pick(rng, pool);
  const top = template ? best(template) : null;
  const realCeil = template ? peakTalent(template, side).map((x, i) => x + 0.12 * g.sd[i]! * normalDraw(rng)) : null;
  // A hitter's position comes first: a random bat is drawn around what regulars at his position hit.
  const pos: Pos | undefined = side === "bat" ? (o.pos ?? (top && FIELD_POSITIONS.includes(top.pos) ? top.pos : pickW(rng, src.positions))) : undefined;
  const randCeil = o.kind !== "real" ? randomCeiling(g, good, rng, RANDOM_TIER[side], pos ? src.posBat[pos] : undefined) : null;
  // Half of each, keeping the spread: an average of two draws sits closer to the middle by a factor of the square root of 2.
  const ceil = realCeil && randCeil ? realCeil.map((x, i) => g.mu[i]! + Math.SQRT1_2 * (x - g.mu[i]! + randCeil[i]! - g.mu[i]!)) : (realCeil ?? randCeil)!;
  let traits = template ? jitterTraits(realTraits(template, m), rng, 1) : randomTraits(m, rng);
  if (template && o.kind === "mix") {
    const r = randomTraits(m, rng);
    traits = { peak: Math.round((traits.peak + r.peak) / 2), decline: Math.max(Math.round((traits.peak + r.peak) / 2), Math.round((traits.decline + r.decline) / 2)), growth: Math.sqrt(traits.growth * r.growth), fade: Math.sqrt(traits.fade * r.fade), swing: Math.sqrt(traits.swing * r.swing) };
  }
  const age = o.age ?? pickW(rng, DRAFT_AGES);
  // Raw: below the ceiling by history's growth from here to the peak, and some rawness on top.
  const cur = ceil.slice();
  for (let a = age; a < traits.peak; a++) {
    const d = atAge(m[side].mean, a + (m.peak - traits.peak));
    for (let i = 0; i < TALENT; i++) cur[i]! -= d[i]! * traits.growth;
  }
  const years = Math.max(0, traits.peak - age);
  for (let i = 0; i < TALENT; i++) cur[i]! -= good[i]! * g.sd[i]! * Math.min(1, years / 6) * 0.6 * Math.abs(normalDraw(rng));
  const ceiling: DevTraits["ceiling"] = { [side]: ceil };
  const name = makeName(rng, src.names, o.taken ?? new Set());
  const body = pick(rng, src.bodies);
  const id = `${o.person}~${o.season}`;
  const base: Omit<Card, "pos" | "bats" | "throws" | "posG"> = {
    id, person: o.person, year: frame.year, name, lg: frame.lg, age, war: 0, salary: 0.5, twoWay: false,
    stints: [], bio: { born: pick(rng, src.births), ht: top?.bio?.ht ?? body[0], wt: top?.bio?.wt ?? body[1], debut: undefined },
    dyn: { from: id, season: o.season, gen: true },
  };
  const comp = top ? `${top.name} ${top.year}` : undefined;
  if (side === "bat") {
    if (!pos) throw new Error("A hitter needs a position.");
    const bats: Hand = top && top.bats !== "?" ? top.bats : pickW<Hand>(rng, [["R", 58], ["L", 32], ["B", 10]]);
    const throws: Hand = pos === "C" || pos === "2B" || pos === "SS" || pos === "3B" ? "R" : top && top.throws !== "?" ? top.throws : pickW<Hand>(rng, [["R", 75], ["L", 25]]);
    const speedCeil = top?.bat ? top.bat.speed : src.speed[0] + src.speed[1] * normalDraw(rng);
    ceiling.speed = speedCeil;
    // Young legs are at their best: no growth to come in speed.
    const speed = speedCeil + 0.1 * Math.abs(normalDraw(rng));
    const sideIn: BatSide = { rates: ratesOf(cur, frame.bat), base: frame.bat.slice(), speed, sbAtt: clamp(0.04 * Math.exp(1.2 * speed), 0.005, 0.25), sbSucc: clamp(0.7 + 0.06 * speed, 0.5, 0.85), ratings: {} };
    const dg = top?.def?.[pos]?.[0];
    const d = clamp(Math.round((typeof dg === "number" ? dg : 50 + 10 * normalDraw(rng)) - 2 + 3 * normalDraw(rng)), 20, 80);
    const card: Card = { ...base, pos, bats, throws, posG: { [pos]: 140 }, g162: 150, pa: 620, bat: { ...sideIn, ratings: gradeBat(sideIn, fit) }, def: { [pos]: [d, d, d, null] } };
    return { card, traits: { ...traits, ceiling }, kind: o.kind, ...(comp ? { comp } : {}) };
  }
  const startsLike = top ? (top.pline?.gs ?? 0) >= 10 : rng.chance(0.55);
  const throws: Hand = top && top.throws !== "?" ? top.throws : pickW<Hand>(rng, [["R", 72], ["L", 28]]);
  const rates = ratesOf(cur, frame.pit);
  const so = src.startOuts, ro = src.reliefOuts;
  const startOuts = startsLike ? clamp(top?.pit?.startOuts ?? so[0] + so[1] * normalDraw(rng), 9, 24) : undefined;
  const reliefOuts = clamp(top?.pit?.reliefOuts ?? ro[0] + ro[1] * normalDraw(rng), 2, 8);
  const sideIn: PitSide = { rates, base: frame.pit.slice(), ...(startOuts !== undefined ? { startOuts } : {}), reliefOuts, bfPerOut: src.bfK / Math.max(0.05, rates[0]! + rates[7]!), ratings: {} };
  const card: Card = { ...base, pos: "P", bats: throws, throws, posG: {}, g162: startsLike ? 32 : 60, ip: startsLike ? 190 : 70, pline: startsLike ? { g: 32, gs: 32 } : { g: 65, gs: 0 }, pit: { ...sideIn, ratings: gradePit(sideIn, fit) } };
  return { card, traits: { ...traits, ceiling }, kind: o.kind, ...(comp ? { comp } : {}) };
}

/** Share of each kind in a class, as a league sets it. */
export interface ClassMix { real: number; random: number; mix: number }

/** A draft class: `size` prospects, about 55% pitchers as in the real draft, each kind in the league's mix. */
export function draftClass(src: ProspectSource, frame: Frame, m: AgingModel, fit: RatingFit, seed: string, o: { size: number; season: number; mix: ClassMix; prefix: string; taken?: Set<string> }): Prospect[] {
  const rng = new Rng(`class|${seed}|${o.season}`);
  const taken = o.taken ?? new Set<string>();
  const kinds: [ProspectKind, number][] = [["real", o.mix.real], ["random", o.mix.random], ["mix", o.mix.mix]];
  const out: Prospect[] = [];
  for (let i = 0; i < o.size; i++) {
    const kind = pickW<ProspectKind>(rng, kinds.some(([, w]) => w > 0) ? kinds : [["mix", 1]]);
    out.push(makeProspect(src, frame, m, fit, rng.fork(i), { kind, role: rng.chance(0.55) ? "pit" : "bat", person: `${o.prefix}${o.season}-${i + 1}`, season: o.season, taken }));
  }
  return out;
}
