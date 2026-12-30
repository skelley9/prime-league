/**
 * Game logs (D-117): every game a player appeared in, read from the box
 * scores this device stored when it played the days, and (online) from the
 * shared box-score table for days another member played.
 */
import type { CompactBox } from "../online/cloud.js";
import type { GameSummary } from "@prime/season";
import type { StoredGame } from "./league.js";
import type { LeagueSave } from "./model.js";

/** A stored game cut to the lines a game log needs. */
export function compactBox(g: StoredGame): CompactBox {
  const b = g.box;
  return {
    day: g.summary.day, away: g.summary.away, home: g.summary.home, ar: g.summary.awayRuns, hr: g.summary.homeRuns, ...(Number.isFinite(b.away.errors) && Number.isFinite(b.home.errors) ? { e: [b.away.errors, b.home.errors] as [number, number] } : {}),
    bat: [...b.away.batting, ...b.home.batting].map((l) => [l.id, l.PA, l.AB, l.R, l.H, l["2B"], l["3B"], l.HR, l.RBI, l.BB, l.SO, l.SB, l.HBP, ...(l.wpa === undefined ? [] : [Math.round(l.wpa * 1000) / 1000])]),
    pit: [...b.away.pitching, ...b.home.pitching].map((l) => [l.id, l.outs, l.H, l.R, l.ER, l.BB, l.SO, l.HR, l.pitches, l.GS, l.W, l.L, l.SV, ...(l.wpa === undefined ? [] : [Math.round(l.wpa * 1000) / 1000])]),
  };
}

/** A compact box (from the league server) as a box score: lines without the fielding and baserunning extras. */
export function fromCompact(key: string, g: GameSummary, c: CompactBox): StoredGame {
  const side = (club: string, runs: number, ls?: number[], e?: number) => {
    const mine = (r: (string | number)[]) => String(r[0]).endsWith(`@${club}`);
    const batting = c.bat.filter(mine).map((r) => ({ id: String(r[0]), PA: +r[1]!, AB: +r[2]!, R: +r[3]!, H: +r[4]!, "2B": +r[5]!, "3B": +r[6]!, HR: +r[7]!, RBI: +r[8]!, BB: +r[9]!, SO: +r[10]!, SB: +r[11]!, HBP: +r[12]!, CS: 0, SH: 0, SF: 0, GIDP: 0, ROE: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    const pitching = c.pit.filter(mine).map((r) => ({ id: String(r[0]), outs: +r[1]!, H: +r[2]!, R: +r[3]!, ER: +r[4]!, BB: +r[5]!, SO: +r[6]!, HR: +r[7]!, pitches: +r[8]!, GS: +r[9]!, W: +r[10]!, L: +r[11]!, SV: +r[12]!, BF: 0, "2B": 0, "3B": 0, HBP: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    return { id: club, runs, hits: batting.reduce((t, b) => t + b.H, 0), errors: e ?? Number.NaN, lineScore: ls ?? [], batting, pitching };
  };
  return {
    key, summary: g,
    box: { away: side(g.away, g.awayRuns, g.ls?.[0], c.e?.[0]), home: side(g.home, g.homeRuns, g.ls?.[1], c.e?.[1]), innings: g.innings, winner: g.homeRuns > g.awayRuns ? "home" : "away", winningPitcher: g.wp, losingPitcher: g.lp, savePitcher: g.sv },
  };
}

/** "league:r:123" taken apart: the regular season ("r") or the playoffs ("p"), and the game's place in it. */
export function parseKey(key: string): { phase: "r" | "p"; i: number } | null {
  const m = /:(r|p):(\d+)$/.exec(key);
  return m ? { phase: m[1] as "r" | "p", i: Number(m[2]) } : null;
}

/** The game a key names in this season, or undefined: keys repeat from season to season. */
export function summaryOf(save: LeagueSave, key: string): GameSummary | undefined {
  const k = parseKey(key);
  return k ? (k.phase === "r" ? save.season?.games : save.post?.state.games)?.[k.i] : undefined;
}

/** Whether a stored box is this season's game: a new season starts its keys over, so last season's boxes sit under the same ones (D-191). */
export function isThisGame(save: LeagueSave, key: string, x: { day: number; away: string; home: string; ar: number; hr: number }): boolean {
  const g = summaryOf(save, key);
  return !!g && g.day === x.day && g.away === x.away && g.home === x.home && g.awayRuns === x.ar && g.homeRuns === x.hr;
}
const scoreOf = (g: GameSummary) => ({ day: g.day, away: g.away, home: g.home, ar: g.awayRuns, hr: g.homeRuns });
export const isThisStored = (save: LeagueSave, x: StoredGame) => isThisGame(save, x.key, scoreOf(x.summary));

export interface BatLog { key: string; day: number; opp: string; home: boolean; result: string; PA: number; AB: number; R: number; H: number; d2: number; d3: number; HR: number; RBI: number; BB: number; SO: number; SB: number; HBP: number; wpa?: number }
export interface PitLog { key: string; day: number; opp: string; home: boolean; result: string; outs: number; H: number; R: number; ER: number; BB: number; SO: number; HR: number; pitches: number; GS: number; dec: string; wpa?: number }

/** One player's games, oldest first. `who` is the season key, "cardId@clubId". */
export function gameLog(boxes: { key: string; box: CompactBox }[], who: string): { bat: BatLog[]; pit: PitLog[] } {
  const club = who.slice(who.indexOf("@") + 1);
  const bat: BatLog[] = [], pit: PitLog[] = [];
  const sorted = [...boxes].sort((a, b) => a.box.day - b.box.day || a.key.localeCompare(b.key, "en", { numeric: true }));
  for (const { key, box } of sorted) {
    const home = box.home === club;
    if (!home && box.away !== club) continue;
    const us = home ? box.hr : box.ar, them = home ? box.ar : box.hr;
    const result = `${us > them ? "W" : us < them ? "L" : "T"} ${us}-${them}`;
    const opp = home ? box.away : box.home;
    const b = box.bat.find((l) => l[0] === who);
    if (b) { const n = b.slice(1) as number[]; bat.push({ key, day: box.day, opp, home, result, PA: n[0]!, AB: n[1]!, R: n[2]!, H: n[3]!, d2: n[4]!, d3: n[5]!, HR: n[6]!, RBI: n[7]!, BB: n[8]!, SO: n[9]!, SB: n[10]!, HBP: n[11] ?? 0, ...(n[12] !== undefined ? { wpa: n[12] } : {}) }); }
    const p = box.pit.find((l) => l[0] === who);
    if (p) { const n = p.slice(1) as number[]; pit.push({ key, day: box.day, opp, home, result, outs: n[0]!, H: n[1]!, R: n[2]!, ER: n[3]!, BB: n[4]!, SO: n[5]!, HR: n[6]!, pitches: n[7]!, GS: n[8]!, dec: n[9] ? "W" : n[10] ? "L" : n[11] ? "S" : "", ...(n[12] !== undefined ? { wpa: n[12] } : {}) }); }
  }
  return { bat, pit };
}
