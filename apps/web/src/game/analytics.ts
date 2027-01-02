/**
 * Our own analytics from the sim league's box scores (D-100): wOBA, wRC+,
 * OPS+, FIP, ERA+, FIP-, and wins above replacement, all measured against
 * this league's own scoring and parks, then the award races built on them.
 *
 * Method (docs/SEASON.md, "League analytics"):
 * - Batting runs are linear weights with the value of an out fit to the
 *   league's own scoring, so they sum to zero across the league in any era.
 * - Park factors come from each club's home and road games this season,
 *   regressed toward neutral, and are applied as half home, half road.
 * - WAR follows the FanGraphs framework: 1,000 WAR per 2,430 games, 57% to
 *   hitters; pitcher WAR is FIP-based with a dynamic runs-per-win.
 * - Fielding (D-142): the engine plays each fielder's Defense grade as runs
 *   saved on balls in play (defRuns, per 150 games), so a hitter's fielding
 *   runs are those runs for the games he started there, centered so the league
 *   sums to zero, like batting runs.
 */
import { defRuns, type Card, type Pool, type Pos } from "@prime/draft";
import { seeds } from "./league.js";
import { cardIdOf, table, type BatTotals, type PitTotals, type SeasonState, type TableRow } from "@prime/season";
import { fmtIp, rate3 } from "./format.js";
import type { LeagueSave } from "./model.js";
import { divOf } from "./rivals.js";
import { veterans } from "./rookies.js";

/** Absolute run values of each event; the out's value is fit to the league. */
const LW = { BB: 0.33, HBP: 0.34, B1: 0.47, B2: 0.78, B3: 1.09, HR: 1.4 };
/** wOBA weights (display scale; rescaled so league wOBA = league OBP). */
const WOBA = { BB: 0.69, HBP: 0.72, B1: 0.89, B2: 1.27, B3: 1.62, HR: 2.1 };
const SB_RUNS = 0.2, CS_RUNS = -0.4;
/** Runs per 162 games of playing the position (FanGraphs). */
export const POS_ADJ: Record<string, number> = { C: 12.5, SS: 7.5, "2B": 2.5, "3B": 2.5, CF: 2.5, LF: -7.5, RF: -7.5, "1B": -12.5, DH: -17.5, P: 0 };

export interface LeagueCtx {
  games: number;
  /** Team games so far (mean). */
  teamGames: number;
  pa: number; runs: number; outs: number;
  obp: number; slg: number; avg: number;
  wobaRaw: number; wobaScale: number;
  runsPerPa: number; outValue: number; sbPerPa: number;
  era: number; ra9: number; fipC: number;
  rpw: number;
  replPerPa: number;
  qPa: number; qOuts: number;
  /** Park run factor by club (1 = neutral). */
  pf: Map<string, number>;
}

export interface BatRow {
  id: string; card: Card | undefined; club: string; pos: string;
  t: BatTotals;
  avg: number; obp: number; slg: number; ops: number; iso: number; babip: number; kPct: number; bbPct: number;
  woba: number; wrcPlus: number; opsPlus: number;
  bat: number; bsr: number; posAdj: number; repl: number; war: number;
  /** Fielding runs at his position, against the league (D-142). */
  fld: number;
  /** His real season's OPS+, for "playing above his card". */
  realOpsPlus?: number;
  /** Win probability added and runs added from the base-out state (D-135), when the season kept them. */
  wpa?: number;
  re24?: number;
}

export interface PitRow {
  id: string; card: Card | undefined; club: string; role: "SP" | "RP";
  t: PitTotals;
  ip: number; era: number; fip: number; whip: number; k9: number; bb9: number; hr9: number; kPct: number; bbPct: number; babip: number; lob: number;
  eraPlus: number; fipMinus: number;
  war: number; ra9War: number;
  realEraPlus?: number;
  wpa?: number;
  re24?: number;
  /** Leverage: the win-probability swing per batter faced against the league's per PA (1 is average). */
  li?: number;
}

export interface TeamRow {
  club: string; w: number; l: number; t: number; pct: number; gb: number; rs: number; ra: number; diff: number; pythW: number; pythL: number;
  homeW: number; homeL: number; last: string[];
  avg: number; obp: number; slg: number; hr: number; sb: number; rpg: number;
  era: number; fip: number; whip: number; k9: number; bb9: number; rapg: number;
  pf: number; batWar: number; pitWar: number; war: number; payroll: number;
  /** Runs the club's fielders saved against an average defense (D-142). */
  fld: number;
}

/** Where each club stands, for award voting (D-142). */
export interface RaceCtx {
  /** Clubs in a playoff spot today (or that made the playoffs). */
  playoff: Set<string>;
  /** The club with the best record, ties settled the league's way. */
  best?: string;
  /** Games out of a playoff spot, or of first place where there are no playoffs, for every club that isn't in one (D-200). */
  out: Map<string, number>;
  /** The regular season is over. */
  over: boolean;
  /** Share of the regular season played, 0 to 1: team context counts for more as the season goes. */
  progress: number;
}

export interface Analytics {
  lg: LeagueCtx; bat: BatRow[]; pit: PitRow[]; teams: TeamRow[]; race: RaceCtx;
  /** People who made their mark in an earlier season of this league, so nobody is its rookie of the year twice (D-205). */
  seen: Set<string>;
}

const clubOf = (id: string) => id.slice(id.indexOf("@") + 1);
const singles = (b: BatTotals) => b.H - b["2B"] - b["3B"] - b.HR;
const div = (a: number, b: number) => (b > 0 ? a / b : 0);
const batOuts = (b: BatTotals) => b.AB - b.H + b.SF + b.SH + b.GIDP;
const lwPos = (b: BatTotals) => LW.BB * b.BB + LW.HBP * b.HBP + LW.B1 * singles(b) + LW.B2 * b["2B"] + LW.B3 * b["3B"] + LW.HR * b.HR;
const wobaNum = (b: BatTotals) => WOBA.BB * b.BB + WOBA.HBP * b.HBP + WOBA.B1 * singles(b) + WOBA.B2 * b["2B"] + WOBA.B3 * b["3B"] + WOBA.HR * b.HR;
const wobaDen = (b: BatTotals) => b.AB + b.BB + b.SF + b.HBP;
const fipNum = (p: PitTotals) => 13 * p.HR + 3 * (p.BB + p.HBP) - 2 * p.SO;

/** Park run factors from home and road scoring this season, regressed toward 1. */
function parkFactors(st: SeasonState): Map<string, number> {
  const home = new Map<string, [number, number]>(), road = new Map<string, [number, number]>();
  const add = (m: Map<string, [number, number]>, k: string, r: number) => { const x = m.get(k) ?? [0, 0]; x[0] += r; x[1] += 1; m.set(k, x); };
  for (const g of st.games) {
    const r = g.awayRuns + g.homeRuns;
    add(home, g.home, r);
    add(road, g.away, r);
  }
  const out = new Map<string, number>();
  for (const club of st.clubs) {
    const h = home.get(club), a = road.get(club);
    if (!h || !a || !h[1] || !a[1] || !a[0]) { out.set(club, 1); continue; }
    const raw = h[0] / h[1] / (a[0] / a[1]);
    // A season of home games is noisy: trust it in proportion to its size (half at 81).
    const w = h[1] / (h[1] + 81);
    out.set(club, 1 + (raw - 1) * w);
  }
  return out;
}

export function leagueCtx(st: SeasonState): LeagueCtx {
  const B = Object.values(st.bat), P = Object.values(st.pit);
  const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((t, x) => t + f(x), 0);
  const pa = sum(B, (b) => b.PA), ab = sum(B, (b) => b.AB), h = sum(B, (b) => b.H);
  const on = sum(B, (b) => b.H + b.BB + b.HBP), obpDen = sum(B, (b) => b.AB + b.BB + b.HBP + b.SF);
  const tb = sum(B, (b) => b.H + b["2B"] + 2 * b["3B"] + 3 * b.HR);
  const outs = sum(P, (p) => p.outs), runs = sum(P, (p) => p.R), er = sum(P, (p) => p.ER);
  const bOuts = sum(B, batOuts);
  const outValue = div(sum(B, lwPos) - runs, bOuts);
  const obp = div(on, obpDen), slg = div(tb, ab);
  const wobaRaw = div(sum(B, wobaNum), sum(B, wobaDen));
  const ip = outs / 3;
  const era = div(9 * er, ip), ra9 = div(9 * runs, ip);
  const fipC = era - div(sum(P, fipNum), ip);
  const rpw = 9 * div(runs, ip) * 1.5 + 3;
  const games = st.games.length;
  const teamGames = div(st.standings.reduce((t, s) => t + s.w + s.l + s.t, 0), st.standings.length);
  // FanGraphs: 1,000 WAR per 2,430 games, 57% of it to position players.
  const posWar = 0.57 * 1000 * (games / 2430);
  return {
    games, teamGames, pa, runs, outs, obp, slg, avg: div(h, ab), wobaRaw, wobaScale: div(obp, wobaRaw),
    runsPerPa: div(runs, pa), outValue, sbPerPa: div(sum(B, (b) => SB_RUNS * b.SB + CS_RUNS * b.CS), pa),
    era, ra9, fipC, rpw, replPerPa: div(posWar * rpw, pa), qPa: 3.1 * teamGames, qOuts: 3 * teamGames, pf: parkFactors(st),
  };
}

export function analyze(save: LeagueSave, st: SeasonState, pool: Pool): Analytics {
  const lg = leagueCtx(st);
  const posOf = new Map<string, string>();
  st.depth.forEach((d) => d.lineup.forEach((l) => posOf.set(l.id, l.pos)));
  const card = (id: string) => pool.byId.get(cardIdOf(id));
  const half = (club: string) => (1 + (lg.pf.get(club) ?? 1)) / 2;

  const fieldGames = new Map<string, number>();
  const bat: BatRow[] = Object.entries(st.bat).filter(([, t]) => t.PA > 0).map(([id, t]) => {
    const c = card(id), club = clubOf(id);
    const pf = half(club);
    const pitcherCard = !!c && c.pos === "P" && !c.twoWay;
    const pos = posOf.get(id) ?? (pitcherCard ? "P" : c?.pos ?? "DH");
    const o = div(t.H + t.BB + t.HBP, t.AB + t.BB + t.HBP + t.SF), s = div(t.H + t["2B"] + 2 * t["3B"] + 3 * t.HR, t.AB);
    const runsAbs = lwPos(t) - lg.outValue * batOuts(t);
    // Park: a hitter in a run-friendly park gives back the extra runs it hands him.
    const batR = runsAbs - lg.runsPerPa * t.PA - (pf - 1) * lg.runsPerPa * t.PA;
    const bsr = SB_RUNS * t.SB + CS_RUNS * t.CS - lg.sbPerPa * t.PA;
    const posAdj = pitcherCard ? 0 : (POS_ADJ[pos] ?? 0) * (t.G / 162);
    // Games in the field: starts, plus a little for coming off the bench.
    const fieldG = t.GS + 0.3 * Math.max(0, t.G - t.GS);
    if (fieldG > 0) fieldGames.set(id, fieldG);
    const fldRaw = pitcherCard || !c || pos === "DH" || pos === "P" ? 0 : (defRuns(c, pos as Pos) ?? -10) * (fieldG / 150);
    const repl = pitcherCard ? 0 : lg.replPerPa * t.PA;
    const woba = div(wobaNum(t), wobaDen(t)) * lg.wobaScale;
    return {
      id, card: c, club, pos, t,
      avg: div(t.H, t.AB), obp: o, slg: s, ops: o + s, iso: div(t["2B"] + 2 * t["3B"] + 3 * t.HR, t.AB),
      babip: div(t.H - t.HR, t.AB - t.SO - t.HR + t.SF), kPct: div(t.SO, t.PA), bbPct: div(t.BB, t.PA),
      woba, wrcPlus: lg.runsPerPa ? 100 * (div(batR, t.PA) + lg.runsPerPa) / lg.runsPerPa : 100,
      opsPlus: lg.obp && lg.slg ? (100 * (o / lg.obp + s / lg.slg - 1)) / pf : 100,
      bat: batR, bsr, posAdj, repl, fld: fldRaw, war: 0,
      realOpsPlus: c?.line?.opsPlus,
      wpa: st.splits?.[id]?.bat?.wpa,
      re24: st.splits?.[id]?.bat?.re24,
    };
  });

  // Fielding runs against the league: the league's fielders as a whole are average.
  const fielders = bat.filter((b) => b.fld !== 0);
  const fG = fielders.reduce((t, b) => t + (fieldGames.get(b.id) ?? 0), 0);
  const fR = fielders.reduce((t, b) => t + b.fld, 0);
  for (const b of fielders) b.fld -= fG ? (fR / fG) * (fieldGames.get(b.id) ?? 0) : 0;
  for (const b of bat) b.war = (b.bat + b.bsr + b.fld + b.posAdj + b.repl) / lg.rpw;

  const pit: PitRow[] = Object.entries(st.pit).filter(([, t]) => t.outs > 0 || t.BF > 0).map(([id, t]) => {
    const c = card(id), club = clubOf(id);
    const pf = half(club);
    const ip = t.outs / 3;
    const fip = ip ? fipNum(t) / ip + lg.fipC : lg.era;
    const era = div(9 * t.ER, ip), ra9 = div(9 * t.R, ip);
    const startShare = div(t.GS, t.G);
    const ipPerG = div(ip, t.G);
    const war9 = (r9: number) => {
      const p9 = r9 / pf;
      const drpw = (((18 - ipPerG) * lg.ra9 + ipPerG * p9) / 18 + 2) * 1.5;
      return ((lg.ra9 - p9) / drpw + 0.12 * startShare + 0.03 * (1 - startShare)) * (ip / 9);
    };
    return {
      id, card: c, club, role: startShare >= 0.5 ? "SP" : "RP", t, ip, era, fip,
      whip: div(3 * (t.H + t.BB), t.outs), k9: div(27 * t.SO, t.outs), bb9: div(27 * t.BB, t.outs), hr9: div(27 * t.HR, t.outs),
      kPct: div(t.SO, t.BF), bbPct: div(t.BB, t.BF), babip: div(t.H - t.HR, t.BF - t.SO - t.HR - t.BB - t.HBP),
      lob: div(t.H + t.BB + t.HBP - t.R, t.H + t.BB + t.HBP - 1.4 * t.HR),
      eraPlus: era > 0 ? (100 * lg.era * pf) / era : 999, fipMinus: lg.era ? (100 * fip) / pf / lg.era : 100,
      war: ip ? war9(fip + (lg.ra9 - lg.era)) : 0, ra9War: ip ? war9(ra9) : 0,
      realEraPlus: c?.pline?.eraPlus,
      wpa: st.splits?.[id]?.pit?.wpa,
      re24: st.splits?.[id]?.pit?.re24,
      li: st.splits?.[id]?.pit?.swing,
    };
  });

  const payroll = (clubId: string) => {
    const cl = save.clubs.find((x) => x.id === clubId);
    return cl ? Object.values(cl.slots).reduce((s, id) => s + (pool.byId.get(id)?.salary ?? 0), 0) : 0;
  };
  const teams: TeamRow[] = table(st).map((r) => {
    const B = bat.filter((x) => x.club === r.club), P = pit.filter((x) => x.club === r.club);
    const s = <T,>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0);
    const ab = s(B, (x) => x.t.AB), h = s(B, (x) => x.t.H), outs = s(P, (x) => x.t.outs);
    const g = r.w + r.l + r.t;
    const pyth = g ? g * (r.rs ** 1.83 / (r.rs ** 1.83 + r.ra ** 1.83 || 1)) : 0;
    const batWar = s(B, (x) => x.war), pitWar = s(P, (x) => x.war);
    return {
      club: r.club, w: r.w, l: r.l, t: r.t, pct: r.pct, gb: r.gb, rs: r.rs, ra: r.ra, diff: r.rs - r.ra, pythW: pyth, pythL: g - pyth,
      homeW: r.homeW, homeL: r.homeL, last: r.last,
      avg: div(h, ab), obp: div(s(B, (x) => x.t.H + x.t.BB + x.t.HBP), s(B, (x) => x.t.AB + x.t.BB + x.t.HBP + x.t.SF)),
      slg: div(s(B, (x) => x.t.H + x.t["2B"] + 2 * x.t["3B"] + 3 * x.t.HR), ab), hr: s(B, (x) => x.t.HR), sb: s(B, (x) => x.t.SB), rpg: div(r.rs, g),
      era: div(27 * s(P, (x) => x.t.ER), outs), fip: outs ? s(P, (x) => fipNum(x.t)) / (outs / 3) + lg.fipC : 0,
      whip: div(3 * s(P, (x) => x.t.H + x.t.BB), outs), k9: div(27 * s(P, (x) => x.t.SO), outs), bb9: div(27 * s(P, (x) => x.t.BB), outs), rapg: div(r.ra, g),
      pf: lg.pf.get(r.club) ?? 1, batWar, pitWar, war: batWar + pitWar, payroll: payroll(r.club), fld: s(B, (x) => x.fld),
    };
  });
  // Leverage: each pitcher's swing per batter faced (with splits kept), against the league's.
  const kept = (id: string) => { const sp = st.splits?.[id]?.pit?.sp; return (sp?.E?.[0] ?? 0) + (sp?.O?.[0] ?? 0); };
  let sw = 0, bf = 0;
  for (const r of pit) if (r.li !== undefined) { sw += r.li; bf += kept(r.id); }
  for (const r of pit) if (r.li !== undefined) { const k = kept(r.id); r.li = k && sw ? (r.li / k) / (sw / bf) : undefined; }
  // Award context: who is in a playoff spot (the league's own seeding rules), who has the best record.
  let playoff = new Set<string>();
  try { if (save.season === st && save.settings.season.games > 0) playoff = new Set(seeds(save).slice(0, save.settings.playoffs.teams).map((i) => save.clubs[i]!.id)); } catch { /* no seeding yet */ }
  if (save.post) playoff = new Set(save.post.seeds.map((i) => save.clubs[i]!.id));
  const board = table(st), best = board[0]?.club;
  const progress = Math.min(1, lg.teamGames / Math.max(1, save.settings.season.games || lg.teamGames));
  return { lg, bat, pit, teams, race: { playoff, best, progress, out: gamesOut(save, board, playoff), over: save.phase === "post" || save.phase === "done" }, seen: veterans(save) };
}

/** How far each club without a playoff spot is from one: its division's lead, or the last spot that goes by record. */
function gamesOut(save: LeagueSave, board: TableRow[], playoff: Set<string>): Map<string, number> {
  const out = new Map<string, number>(), d = save.settings.basics.divisions;
  const behind = (top: TableRow | undefined, r: TableRow) => (top ? Math.max(0, ((top.w - r.w) + (r.l - top.l)) / 2) : Infinity);
  const div = (r: TableRow) => divOf(save, save.clubs.findIndex((c) => c.id === r.club));
  const firsts = d > 0 ? Array.from({ length: d }, (_, k) => board.find((r) => div(r) === k)) : [board[0]];
  // The last club in on its record alone, when there are spots left after the division winners.
  const last = board.filter((r) => playoff.has(r.club) && (d === 0 || !firsts.includes(r))).at(-1);
  for (const r of board) {
    if (playoff.has(r.club)) continue;
    const gb = playoff.size ? Math.min(d > 0 ? behind(firsts[div(r)], r) : Infinity, behind(last, r)) : behind(board[0], r);
    if (Number.isFinite(gb)) out.set(r.club, gb);
  }
  return out;
}

/** "Best record", "playoff spot", "4.5 games out", "missed the playoffs": where a club stands in a word or two. */
export function standing(race: RaceCtx, club: string, left: number): string {
  if (race.best === club) return "best record";
  if (race.playoff.has(club)) return race.over ? "made the playoffs" : "playoff spot";
  const gb = race.out.get(club), games = gb === undefined ? "" : gb === 1 ? "1 game" : `${Number.isInteger(gb) ? gb : gb.toFixed(1)} games`;
  if (!race.playoff.size) return games ? `${games} back` : "";
  if (race.over) return "missed the playoffs";
  return gb !== undefined && gb <= Math.max(3, left * 0.1) ? "in the hunt" : `${games} out`;
}

/** Everything a player did: hitting and pitching WAR together (two-way cards count both). */
export function playerWar(a: Analytics): Map<string, { war: number; bat?: BatRow; pit?: PitRow }> {
  const m = new Map<string, { war: number; bat?: BatRow; pit?: PitRow }>();
  for (const b of a.bat) m.set(b.id, { war: b.war, bat: b });
  for (const p of a.pit) {
    const x = m.get(p.id) ?? { war: 0 };
    // A pitcher's own hitting counts as batting runs only (no position, no replacement).
    m.set(p.id, { ...x, war: x.war + p.war, pit: p });
  }
  return m;
}

/** Cy Young voters weigh runs allowed as well as the peripherals: half FIP WAR, half RA9 WAR. */
export const cyScore = (p: PitRow) => (p.war + p.ra9War) / 2;

export interface RaceRow {
  id: string; club: string; score: number; scoreLabel: string; line: string;
  /** How the score is built, for the race card: "7.2 WAR", "+1.0 team", ... (D-142). */
  parts?: { label: string; value: number }[];
  /** The club's record and standing, for context. */
  team?: string;
}
export interface Race { title: string; blurb: string; rows: RaceRow[] }

/**
 * The MVP vote (D-142), the way real voters weigh it: value first (WAR), then
 * what it meant to a winner. A player first in WAR on a bad club should lose
 * to one close behind who carried his club to the pennant.
 * - Value: WAR, hitting and pitching together.
 * - Everyday-player lean: voters give pitchers the Cy Young and rarely the
 *   MVP, so 15% of pitching WAR comes off.
 * - Team: (winning pct - .500) x 12 wins, from -1.5 (a .375 club) to +2.0 (.667 and up).
 * - Pennant race: +1.0 in a playoff spot (or a playoff club), +0.5 more for the best record.
 * - Big moments: a sixth of his win probability added, when the season kept it
 *   (most of it is already in WAR; this is the clutch on top).
 * Team and pennant count in proportion to how much of the season is played,
 * so in April the race is mostly WAR.
 */
export function mvpParts(a: Analytics, id: string, war: number, wpa: number | undefined, pitWar = 0): { label: string; value: number }[] {
  const club = id.slice(id.indexOf("@") + 1);
  const t = a.teams.find((x) => x.club === club);
  const k = a.race.progress;
  const team = t ? Math.max(-1.5, Math.min(2, (t.pct - 0.5) * 12)) * k : 0;
  const race = (a.race.playoff.has(club) ? 1 : 0) + (a.race.best === club ? 0.5 : 0);
  const parts = [{ label: "WAR", value: war }, { label: "pitcher lean", value: -0.15 * Math.max(0, pitWar) }, { label: "team", value: team }, { label: "pennant race", value: race * k }];
  if (wpa !== undefined) parts.push({ label: "big moments", value: wpa / 6 });
  return parts.filter((p, i) => i === 0 || Math.abs(p.value) >= 0.05);
}

export const batLine = (b: BatRow) => `${[`${rate3(b.avg)}/${rate3(b.obp)}/${rate3(b.slg)}`, ...(["HR", "RBI", "SB"] as const).filter((k) => b.t[k]).map((k) => `${b.t[k]} ${k}`)].join(", ")} · ${Math.round(b.wrcPlus)} wRC+`;
export const pitLine = (p: PitRow) => `${p.t.W}-${p.t.L}${p.t.SV ? `, ${p.t.SV} SV` : ""}, ${p.era.toFixed(2)} ERA, ${p.fip.toFixed(2)} FIP, ${p.t.SO} K in ${fmtIp(p.t.outs)} IP`;

/** The award races, live during the season and final at its end. */
/**
 * A rookie: a card of a player's first real season, or in a dynasty (D-163) a
 * drafted prospect in the season he was drafted for ("gen3-7~3"). A grown real
 * player is never a rookie.
 */
export function isRookie(c: Card | undefined): boolean {
  if (!c) return false;
  if (c.dyn) return c.dyn.debut !== undefined ? c.dyn.debut === c.dyn.season : !!c.dyn.gen && /^gen(\d+)-/.exec(c.person)?.[1] === String(c.dyn.season);
  return !!c.bio?.debut && c.bio.debut === c.year;
}

export function races(a: Analytics, n = 5): Race[] {
  const all = [...playerWar(a)].map(([id, x]) => ({ id, ...x }));
  const fmtW = (w: number) => `${w.toFixed(1)} WAR`;
  const line = (x: { bat?: BatRow; pit?: PitRow }) => (x.pit && (!x.bat || x.pit.war > x.bat.war) ? pitLine(x.pit) : x.bat ? batLine(x.bat) : "");
  const clubOfId = (id: string) => id.slice(id.indexOf("@") + 1);
  const winPct = new Map(a.teams.map((t) => [t.club, t.pct]));
  const out: Race[] = [];
  const teamLine = (club: string) => {
    const t = a.teams.find((x) => x.club === club);
    if (!t) return undefined;
    // Games left, from how much of the season is played.
    const left = a.race.progress > 0 ? a.lg.teamGames / a.race.progress - a.lg.teamGames : 0;
    const tag = standing(a.race, club, left);
    return `${t.w}-${t.l}${tag ? `, ${tag}` : ""}`;
  };
  // MVP (D-142): WAR plus what it meant to a winner (mvpParts).
  const mvp = all.map((x) => {
    const wpa = x.bat?.wpa !== undefined || x.pit?.wpa !== undefined ? (x.bat?.wpa ?? 0) + (x.pit?.wpa ?? 0) : undefined;
    const parts = mvpParts(a, x.id, x.war, wpa, x.pit?.war ?? 0);
    return { ...x, parts, score: parts.reduce((t, p) => t + p.value, 0) };
  }).sort((p, q) => q.score - p.score).slice(0, n);
  out.push({ title: "Most Valuable Player", blurb: "Value first (WAR), then what it meant to a winner: the club's record, a playoff spot or the best record, and big moments (win probability added). In April it is mostly WAR; by September a great season on a contender beats a slightly better one on a loser.", rows: mvp.map((x) => ({ id: x.id, club: clubOfId(x.id), score: x.score, scoreLabel: `${x.score.toFixed(1)} pts`, line: line(x), parts: x.parts, team: teamLine(clubOfId(x.id)) })) });
  // Cy Young voters look at the pitcher more than the club: a playoff spot is worth a quarter of a win.
  const cyPts = (p: PitRow) => cyScore(p) + (a.race.playoff.has(p.club) ? 0.25 * a.race.progress : 0);
  const cy = a.pit.filter((p) => p.t.outs >= a.lg.qOuts * 0.5 || p.role === "RP").sort((p, q) => cyPts(q) - cyPts(p)).slice(0, n);
  out.push({ title: "Cy Young", blurb: "Half FIP-based WAR, half runs-allowed WAR, and a quarter win for pitching in a pennant race.", rows: cy.map((p) => ({ id: p.id, club: p.club, score: cyPts(p), scoreLabel: fmtW(cyScore(p)), line: pitLine(p), team: teamLine(p.club) })) });
  const pen = a.pit.filter((p) => p.role === "RP" && p.t.G >= 5).sort((p, q) => cyScore(q) + q.t.SV * 0.03 - (cyScore(p) + p.t.SV * 0.03)).slice(0, n);
  out.push({ title: "Reliever of the Year", blurb: "Best relief WAR, with a little credit for saves.", rows: pen.map((p) => ({ id: p.id, club: p.club, score: cyScore(p), scoreLabel: fmtW(cyScore(p)), line: pitLine(p) })) });
  const rookies = all.filter((x) => { const c = (x.bat ?? x.pit)?.card; return isRookie(c) && !a.seen.has(c!.person); }).sort((p, q) => q.war - p.war).slice(0, n);
  if (rookies.length) out.push({ title: "Rookie of the Year", blurb: "Best WAR from a card of a player's first season (in a dynasty, a prospect in the season he was drafted). Once he has had a season in this league, he's a veteran.", rows: rookies.map((x) => ({ id: x.id, club: clubOfId(x.id), score: x.war, scoreLabel: fmtW(x.war), line: line(x) })) });
  // A dynasty's grown players (D-163) aren't from their card's year any more.
  const old = all.filter((x) => { const c = (x.bat ?? x.pit)?.card; return !!c && !c.dyn && c.year < 1920; }).sort((p, q) => q.war - p.war).slice(0, n);
  if (old.length) out.push({ title: "Time Traveler Award", blurb: "Best WAR from a card of 1919 or before.", rows: old.map((x) => ({ id: x.id, club: clubOfId(x.id), score: x.war, scoreLabel: fmtW(x.war), line: line(x) })) });
  return out;
}

/** Best bat at each position (batting runs, park-adjusted), at least 2 PA per team game. */
export function silverSluggers(a: Analytics): { pos: string; row: BatRow }[] {
  const out: { pos: string; row: BatRow }[] = [];
  for (const pos of ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"]) {
    const best = a.bat.filter((b) => b.pos === pos && b.t.PA >= 2 * a.lg.teamGames).sort((p, q) => q.bat - p.bat)[0];
    if (best) out.push({ pos, row: best });
  }
  return out;
}
