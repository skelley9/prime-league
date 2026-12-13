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
 *   hitters; pitcher WAR is FIP-based with a dynamic runs-per-win. The sim has
 *   no fielding yet, so hitters get the positional adjustment only.
 */
import type { Card, Pool } from "@prime/draft";
import { cardIdOf, table, type BatTotals, type PitTotals, type SeasonState } from "@prime/season";
import type { LeagueSave } from "./model.js";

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
}

export interface Analytics { lg: LeagueCtx; bat: BatRow[]; pit: PitRow[]; teams: TeamRow[] }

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
    const repl = pitcherCard ? 0 : lg.replPerPa * t.PA;
    const woba = div(wobaNum(t), wobaDen(t)) * lg.wobaScale;
    return {
      id, card: c, club, pos, t,
      avg: div(t.H, t.AB), obp: o, slg: s, ops: o + s, iso: div(t["2B"] + 2 * t["3B"] + 3 * t.HR, t.AB),
      babip: div(t.H - t.HR, t.AB - t.SO - t.HR + t.SF), kPct: div(t.SO, t.PA), bbPct: div(t.BB, t.PA),
      woba, wrcPlus: lg.runsPerPa ? 100 * (div(batR, t.PA) + lg.runsPerPa) / lg.runsPerPa : 100,
      opsPlus: lg.obp && lg.slg ? (100 * (o / lg.obp + s / lg.slg - 1)) / pf : 100,
      bat: batR, bsr, posAdj, repl, war: (batR + bsr + posAdj + repl) / lg.rpw,
      realOpsPlus: c?.line?.opsPlus,
      wpa: st.splits?.[id]?.bat?.wpa,
      re24: st.splits?.[id]?.bat?.re24,
    };
  });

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
      pf: lg.pf.get(r.club) ?? 1, batWar, pitWar, war: batWar + pitWar, payroll: payroll(r.club),
    };
  });
  // Leverage: each pitcher's swing per batter faced (with splits kept), against the league's.
  const kept = (id: string) => { const sp = st.splits?.[id]?.pit?.sp; return (sp?.E?.[0] ?? 0) + (sp?.O?.[0] ?? 0); };
  let sw = 0, bf = 0;
  for (const r of pit) if (r.li !== undefined) { sw += r.li; bf += kept(r.id); }
  for (const r of pit) if (r.li !== undefined) { const k = kept(r.id); r.li = k && sw ? (r.li / k) / (sw / bf) : undefined; }
  return { lg, bat, pit, teams };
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

export interface Race { title: string; blurb: string; rows: { id: string; club: string; score: number; scoreLabel: string; line: string }[] }

const r3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));
const ipf = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
export const batLine = (b: BatRow) => `${r3(b.avg)}/${r3(b.obp)}/${r3(b.slg)}, ${b.t.HR} HR, ${b.t.RBI} RBI, ${b.t.SB} SB · ${Math.round(b.wrcPlus)} wRC+`;
export const pitLine = (p: PitRow) => `${p.t.W}-${p.t.L}${p.t.SV ? `, ${p.t.SV} SV` : ""}, ${p.era.toFixed(2)} ERA, ${p.fip.toFixed(2)} FIP, ${p.t.SO} K in ${ipf(p.t.outs)} IP`;

/** The award races, live during the season and final at its end. */
export function races(a: Analytics, n = 5): Race[] {
  const all = [...playerWar(a)].map(([id, x]) => ({ id, ...x }));
  const fmtW = (w: number) => `${w.toFixed(1)} WAR`;
  const line = (x: { bat?: BatRow; pit?: PitRow }) => (x.pit && (!x.bat || x.pit.war > x.bat.war) ? pitLine(x.pit) : x.bat ? batLine(x.bat) : "");
  const clubOfId = (id: string) => id.slice(id.indexOf("@") + 1);
  const winPct = new Map(a.teams.map((t) => [t.club, t.pct]));
  const out: Race[] = [];
  // MVP: WAR, with a nudge (a tenth of a win per 100 points of winning percentage) the way voters lean to contenders.
  const mvp = all.map((x) => ({ ...x, score: x.war + ((winPct.get(clubOfId(x.id)) ?? 0.5) - 0.5) })).sort((p, q) => q.score - p.score).slice(0, n);
  out.push({ title: "Most Valuable Player", blurb: "Wins above replacement from our own sim stats, nudged toward contenders the way voters lean.", rows: mvp.map((x) => ({ id: x.id, club: clubOfId(x.id), score: x.war, scoreLabel: fmtW(x.war), line: line(x) })) });
  const cy = a.pit.filter((p) => p.t.outs >= a.lg.qOuts * 0.5 || p.role === "RP").sort((p, q) => cyScore(q) - cyScore(p)).slice(0, n);
  out.push({ title: "Cy Young", blurb: "Half FIP-based WAR, half runs-allowed WAR.", rows: cy.map((p) => ({ id: p.id, club: p.club, score: cyScore(p), scoreLabel: fmtW(cyScore(p)), line: pitLine(p) })) });
  const pen = a.pit.filter((p) => p.role === "RP" && p.t.G >= 5).sort((p, q) => cyScore(q) + q.t.SV * 0.03 - (cyScore(p) + p.t.SV * 0.03)).slice(0, n);
  out.push({ title: "Reliever of the Year", blurb: "Best relief WAR, with a little credit for saves.", rows: pen.map((p) => ({ id: p.id, club: p.club, score: cyScore(p), scoreLabel: fmtW(cyScore(p)), line: pitLine(p) })) });
  const rookies = all.filter((x) => { const c = (x.bat ?? x.pit)?.card; return !!c?.bio?.debut && c.bio.debut === c.year; }).sort((p, q) => q.war - p.war).slice(0, n);
  if (rookies.length) out.push({ title: "Rookie of the Year", blurb: "Best WAR from a card of a player's first season.", rows: rookies.map((x) => ({ id: x.id, club: clubOfId(x.id), score: x.war, scoreLabel: fmtW(x.war), line: line(x) })) });
  const old = all.filter((x) => ((x.bat ?? x.pit)?.card?.year ?? 9999) < 1920).sort((p, q) => q.war - p.war).slice(0, n);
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
