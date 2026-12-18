/**
 * 0-100 attribute ratings, video-game style (D-147).
 *
 * Each attribute is a percentile: 75 means better than 75% of the regulars in
 * history at that skill, each measured against his own league that season
 * (so a 1968 hitter is compared with 1968, a 1930 hitter with 1930). 99 is the
 * top 1%. They come from the same regressed, true-talent rates the sim plays
 * (types.ts BatSide/PitSide), so a rating never disagrees with what the
 * player does in games: the engine plays the exact rates, and the ratings are
 * those rates made readable. Regulars: 300+ PA for hitting skills, 400+
 * batters faced for pitching skills.
 *
 * Fielding uses the 20-80 fielding grades at his main position (already a
 * standard score against regulars at that position in his era, D-146), turned
 * into a percentile. Stamina is absolute: 99 is nine innings an outing.
 */
import type { Card, Pos } from "./types.js";

export type AttrKey =
  | "hit" | "contact" | "avoidK" | "gap" | "power" | "eye"
  | "speed" | "steal"
  | "glove" | "range" | "hands" | "arm" | "durability"
  | "stuff" | "control" | "hrAvoid" | "hitPrevent" | "stamina" | "workload"
  | "ovr";

export interface AttrDef { key: AttrKey; label: string; short: string; group: "Hitting" | "Running" | "Fielding" | "Pitching" | "Overall"; help: string }

export const ATTRS: AttrDef[] = [
  { key: "ovr", label: "Overall", short: "OVR", group: "Overall", help: "His value per 162 games against regulars in his role (hitters with hitters, pitchers with pitchers)." },
  { key: "hit", label: "Hit for average", short: "HIT", group: "Hitting", help: "Hits per at-bat: contact and strikeouts together." },
  { key: "contact", label: "Contact", short: "CON", group: "Hitting", help: "Hits when he puts the ball in play (his BABIP skill, homers aside)." },
  { key: "avoidK", label: "Avoid K", short: "AVK", group: "Hitting", help: "How rarely he strikes out." },
  { key: "gap", label: "Gap power", short: "GAP", group: "Hitting", help: "Doubles and triples per ball in play." },
  { key: "power", label: "Home-run power", short: "POW", group: "Hitting", help: "Home runs per ball in play." },
  { key: "eye", label: "Eye", short: "EYE", group: "Hitting", help: "Walks and hit-by-pitches per plate appearance." },
  { key: "speed", label: "Speed", short: "SPD", group: "Running", help: "Taking the extra base, beating out grounders, scoring from second." },
  { key: "steal", label: "Stealing", short: "STL", group: "Running", help: "How often he steals and how often he makes it." },
  { key: "glove", label: "Glove", short: "GLV", group: "Fielding", help: "The whole fielding package at his main position." },
  { key: "range", label: "Range", short: "RNG", group: "Fielding", help: "Plays made beyond an average fielder there (catchers aren't rated)." },
  { key: "hands", label: "Hands", short: "HND", group: "Fielding", help: "Errors avoided." },
  { key: "arm", label: "Arm", short: "ARM", group: "Fielding", help: "Outfield assists, or a catcher's runners caught (infield arms count in range)." },
  { key: "durability", label: "Durability", short: "DUR", group: "Fielding", help: "Games played that season at a 162-game pace: 99 is every day." },
  { key: "stuff", label: "Strikeout stuff", short: "STF", group: "Pitching", help: "Strikeouts per batter faced." },
  { key: "control", label: "Control", short: "CTL", group: "Pitching", help: "How rarely he walks or hits a batter." },
  { key: "hrAvoid", label: "Keeps it in the park", short: "HRA", group: "Pitching", help: "How rarely he gives up home runs." },
  { key: "hitPrevent", label: "Weak contact", short: "WKC", group: "Pitching", help: "Outs on balls in play: hits kept down, his defense's share included." },
  { key: "stamina", label: "Stamina", short: "STA", group: "Pitching", help: "Outs per outing: 99 is nine innings a start, about 10 is one inning in relief." },
  { key: "workload", label: "Workload", short: "WRK", group: "Pitching", help: "Innings that season at a 162-game pace, against pitchers in his role." },
];

/** Percentile tables: 101 quantiles (0th to 100th) of each raw measure among regulars. */
export interface AttrScale { q: Partial<Record<AttrKey | "ovrBat" | "ovrPit" | "workSP" | "workRP", number[]>> }

const lr = (a: number, b: number) => Math.log(Math.max(a, 1e-6) / Math.max(b, 1e-6));
const bip = (r: number[]) => r[3]! + r[4]! + r[5]! + r[7]!;
const hitsBip = (r: number[]) => (r[3]! + r[4]! + r[5]!) / Math.max(bip(r), 1e-6);
const perAb = (r: number[]) => (r[3]! + r[4]! + r[5]! + r[6]!) / Math.max(1 - r[1]! - r[2]!, 1e-6);
const inPlay = (r: number[]) => Math.max(1 - r[0]! - r[1]! - r[2]!, 1e-6);
const isPitch = (c: Card) => !!c.pit && (c.pos === "P" || c.twoWay);
const starter = (c: Card) => (c.pline?.gs ?? 0) >= 8 || ((c.pline?.g ?? 0) > 0 && (c.pline?.gs ?? 0) / c.pline!.g! >= 0.5);

/** The raw measure behind an attribute (higher is better), or undefined when it doesn't apply. */
function raw(c: Card, k: string): number | undefined {
  const b = c.bat, p = c.pit;
  switch (k) {
    case "hit": return b && lr(perAb(b.rates), perAb(b.base));
    case "contact": return b && lr(hitsBip(b.rates), hitsBip(b.base));
    case "avoidK": return b && -lr(b.rates[0]!, b.base[0]!);
    case "gap": return b && lr((b.rates[4]! + b.rates[5]!) / inPlay(b.rates), (b.base[4]! + b.base[5]!) / inPlay(b.base));
    case "power": return b && lr(b.rates[6]! / inPlay(b.rates), b.base[6]! / inPlay(b.base));
    case "eye": return b && lr(b.rates[1]! + b.rates[2]!, b.base[1]! + b.base[2]!);
    case "speed": return b?.speed;
    case "steal": return b && (b.sbAtt ?? 0) * Math.max(0, (b.sbSucc ?? 0) - 0.5);
    case "stuff": return p && lr(p.rates[0]!, p.base[0]!);
    case "control": return p && -lr(p.rates[1]! + p.rates[2]!, p.base[1]! + p.base[2]!);
    case "hrAvoid": return p && -lr(p.rates[6]!, p.base[6]!);
    case "hitPrevent": return p && -lr(hitsBip(p.rates), hitsBip(p.base));
    case "ovrBat": return c.ovr;
    case "ovrPit": return c.ovr;
    case "workSP": case "workRP": {
      if (!p || !c.ip || !c.pline?.g || !c.g162) return undefined;
      return c.ip * (c.g162 / c.pline.g);
    }
  }
  return undefined;
}

const BAT_KEYS = ["hit", "contact", "avoidK", "gap", "power", "eye", "speed", "steal", "ovrBat"];
const PIT_KEYS = ["stuff", "control", "hrAvoid", "hitPrevent", "ovrPit"];

function quantiles(xs: number[]): number[] {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return [];
  return Array.from({ length: 101 }, (_, i) => { const r = (i / 100) * (s.length - 1), lo = Math.floor(r), hi = Math.ceil(r); return s[lo]! + (s[hi]! - s[lo]!) * (r - lo); });
}
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** Build the percentile tables from a pool (the season pool at data export). */
export function buildAttrScale(cards: readonly Card[]): AttrScale {
  const hitters = cards.filter((c) => c.bat && c.pos !== "P" && (c.pa ?? 0) >= 300);
  const pitchers = cards.filter((c) => isPitch(c) && (c.pline?.bf ?? Math.round((c.ip ?? 0) * 4.3)) >= 400);
  const q: AttrScale["q"] = {};
  for (const k of BAT_KEYS) q[k as AttrKey] = quantiles(hitters.map((c) => raw(c, k)).filter((x): x is number => x !== undefined)).map(r4);
  for (const k of PIT_KEYS) q[k as AttrKey] = quantiles(pitchers.map((c) => raw(c, k)).filter((x): x is number => x !== undefined)).map(r4);
  q.workSP = quantiles(pitchers.filter(starter).map((c) => raw(c, "workSP")).filter((x): x is number => x !== undefined)).map(r4);
  q.workRP = quantiles(cards.filter((c) => isPitch(c) && !starter(c) && (c.ip ?? 0) >= 30).map((c) => raw(c, "workRP")).filter((x): x is number => x !== undefined)).map(r4);
  return { q };
}

/** Where x falls in a 101-point quantile table, as 1-99. */
export function pctOf(x: number, t: readonly number[] | undefined): number | undefined {
  if (!t || t.length !== 101 || !Number.isFinite(x)) return undefined;
  if (x <= t[0]!) return 1;
  if (x >= t[100]!) return 99;
  let lo = 0, hi = 100;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m]! <= x) lo = m; else hi = m; }
  // Ties (a flat run of equal quantiles): the middle of the run.
  let a = lo; while (a > 0 && t[a - 1] === t[lo]) a--;
  const frac = t[hi]! > t[lo]! ? (x - t[lo]!) / (t[hi]! - t[lo]!) : 0;
  const at = t[a] === t[lo] && a < lo ? (a + lo) / 2 : lo + frac;
  return Math.max(1, Math.min(99, Math.round(at)));
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26), for the fielding grades. */
function phi(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
const fromGrade = (g: number | null | undefined) => (g === null || g === undefined ? undefined : Math.max(1, Math.min(99, Math.round(100 * phi((g - 50) / 10)))));

/** The fielding grades at his main position (his most-played rated one for a DH). */
function mainGlove(c: Card): (number | null)[] | undefined {
  const d = c.def;
  if (!d) return undefined;
  if (d[c.pos]) return d[c.pos]!;
  const best = (Object.keys(d) as Pos[]).sort((a, b) => (c.posG[b] ?? 0) - (c.posG[a] ?? 0))[0];
  return best ? d[best] ?? undefined : undefined;
}

/** Every attribute that applies to this card, 1-99. */
export function attributes(c: Card, s: AttrScale): Partial<Record<AttrKey, number>> {
  const out: Partial<Record<AttrKey, number>> = {};
  const pitcher = isPitch(c), hitter = !!c.bat && (c.pos !== "P" || c.twoWay);
  if (hitter) {
    for (const k of ["hit", "contact", "avoidK", "gap", "power", "eye", "speed", "steal"] as const) {
      const v = raw(c, k);
      if (v !== undefined) out[k] = pctOf(v, s.q[k]);
    }
    const g = mainGlove(c);
    if (g) { out.glove = fromGrade(g[0]); out.range = fromGrade(g[1]); out.hands = fromGrade(g[2]); out.arm = fromGrade(g[3]); }
    if (c.g162 !== undefined) out.durability = Math.max(1, Math.min(99, Math.round((100 * c.g162) / 162)));
  }
  if (pitcher) {
    for (const k of ["stuff", "control", "hrAvoid", "hitPrevent"] as const) {
      const v = raw(c, k);
      if (v !== undefined) out[k] = pctOf(v, s.q[k]);
    }
    const p = c.pit!;
    const outs = starter(c) ? p.startOuts : p.reliefOuts;
    if (outs !== undefined) out.stamina = Math.max(1, Math.min(99, Math.round((100 * (outs - 3)) / 24)));
    const w = raw(c, "workSP");
    if (w !== undefined) out.workload = pctOf(w, starter(c) ? s.q.workSP : s.q.workRP);
  }
  if (c.ovr !== undefined) out.ovr = pctOf(c.ovr, pitcher && !c.twoWay ? s.q.ovrPit : s.q.ovrBat);
  for (const k of Object.keys(out) as AttrKey[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** A video-game word for a 0-100 rating. */
export const attrWord = (v: number) => (v >= 95 ? "Elite" : v >= 85 ? "Great" : v >= 70 ? "Good" : v >= 40 ? "Average" : v >= 20 ? "Weak" : "Poor");
