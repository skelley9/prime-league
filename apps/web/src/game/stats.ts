/**
 * Season numbers for people: rate stats, leaderboards with real qualifiers,
 * and the awards (MVP, Ace of the Year, Fireman, Manager and Executive of the
 * Year). Runs come from linear weights against the league's own rates, so a
 * leader in a slugging league and one in a pitching league compare fairly.
 */
import type { Pool } from "@prime/draft";
import { cardIdOf, table, type BatTotals, type PitTotals, type SeasonState } from "@prime/season";
import type { LeagueSave } from "./model.js";

export const avg = (b: BatTotals) => (b.AB ? b.H / b.AB : 0);
export const obp = (b: BatTotals) => { const d = b.AB + b.BB + b.HBP + b.SF; return d ? (b.H + b.BB + b.HBP) / d : 0; };
export const slg = (b: BatTotals) => (b.AB ? (b.H + b["2B"] + 2 * b["3B"] + 3 * b.HR) / b.AB : 0);
export const ops = (b: BatTotals) => obp(b) + slg(b);
export const ip = (p: PitTotals) => p.outs / 3;
export const era = (p: PitTotals) => (p.outs ? (27 * p.ER) / p.outs : 0);
export const whip = (p: PitTotals) => (p.outs ? (3 * (p.H + p.BB)) / p.outs : 0);
export const k9 = (p: PitTotals) => (p.outs ? (27 * p.SO) / p.outs : 0);
export const fmtIp = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
export const rate3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));

/** Batting runs above average (linear weights, outs at the league's own value). */
export function batRuns(b: BatTotals, lg: { woba: number; runsPerOut: number }): number {
  const singles = b.H - b["2B"] - b["3B"] - b.HR;
  const runs = 0.69 * b.BB + 0.72 * b.HBP + 0.89 * singles + 1.27 * b["2B"] + 1.62 * b["3B"] + 2.1 * b.HR + 0.2 * b.SB - 0.4 * b.CS;
  return runs - lg.woba * b.PA;
}

export interface LeagueTotals { woba: number; runsPerOut: number; ra9: number; games: number }

export function leagueTotals(st: SeasonState): LeagueTotals {
  let pa = 0, val = 0, outs = 0, runs = 0;
  for (const b of Object.values(st.bat)) {
    const singles = b.H - b["2B"] - b["3B"] - b.HR;
    val += 0.69 * b.BB + 0.72 * b.HBP + 0.89 * singles + 1.27 * b["2B"] + 1.62 * b["3B"] + 2.1 * b.HR + 0.2 * b.SB - 0.4 * b.CS;
    pa += b.PA;
  }
  for (const p of Object.values(st.pit)) { outs += p.outs; runs += p.R; }
  const teamGames = st.standings.reduce((t, s) => t + s.w + s.l + s.t, 0) / Math.max(1, st.standings.length);
  return { woba: pa ? val / pa : 0.3, runsPerOut: outs ? runs / outs : 0.17, ra9: outs ? (27 * runs) / outs : 4.5, games: teamGames };
}

export interface Row<T> { id: string; card: string; club: string; t: T }

export function rows<T>(save: LeagueSave, rec: Record<string, T>): Row<T>[] {
  return Object.entries(rec).map(([id, t]) => ({ id, card: cardIdOf(id), club: id.slice(id.indexOf("@") + 1), t }));
}

export interface Leader { label: string; key: string; fmt: (x: number) => string; low?: boolean; rows: { id: string; card: string; club: string; v: number }[] }

export function leaders(save: LeagueSave, st: SeasonState, n = 10): { bat: Leader[]; pit: Leader[] } {
  const lg = leagueTotals(st);
  const qPa = 3.1 * lg.games, qOuts = 3 * lg.games;
  const B = rows(save, st.bat), P = rows(save, st.pit);
  const top = <T>(list: Row<T>[], f: (t: T) => number, low = false) =>
    list.map((r) => ({ id: r.id, card: r.card, club: r.club, v: f(r.t) })).sort((a, b) => (low ? a.v - b.v : b.v - a.v)).slice(0, n);
  const qb = B.filter((r) => r.t.PA >= qPa), qp = P.filter((r) => r.t.outs >= qOuts);
  const int = (x: number) => String(Math.round(x));
  return {
    bat: [
      { label: "Batting average", key: "AVG", fmt: rate3, rows: top(qb, avg) },
      { label: "On-base %", key: "OBP", fmt: rate3, rows: top(qb, obp) },
      { label: "Slugging", key: "SLG", fmt: rate3, rows: top(qb, slg) },
      { label: "OPS", key: "OPS", fmt: rate3, rows: top(qb, ops) },
      { label: "Home runs", key: "HR", fmt: int, rows: top(B, (t) => t.HR) },
      { label: "Runs batted in", key: "RBI", fmt: int, rows: top(B, (t) => t.RBI) },
      { label: "Hits", key: "H", fmt: int, rows: top(B, (t) => t.H) },
      { label: "Stolen bases", key: "SB", fmt: int, rows: top(B, (t) => t.SB) },
      { label: "Batting runs", key: "RUNS", fmt: (x) => (x >= 0 ? "+" : "") + x.toFixed(0), rows: top(B, (t) => batRuns(t, lg)) },
    ],
    pit: [
      { label: "Earned run average", key: "ERA", fmt: (x) => x.toFixed(2), low: true, rows: top(qp, era, true) },
      { label: "Wins", key: "W", fmt: int, rows: top(P, (t) => t.W) },
      { label: "Strikeouts", key: "SO", fmt: int, rows: top(P, (t) => t.SO) },
      { label: "Saves", key: "SV", fmt: int, rows: top(P, (t) => t.SV) },
      { label: "WHIP", key: "WHIP", fmt: (x) => x.toFixed(2), low: true, rows: top(qp, whip, true) },
      { label: "Strikeouts per 9", key: "K9", fmt: (x) => x.toFixed(1), rows: top(qp, k9) },
      { label: "Innings", key: "IP", fmt: (x) => fmtIp(Math.round(x * 3)), rows: top(P, (t) => t.outs / 3) },
    ],
  };
}

export interface Award { title: string; who: string; club: string; line: string; why: string }

/** Awards at the end of the regular season. */
export function awards(save: LeagueSave, pool: Pool): Award[] {
  const st = save.season;
  if (!st) return [];
  const lg = leagueTotals(st);
  const club = (id: string) => save.clubs.find((c) => c.id === id)!;
  const name = (card: string) => { const c = pool.byId.get(card); return c ? `${c.name} '${String(c.year).slice(2)}` : card; };
  const out: Award[] = [];
  const B = rows(save, st.bat), P = rows(save, st.pit);
  const pitRuns = (p: PitTotals) => (lg.ra9 - (27 * p.R) / Math.max(p.outs, 1)) * (p.outs / 27);
  const value = new Map<string, number>();
  for (const r of B) value.set(r.id, (value.get(r.id) ?? 0) + batRuns(r.t, lg));
  for (const r of P) value.set(r.id, (value.get(r.id) ?? 0) + pitRuns(r.t));
  const mvp = [...value].sort((a, b) => b[1] - a[1])[0];
  if (mvp) {
    const b = st.bat[mvp[0]], p = st.pit[mvp[0]];
    const line = b && b.PA > 100 ? `${rate3(avg(b))}/${rate3(obp(b))}/${rate3(slg(b))}, ${b.HR} HR, ${b.RBI} RBI` : p ? `${p.W}-${p.L}, ${era(p).toFixed(2)} ERA, ${fmtIp(p.outs)} IP` : "";
    out.push({ title: "Most Valuable Player", who: name(cardIdOf(mvp[0])), club: club(mvp[0].slice(mvp[0].indexOf("@") + 1)).name, line, why: `${mvp[1].toFixed(0)} runs better than an average player.` });
  }
  const ace = P.filter((r) => r.t.outs >= 3 * lg.games).sort((a, b) => pitRuns(b.t) - pitRuns(a.t))[0];
  if (ace) out.push({ title: "Ace of the Year", who: name(ace.card), club: club(ace.club).name, line: `${ace.t.W}-${ace.t.L}, ${era(ace.t).toFixed(2)} ERA, ${ace.t.SO} K in ${fmtIp(ace.t.outs)} IP`, why: `${pitRuns(ace.t).toFixed(0)} runs saved against the league's ${lg.ra9.toFixed(2)} runs per nine.` });
  const fire = P.sort((a, b) => b.t.SV - a.t.SV || era(a.t) - era(b.t))[0];
  if (fire && fire.t.SV > 0) out.push({ title: "Fireman of the Year", who: name(fire.card), club: club(fire.club).name, line: `${fire.t.SV} saves, ${era(fire.t).toFixed(2)} ERA`, why: "The league's most reliable closer." });
  const t = table(st);
  const pyth = (rs: number, ra: number, g: number) => g * (rs ** 1.83 / (rs ** 1.83 + ra ** 1.83));
  const skipper = [...t].sort((a, b) => (b.w - pyth(b.rs, b.ra, b.w + b.l)) - (a.w - pyth(a.rs, a.ra, a.w + a.l)))[0];
  if (skipper) { const d = skipper.w - pyth(skipper.rs, skipper.ra, skipper.w + skipper.l); out.push({ title: "Manager of the Year", who: club(skipper.club).manager, club: club(skipper.club).name, line: `${skipper.w}-${skipper.l}`, why: `${d >= 0 ? d.toFixed(1) : "0"} more wins than the club's runs scored and allowed predict.` }); }
  const pay = (id: string) => Object.values(club(id).slots).reduce((s, cid) => s + (pool.byId.get(cid)?.salary ?? 0), 0);
  const meanPay = t.reduce((s, r) => s + pay(r.club), 0) / t.length;
  // Wins above what the payroll buys: a club at the average payroll is expected to play .500.
  const overPay = (r: (typeof t)[number]) => r.w - ((r.w + r.l) / 2) * (pay(r.club) / meanPay);
  const exec = [...t].sort((a, b) => overPay(b) - overPay(a))[0];
  if (exec) out.push({ title: "Executive of the Year", who: club(exec.club).manager, club: club(exec.club).name, line: `${exec.w}-${exec.l} on a $${pay(exec.club).toFixed(0)}M payroll`, why: "Most wins for the money." });
  return out;
}
