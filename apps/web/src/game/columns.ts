/**
 * Every stat the player browser can show, sort and filter on (D-100). One
 * registry so the GM table, the stat filters and saved views agree.
 *
 * What a column may show depends on the league's scouting ladder (D-129):
 * box-score stats and price always; league-adjusted stats from "stats"; 20-80
 * grades from "grades" (fielding grades at every level, D-146); the sim's
 * translated stats and wins from "full".
 */
import { defRuns, hitterProfile, isHitter, isPitcher, isStarter, pitcherProfile, type Card, type Pos } from "@prime/draft";
import { scoutSees, type Scouting } from "@prime/league";
import { ATTRS } from "@prime/draft";
import { attrsOf } from "./attrs.js";
import type { WebCard } from "../data/compact.js";
import { fmtIp } from "./format.js";

export type ColKind = "int" | "rate3" | "fix1" | "fix2" | "ip" | "pct" | "money" | "text" | "grade" | "plus";

export interface Column {
  key: string;
  /** Header, short. */
  label: string;
  /** What it means, for the header's tooltip and the filter picker. */
  title: string;
  kind: ColKind;
  get: (c: Card) => number | string | undefined;
  /** Smaller is better (ERA, walks allowed): the first click sorts up. */
  low?: boolean;
  /** Rate stats: rows under this many PA ("pa") or IP ("ip") sort last. */
  sample?: "pa" | "ip";
  /** Least scouting report that shows it. */
  needs?: Scouting;
  /** A 0-100 rating (D-147): shown only where the league turns them on. */
  rating?: boolean;
  /** True where the value is our estimate, not a recorded stat (shown with a ~). */
  est?: (c: Card) => boolean;
}

const memo = <T,>(f: (c: Card) => T) => {
  const m = new WeakMap<Card, T>();
  return (c: Card) => {
    if (m.has(c)) return m.get(c)!;
    const v = f(c);
    m.set(c, v);
    return v;
  };
};
const hp = memo(hitterProfile);
const pp = memo(pitcherProfile);

const n = (x: number | undefined) => x ?? 0;
const div = (a: number, b: number) => (b > 0 ? a / b : undefined);
const L = (c: Card) => c.line ?? {};
const P = (c: Card) => c.pline ?? {};
const bat = (f: (c: Card) => number | undefined) => (c: Card) => (c.line && c.pa ? f(c) : undefined);
const pit = (f: (c: Card) => number | undefined) => (c: Card) => (c.pline && c.ip ? f(c) : undefined);

/**
 * Caught stealing where the record has none (most seasons before 1920 in the
 * AL and 1951 in the NL): the steals and the success rate the sim plays this
 * card at, which comes from his league's caught-per-steal ratio of the era.
 */
const csNone = (c: Card) => L(c).cs === undefined;
const csOf = (c: Card): number | undefined => {
  const cs = L(c).cs;
  if (cs !== undefined) return cs;
  const sb = n(L(c).sb), s = c.bat?.sbSucc;
  if (sb === 0) return 0;
  return s && s > 0 && s < 1 ? Math.round((sb * (1 - s)) / s) : undefined;
};

/**
 * Strikeouts and hit-by-pitches where the record has none (many seasons before
 * 1913, and the Negro Leagues): the per-PA rate the sim plays this card at.
 */
const soNone = (c: Card) => L(c).so === undefined;
const soOf = (c: Card): number | undefined => L(c).so ?? (c.bat && c.pa ? Math.round(c.bat.rates[0]! * c.pa) : undefined);
const hbpNone = (c: Card) => L(c).hbp === undefined;
const hbpOf = (c: Card): number | undefined => L(c).hbp ?? (c.bat && c.pa ? Math.round(c.bat.rates[2]! * c.pa) : undefined);

const singles = (c: Card) => n(L(c).h) - n(L(c)["2b"]) - n(L(c)["3b"]) - n(L(c).hr);
const tb = (c: Card) => singles(c) + 2 * n(L(c)["2b"]) + 3 * n(L(c)["3b"]) + 4 * n(L(c).hr);
const avgOf = (c: Card) => div(n(L(c).h), n(L(c).ab));
const obpOf = (c: Card) => L(c).obp ?? div(n(L(c).h) + n(L(c).bb) + n(L(c).hbp), n(L(c).ab) + n(L(c).bb) + n(L(c).hbp) + n(L(c).sf));
const slgOf = (c: Card) => div(tb(c), n(L(c).ab));
const outsOf = (c: Card) => Math.round(n(c.ip) * 3);
const per9 = (x: number | undefined, c: Card) => div(27 * n(x), outsOf(c));
const bfOf = (c: Card) => P(c).bf ?? outsOf(c) + n(P(c).h) + n(P(c).bb) + n(P(c).hbp);
const grade = (k: string, side: "bat" | "pit") => (c: Card) => (side === "bat" ? c.bat?.ratings : c.pit?.ratings)?.[k as never] as number | undefined;
/** Fielding grades [defense, range, hands, arm] at a position (D-090); the primary position by default, else his most-played rated one. */
export const gloveAt = (c: Card, pos?: string): (number | null)[] | undefined => {
  const d = (c as WebCard).def;
  if (!d) return undefined;
  if (pos) return d[pos as Pos] ?? undefined;
  if (d[c.pos]) return d[c.pos];
  const best = Object.keys(d).sort((a, b) => (c.posG[b as Pos] ?? 0) - (c.posG[a as Pos] ?? 0))[0];
  return best ? d[best as Pos] : undefined;
};
const glove = (i: number) => (c: Card) => (c.pos === "P" && !c.twoWay ? undefined : gloveAt(c)?.[i] ?? undefined);

/** The real fielding line summed over his positions, pitchers' own fielding left out for a position player (D-136). */
const fldSum = (c: Card) => {
  const f = c.fld;
  if (!f) return undefined;
  const t = [0, 0, 0, 0, 0];
  const keep = Object.entries(f).filter(([p]) => p !== "P" || c.pos === "P");
  for (const [, l] of keep) for (let i = 0; i < 5; i++) t[i]! += l[i] ?? 0;
  return t[0] ? t : undefined;
};
const fldPct = (c: Card) => { const t = fldSum(c); return t && t[1]! + t[2]! + t[3]! > 0 ? (t[1]! + t[2]!) / (t[1]! + t[2]! + t[3]!) : undefined; };

export const ROLE_TEXT = (c: Card) => (isPitcher(c) && (c.pos === "P" || c.twoWay) ? (isStarter(c) ? "SP" : "RP") : c.pos);

export const COLUMNS: Column[] = [
  // Who
  { key: "name", label: "Player", title: "Name", kind: "text", get: (c) => c.name },
  // A made-up player (D-162/D-166) has no real season: his card's year is only the modern frame he is measured in.
  { key: "year", label: "Year", title: "Season", kind: "int", get: (c) => (c.dyn?.gen ? undefined : c.year) },
  { key: "team", label: "Tm", title: "Club (first of the season)", kind: "text", get: (c) => c.team ?? c.stints[0]?.[0] },
  { key: "lg", label: "Lg", title: "League", kind: "text", get: (c) => c.lg },
  { key: "pos", label: "Pos", title: "Primary position (SP/RP for pitchers)", kind: "text", get: ROLE_TEXT },
  { key: "age", label: "Age", title: "Age that season", kind: "int", get: (c) => c.age, low: true },
  { key: "bats", label: "B", title: "Bats", kind: "text", get: (c) => (c.handEst?.includes("b") ? `~${c.bats}` : c.bats) },
  { key: "throws", label: "T", title: "Throws", kind: "text", get: (c) => (c.handEst?.includes("t") ? `~${c.throws}` : c.throws) },
  { key: "salary", label: "$", title: "Salary in this league ($M), from what the card is worth in its sim", kind: "money", get: (c) => c.salary, low: true },
  // Batting, standard
  { key: "g", label: "G", title: "Games", kind: "int", get: (c) => L(c).g ?? c.pline?.g },
  { key: "pa", label: "PA", title: "Plate appearances", kind: "int", get: (c) => c.pa },
  { key: "ab", label: "AB", title: "At bats", kind: "int", get: bat((c) => L(c).ab) },
  { key: "r", label: "R", title: "Runs", kind: "int", get: bat((c) => L(c).r) },
  { key: "h", label: "H", title: "Hits", kind: "int", get: bat((c) => L(c).h) },
  { key: "1b", label: "1B", title: "Singles", kind: "int", get: bat(singles) },
  { key: "2b", label: "2B", title: "Doubles", kind: "int", get: bat((c) => L(c)["2b"]) },
  { key: "3b", label: "3B", title: "Triples", kind: "int", get: bat((c) => L(c)["3b"]) },
  { key: "hr", label: "HR", title: "Home runs", kind: "int", get: bat((c) => L(c).hr) },
  { key: "rbi", label: "RBI", title: "Runs batted in", kind: "int", get: bat((c) => L(c).rbi) },
  { key: "sb", label: "SB", title: "Stolen bases", kind: "int", get: bat((c) => L(c).sb) },
  { key: "cs", label: "CS", title: "Caught stealing. ~ marks an estimate for seasons that didn't record it, from the league's caught-per-steal ratio", kind: "int", get: bat(csOf), low: true, est: csNone },
  { key: "bb", label: "BB", title: "Walks", kind: "int", get: bat((c) => L(c).bb) },
  { key: "so", label: "SO", title: "Strikeouts. ~ marks an estimate for seasons that didn't record them, from the strikeout rate the sim plays", kind: "int", get: bat(soOf), low: true, est: soNone },
  { key: "hbp", label: "HBP", title: "Hit by pitch. ~ marks an estimate, as for SO", kind: "int", get: bat(hbpOf), est: hbpNone },
  { key: "sh", label: "SH", title: "Sacrifice bunts", kind: "int", get: bat((c) => L(c).sh) },
  { key: "sf", label: "SF", title: "Sacrifice flies", kind: "int", get: bat((c) => L(c).sf) },
  { key: "ibb", label: "IBB", title: "Intentional walks", kind: "int", get: bat((c) => L(c).ibb) },
  { key: "gidp", label: "GDP", title: "Grounded into double plays", kind: "int", get: bat((c) => L(c).gidp), low: true },
  { key: "tb", label: "TB", title: "Total bases", kind: "int", get: bat(tb) },
  { key: "avg", label: "AVG", title: "Batting average", kind: "rate3", get: bat(avgOf), sample: "pa" },
  { key: "obp", label: "OBP", title: "On-base percentage", kind: "rate3", get: bat(obpOf), sample: "pa" },
  { key: "slg", label: "SLG", title: "Slugging percentage", kind: "rate3", get: bat(slgOf), sample: "pa" },
  { key: "ops", label: "OPS", title: "On-base plus slugging", kind: "rate3", get: bat((c) => (obpOf(c) ?? 0) + (slgOf(c) ?? 0)), sample: "pa" },
  { key: "opsPlus", needs: "stats", label: "OPS+", title: "OPS against his league that season; 100 is average (not park-adjusted)", kind: "plus", get: bat((c) => L(c).opsPlus), sample: "pa" },
  // Batting, advanced
  { key: "iso", needs: "stats", label: "ISO", title: "Isolated power: SLG minus AVG", kind: "rate3", get: bat((c) => div(tb(c) - n(L(c).h), n(L(c).ab))), sample: "pa" },
  { key: "babip", needs: "stats", label: "BABIP", title: "Average on balls in play", kind: "rate3", get: bat((c) => div(n(L(c).h) - n(L(c).hr), n(L(c).ab) - n(soOf(c)) - n(L(c).hr) + n(L(c).sf))), sample: "pa", est: soNone },
  { key: "kPct", needs: "stats", label: "K%", title: "Strikeouts per plate appearance", kind: "pct", get: bat((c) => div(n(soOf(c)), n(c.pa))), sample: "pa", low: true, est: soNone },
  { key: "bbPct", needs: "stats", label: "BB%", title: "Walks per plate appearance", kind: "pct", get: bat((c) => div(n(L(c).bb), n(c.pa))), sample: "pa" },
  { key: "hrPct", needs: "stats", label: "HR%", title: "Home runs per plate appearance", kind: "pct", get: bat((c) => div(n(L(c).hr), n(c.pa))), sample: "pa" },
  { key: "bbk", label: "BB/K", title: "Walks per strikeout", kind: "fix2", get: bat((c) => div(n(L(c).bb), n(soOf(c)))), sample: "pa", est: soNone },
  { key: "xbh", label: "XBH", title: "Extra-base hits", kind: "int", get: bat((c) => n(L(c)["2b"]) + n(L(c)["3b"]) + n(L(c).hr)) },
  { key: "sbPct", label: "SB%", title: "Stolen-base success rate", kind: "pct", get: bat((c) => { const cs = csOf(c); return cs === undefined ? undefined : div(n(L(c).sb), n(L(c).sb) + cs); }), est: csNone },
  { key: "abHr", label: "AB/HR", title: "At bats per home run", kind: "fix1", get: bat((c) => div(n(L(c).ab), n(L(c).hr))), sample: "pa", low: true },
  { key: "hereObp", needs: "full", label: "OBP·lg", title: "His true-talent OBP translated into this league's era (regularized for sample size)", kind: "rate3", get: (c) => (isHitter(c) ? hp(c)?.obp : undefined) },
  { key: "hereSlg", needs: "full", label: "SLG·lg", title: "His true-talent SLG translated into this league's era", kind: "rate3", get: (c) => (isHitter(c) ? hp(c)?.slg : undefined) },
  { key: "hereHr", needs: "full", label: "HR/600·lg", title: "Home runs per 600 PA, translated into this league's era", kind: "fix1", get: (c) => (isHitter(c) ? hp(c)?.hr600 : undefined) },
  { key: "hereK", needs: "full", label: "K/600·lg", title: "Strikeouts per 600 PA, translated into this league's era", kind: "fix1", get: (c) => (isHitter(c) ? hp(c)?.k600 : undefined), low: true },
  { key: "hereBb", needs: "full", label: "BB/600·lg", title: "Walks per 600 PA, translated into this league's era", kind: "fix1", get: (c) => (isHitter(c) ? hp(c)?.bb600 : undefined) },
  // Pitching, standard
  { key: "w", label: "W", title: "Wins", kind: "int", get: pit((c) => P(c).w) },
  { key: "l", label: "L", title: "Losses", kind: "int", get: pit((c) => P(c).l), low: true },
  { key: "wpct", label: "W-L%", title: "Winning percentage", kind: "rate3", get: pit((c) => div(n(P(c).w), n(P(c).w) + n(P(c).l))) },
  { key: "era", label: "ERA", title: "Earned run average", kind: "fix2", get: pit((c) => P(c).era), low: true, sample: "ip" },
  { key: "pg", label: "G", title: "Games pitched", kind: "int", get: pit((c) => P(c).g) },
  { key: "gs", label: "GS", title: "Games started", kind: "int", get: pit((c) => P(c).gs) },
  { key: "cg", label: "CG", title: "Complete games", kind: "int", get: pit((c) => P(c).cg) },
  { key: "sho", label: "SHO", title: "Shutouts", kind: "int", get: pit((c) => P(c).sho) },
  { key: "gf", label: "GF", title: "Games finished", kind: "int", get: pit((c) => P(c).gf) },
  { key: "sv", label: "SV", title: "Saves (an official stat from 1969; earlier ones are as the record books credit them)", kind: "int", get: pit((c) => P(c).sv) },
  { key: "ip", label: "IP", title: "Innings pitched (.1 is a third of an inning)", kind: "ip", get: (c) => (c.pline && c.ip ? c.ip : undefined) },
  { key: "ph", label: "H", title: "Hits allowed", kind: "int", get: pit((c) => P(c).h), low: true },
  { key: "pr", label: "R", title: "Runs allowed", kind: "int", get: pit((c) => P(c).r), low: true },
  { key: "er", label: "ER", title: "Earned runs", kind: "int", get: pit((c) => P(c).er), low: true },
  { key: "phr", label: "HR", title: "Home runs allowed", kind: "int", get: pit((c) => P(c).hr), low: true },
  { key: "pbb", label: "BB", title: "Walks allowed", kind: "int", get: pit((c) => P(c).bb), low: true },
  { key: "pibb", label: "IBB", title: "Intentional walks", kind: "int", get: pit((c) => P(c).ibb) },
  { key: "pso", label: "SO", title: "Strikeouts", kind: "int", get: pit((c) => P(c).so) },
  { key: "phbp", label: "HBP", title: "Hit batters", kind: "int", get: pit((c) => P(c).hbp), low: true },
  { key: "bk", label: "BK", title: "Balks", kind: "int", get: pit((c) => P(c).bk), low: true },
  { key: "wp", label: "WP", title: "Wild pitches", kind: "int", get: pit((c) => P(c).wp), low: true },
  { key: "bf", label: "BF", title: "Batters faced", kind: "int", get: pit((c) => P(c).bf) },
  { key: "eraPlus", needs: "stats", label: "ERA+", title: "ERA against his league that season; 100 is average, higher is better (not park-adjusted)", kind: "plus", get: pit((c) => P(c).eraPlus), sample: "ip" },
  { key: "fip", needs: "stats", label: "FIP", title: "Fielding-independent pitching: strikeouts, walks, hit batters and homers on the ERA scale", kind: "fix2", get: pit((c) => P(c).fip), low: true, sample: "ip" },
  { key: "whip", label: "WHIP", title: "Walks and hits per inning", kind: "fix2", get: pit((c) => div(3 * (n(P(c).h) + n(P(c).bb)), outsOf(c))), low: true, sample: "ip" },
  // Pitching, rates
  { key: "h9", label: "H/9", title: "Hits per nine innings", kind: "fix1", get: pit((c) => per9(P(c).h, c)), low: true, sample: "ip" },
  { key: "hr9", label: "HR/9", title: "Home runs per nine", kind: "fix2", get: pit((c) => per9(P(c).hr, c)), low: true, sample: "ip" },
  { key: "bb9", label: "BB/9", title: "Walks per nine", kind: "fix1", get: pit((c) => per9(P(c).bb, c)), low: true, sample: "ip" },
  { key: "so9", label: "SO/9", title: "Strikeouts per nine", kind: "fix1", get: pit((c) => per9(P(c).so, c)), sample: "ip" },
  { key: "sobb", label: "SO/BB", title: "Strikeouts per walk", kind: "fix2", get: pit((c) => div(n(P(c).so), n(P(c).bb))), sample: "ip" },
  { key: "pkPct", needs: "stats", label: "K%", title: "Strikeouts per batter faced", kind: "pct", get: pit((c) => div(n(P(c).so), bfOf(c))), sample: "ip" },
  { key: "pbbPct", needs: "stats", label: "BB%", title: "Walks per batter faced", kind: "pct", get: pit((c) => div(n(P(c).bb), bfOf(c))), low: true, sample: "ip" },
  { key: "kbb", needs: "stats", label: "K-BB%", title: "Strikeout rate minus walk rate", kind: "pct", get: pit((c) => div(n(P(c).so) - n(P(c).bb), bfOf(c))), sample: "ip" },
  { key: "pbabip", needs: "stats", label: "BABIP", title: "Average allowed on balls in play (estimated from batters faced)", kind: "rate3", get: pit((c) => div(n(P(c).h) - n(P(c).hr), bfOf(c) - n(P(c).so) - n(P(c).hr) - n(P(c).bb) - n(P(c).hbp))), low: true, sample: "ip" },
  { key: "hereK9", needs: "full", label: "K/9·lg", title: "True-talent strikeouts per nine, translated into this league's era", kind: "fix1", get: (c) => (isPitcher(c) ? pp(c)?.k9 : undefined) },
  { key: "hereBb9", needs: "full", label: "BB/9·lg", title: "True-talent walks per nine, translated into this league's era", kind: "fix1", get: (c) => (isPitcher(c) ? pp(c)?.bb9 : undefined), low: true },
  { key: "hereHr9", needs: "full", label: "HR/9·lg", title: "True-talent homers per nine, translated into this league's era", kind: "fix2", get: (c) => (isPitcher(c) ? pp(c)?.hr9 : undefined), low: true },
  // Bio, glove, playing time
  { key: "born", label: "Born", title: "Birthplace", kind: "text", get: (c) => c.bio?.born },
  { key: "ht", label: "Ht", title: "Height (inches)", kind: "int", get: (c) => c.bio?.ht },
  { key: "wt", label: "Wt", title: "Weight (pounds)", kind: "int", get: (c) => c.bio?.wt },
  { key: "debut", label: "Debut", title: "Debut season", kind: "int", get: (c) => c.bio?.debut },
  { key: "yrsIn", label: "Yr#", title: "Seasons since his debut, counting this one", kind: "int", get: (c) => (c.bio?.debut ? c.year - c.bio.debut + 1 : undefined), low: true },
  { key: "positions", label: "Games by position", title: "Games at each position this season", kind: "text", get: (c) => Object.entries(c.posG).filter(([, g]) => (g ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([p, g]) => `${p} ${g}`).join(" · ") },
  { key: "fpct", label: "Fld%", title: "Fielding percentage over all his positions: (PO + A) / (PO + A + E)", kind: "rate3", get: fldPct },
  { key: "fe", label: "E", title: "Errors in the field", kind: "int", get: (c) => fldSum(c)?.[3] },
  { key: "frf", label: "RF/G", title: "Range factor: putouts and assists per game in the field", kind: "fix2", get: (c) => { const t = fldSum(c); return t ? (t[1]! + t[2]!) / t[0]! : undefined; } },
  { key: "fld", needs: "stats", label: "Fld R", title: "Fielding runs above average from the real season's fielding (D-090)", kind: "fix1", get: (c) => (c as WebCard).fldRuns },
  { key: "g162", label: "G/162", title: "Games at a 162-game pace", kind: "int", get: (c) => c.g162 },
  { key: "teams", label: "Clubs", title: "Every club he played for that season", kind: "text", get: (c) => c.stints.map((s) => s[0]).join("/") },
  // Scouting grades (20-80)
  { key: "ovr", label: "OVR", title: "Overall grade, 20-80 (50 is an average regular)", kind: "grade", get: (c) => c.ovr, needs: "grades" },
  { key: "gContact", label: "Con", title: "Contact grade", kind: "grade", get: grade("contact", "bat"), needs: "grades" },
  { key: "gPower", label: "Pow", title: "Power grade", kind: "grade", get: grade("power", "bat"), needs: "grades" },
  { key: "gEye", label: "Eye", title: "Eye grade", kind: "grade", get: grade("eye", "bat"), needs: "grades" },
  { key: "gAvoidK", label: "AvK", title: "Avoid-strikeout grade", kind: "grade", get: grade("avoid_k", "bat"), needs: "grades" },
  { key: "gSpeed", label: "Spd", title: "Speed grade", kind: "grade", get: grade("speed", "bat"), needs: "grades" },
  // Fielding grades: shown at every scouting level (D-146), like a scout's glove report on draft day.
  { key: "gDef", label: "Glove", title: "Fielding grade at his main position, 20-80: 50 is an average regular there, 60 plus, 70 Gold Glove, 40 a liability", kind: "grade", get: glove(0) },
  { key: "gRange", label: "Rng", title: "Range grade: plays made beyond an average fielder at his position (not rated at catcher)", kind: "grade", get: glove(1) },
  { key: "gHands", label: "Hnd", title: "Hands grade: errors avoided against an average fielder at his position", kind: "grade", get: glove(2) },
  { key: "gArm", label: "Arm", title: "Arm grade: outfield assists, or a catcher's runners caught and passed balls (infield arms are part of range)", kind: "grade", get: glove(3) },
  { key: "defR", label: "Def R", title: "Fielding runs per 150 games his glove saves at his main position in the sim, against an average fielder there", kind: "fix1", get: (c) => (c.pos === "P" && !c.twoWay ? undefined : defRuns(c, c.pos === "DH" ? ((Object.keys((c as WebCard).def ?? {})[0] as Pos) ?? "DH") : c.pos) ?? undefined) },
  { key: "gStuff", label: "Stf", title: "Stuff grade", kind: "grade", get: grade("stuff", "pit"), needs: "grades" },
  { key: "gControl", label: "Ctl", title: "Control grade", kind: "grade", get: grade("control", "pit"), needs: "grades" },
  { key: "gHrAvoid", label: "HRA", title: "Home-run avoidance grade", kind: "grade", get: grade("hr_avoid", "pit"), needs: "grades" },
  { key: "gContactMgmt", label: "CMg", title: "Contact-management grade", kind: "grade", get: grade("contact_mgmt", "pit"), needs: "grades" },
  { key: "gStamina", label: "Sta", title: "Stamina grade", kind: "grade", get: grade("stamina", "pit"), needs: "grades" },
  // 0-100 ratings (D-147), where the league turns them on
  ...ATTRS.map((a): Column => ({ key: `r_${a.key}`, label: a.short, title: `${a.label}, 0-100: ${a.help} 50 is a typical regular; 99 the top 1% in history, against his own league.`, kind: "int", get: (c) => attrsOf(c)[a.key], rating: true })),
  // The sim's own numbers
  { key: "war", label: "Sim W", title: "Wins above replacement this card is worth in the league's sim, per its playing-time rules", kind: "fix1", get: (c) => c.war, needs: "full" },
  { key: "batWar", label: "Bat W", title: "The hitting part of Sim W", kind: "fix1", get: (c) => c.batWar, needs: "full" },
  { key: "pitWar", label: "Pit W", title: "The pitching part of Sim W", kind: "fix1", get: (c) => c.pitWar, needs: "full" },
  { key: "wPer", label: "W/$M", title: "Sim wins per million dollars of salary: the bargain hunter's column", kind: "fix2", get: (c) => c.war / Math.max(c.salary, 0.5), needs: "full" },
];

/** A 20-80 grade as a scout writes it: in fives (D-147). The exact value still sorts and plays. */
export const scout5 = (g: number) => Math.round(g / 5) * 5;

export const COL = new Map(COLUMNS.map((c) => [c.key, c]));

/** Can a league at scouting level `s` see this column? (the D-129 ladder; unmarked columns are box-score stats) */
export const visible = (col: { needs?: Scouting; rating?: boolean }, s: Scouting, ratings = false) => (!col.rating || ratings) && scoutSees(s, col.needs ?? "box");

export interface View {
  id: string;
  label: string;
  /** The tab's name when the browser already shows only hitters or only pitchers. */
  short?: string;
  /** Hitters or pitchers by default. */
  role?: "hitter" | "pitcher";
  cols: string[];
  needs?: Scouting;
  rating?: boolean;
  /** Where the view sorts when the current sort isn't one of its columns. */
  sort: string;
}

export const VIEWS: View[] = [
  // The first look (D-178): price, playing time and the numbers a GM reads first, narrow enough for a phone.
  { id: "keyb", sort: "opsPlus", label: "Hitting: key stats", short: "Key stats", role: "hitter", cols: ["year", "team", "pos", "salary", "pa", "opsPlus", "avg", "obp", "slg", "hr", "sb", "bb", "so"] },
  { id: "keyp", sort: "eraPlus", label: "Pitching: key stats", short: "Key stats", role: "pitcher", cols: ["year", "team", "pos", "salary", "ip", "eraPlus", "era", "w", "l", "sv", "pso", "pbb", "whip"] },
  { id: "bat", sort: "opsPlus", label: "Hitting line", short: "Full line", role: "hitter", cols: ["year", "team", "pos", "age", "bats", "salary", "g", "pa", "ab", "r", "h", "2b", "3b", "hr", "rbi", "sb", "cs", "bb", "so", "avg", "obp", "slg", "ops", "opsPlus", "tb", "gidp", "hbp", "sh", "sf", "ibb"] },
  { id: "batx", sort: "opsPlus", label: "Hitting rates", short: "Rates & skills", role: "hitter", cols: ["year", "team", "pos", "salary", "pa", "opsPlus", "iso", "babip", "kPct", "bbPct", "hrPct", "bbk", "abHr", "xbh", "sbPct", "hereObp", "hereSlg", "hereHr", "hereBb", "hereK"] },
  { id: "pit", sort: "eraPlus", label: "Pitching line", short: "Full line", role: "pitcher", cols: ["year", "team", "pos", "age", "throws", "salary", "w", "l", "wpct", "era", "pg", "gs", "cg", "sho", "gf", "sv", "ip", "ph", "pr", "er", "phr", "pbb", "pso", "whip", "eraPlus", "fip", "bf", "phbp", "wp", "bk", "pibb"] },
  { id: "pitx", sort: "eraPlus", label: "Pitching rates", short: "Rates & skills", role: "pitcher", cols: ["year", "team", "pos", "salary", "ip", "eraPlus", "fip", "so9", "bb9", "hr9", "h9", "sobb", "pkPct", "pbbPct", "kbb", "pbabip", "hereK9", "hereBb9", "hereHr9"] },
  { id: "bio", sort: "salary", label: "Bio", cols: ["year", "team", "lg", "pos", "age", "bats", "throws", "salary", "born", "ht", "wt", "debut", "yrsIn", "g162", "fpct", "fe", "frf", "fld", "teams", "positions"] },
  { id: "glove", sort: "gDef", label: "Glove", role: "hitter", cols: ["year", "team", "pos", "age", "salary", "g162", "gDef", "gRange", "gHands", "gArm", "defR", "fld", "fpct", "fe", "frf", "positions"] },
  { id: "grades", sort: "ovr", label: "Grades", needs: "grades", cols: ["year", "pos", "salary", "ovr", "gContact", "gPower", "gEye", "gAvoidK", "gSpeed", "gDef", "gStuff", "gControl", "gHrAvoid", "gContactMgmt", "gStamina"] },
  { id: "rbat", sort: "r_ovr", label: "Ratings", short: "Ratings", role: "hitter", rating: true, cols: ["year", "team", "pos", "salary", "r_ovr", "r_hit", "r_contact", "r_avoidK", "r_gap", "r_power", "r_eye", "r_speed", "r_steal", "r_glove", "r_range", "r_hands", "r_arm", "r_durability"] },
  { id: "rpit", sort: "r_ovr", label: "Ratings", short: "Ratings", role: "pitcher", rating: true, cols: ["year", "team", "pos", "salary", "r_ovr", "r_stuff", "r_control", "r_hrAvoid", "r_hitPrevent", "r_stamina", "r_workload"] },
  { id: "sim", sort: "war", label: "Sim value", needs: "full", cols: ["year", "pos", "salary", "war", "batWar", "pitWar", "wPer", "ovr", "pa", "ip"] },
];

/** Columns that only mean something for a pitcher: filtering on one shows pitchers. */
const SHARED = new Set(["year", "team", "pos", "age", "salary", "bats", "throws"]);
export const PITCHING_KEYS = new Set(VIEWS.filter((v) => v.role === "pitcher").flatMap((v) => v.cols).filter((k) => !SHARED.has(k)));
export const HITTING_KEYS = new Set(VIEWS.filter((v) => v.role === "hitter").flatMap((v) => v.cols).filter((k) => !SHARED.has(k)));

/**
 * A column's all-time baseline across the whole pool, for the stat filter's
 * fine print: the mean, median and top 10% over seasons with a real sample
 * (150+ PA for a hitting stat, 50+ IP for a pitching stat).
 */
export type Baseline = { mean: number; median: number; p90: number; p10: number; n: number; who: string };
const BASELINES = new WeakMap<readonly Card[], Map<string, Baseline | null>>();
/** A column's baseline if it has been worked out for these cards: undefined when it hasn't. */
export const knownBaseline = (cards: readonly Card[], col: Column): Baseline | null | undefined => BASELINES.get(cards)?.get(col.key);
export function baseline(cards: readonly Card[], col: Column): Baseline | null {
  // Cached per card list and column: the draft room asks for every column at once.
  let memo = BASELINES.get(cards);
  if (!memo) { memo = new Map(); BASELINES.set(cards, memo); }
  if (memo.has(col.key)) return memo.get(col.key)!;
  const pitching = col.sample === "ip" || PITCHING_KEYS.has(col.key);
  const hitting = col.sample === "pa" || HITTING_KEYS.has(col.key);
  const buf = new Float64Array(cards.length);
  let len = 0;
  for (const c of cards) {
    if (pitching ? n(c.ip) < SAMPLE.ip : hitting ? n(c.pa) < SAMPLE.pa : false) continue;
    const v = col.get(c);
    if (typeof v === "number" && Number.isFinite(v)) buf[len++] = v;
  }
  let out: Baseline | null = null;
  if (len >= 20) {
    const vals = buf.subarray(0, len).sort(); // a typed array sorts by number
    const q = (f: number) => vals[Math.min(len - 1, Math.floor(f * len))]!;
    let sum = 0;
    for (let i = 0; i < len; i++) sum += vals[i]!;
    out = { mean: sum / len, median: q(0.5), p90: q(0.9), p10: q(0.1), n: len, who: pitching ? `seasons with ${SAMPLE.ip}+ IP` : hitting ? `seasons with ${SAMPLE.pa}+ PA` : "every player-season" };
  }
  memo.set(col.key, out);
  return out;
}

/** Rate stats need a sample to sort: below this they sink to the bottom. */
export const SAMPLE = { pa: 150, ip: 50 };

export function fmt(col: Column, v: number | string | undefined): string {
  if (v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))) return "";
  if (typeof v === "string") return v;
  switch (col.kind) {
    case "rate3": return v >= 1 || v <= -1 ? v.toFixed(3) : v.toFixed(3).replace(/^(-?)0/, "$1");
    case "fix1": return v.toFixed(1);
    case "fix2": return v.toFixed(2);
    case "ip": return fmtIp(Math.round(v * 3));
    case "pct": return `${(v * 100).toFixed(1)}`;
    case "money": return v.toFixed(v >= 10 ? 1 : 2);
    case "plus": case "int": return String(Math.round(v));
    case "grade": return String(scout5(v));
    default: return String(v);
  }
}

/** Is this card's sample big enough for a rate column? */
export const sampled = (col: Column, c: Card) => !col.sample || (col.sample === "pa" ? n(c.pa) >= SAMPLE.pa : n(c.ip) >= SAMPLE.ip);

export interface StatRule { key: string; op: ">=" | "<="; value: number }

export const passes = (c: Card, rules: StatRule[]) => rules.every((r) => {
  const col = COL.get(r.key);
  if (!col) return true;
  const v = col.get(c);
  if (typeof v !== "number") return false;
  // Rules are typed as people read the column: 15 means 15% for a % column.
  const want = col.kind === "pct" ? r.value / 100 : r.value;
  return r.op === ">=" ? v >= want : v <= want;
});

/** Sort cards by a column; missing values and thin samples always last. */
export function sortBy(cards: Card[], key: string, dir: "asc" | "desc"): Card[] {
  const col = COL.get(key);
  if (!col) return cards;
  const sign = dir === "asc" ? 1 : -1;
  const keyed = cards.map((c) => {
    const v = col.get(c);
    const ok = v !== undefined && v !== "" && (typeof v !== "number" || Number.isFinite(v)) && sampled(col, c);
    return { c, v, ok };
  });
  keyed.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (!a.ok) return b.c.salary - a.c.salary;
    const x = a.v!, y = b.v!;
    const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return d * sign || b.c.salary - a.c.salary;
  });
  return keyed.map((k) => k.c);
}
