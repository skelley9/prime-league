/**
 * Game logs (D-117): every game a player appeared in, read from the box
 * scores this device stored when it played the days, and (online) from the
 * shared box-score table for days another member played.
 */
import type { CompactBox } from "../online/cloud.js";
import type { BatLine, PitLine } from "@prime/engine";
import type { GameSummary } from "@prime/season";
import { fmtIp } from "./format.js";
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

/**
 * A compact box (from the league server) as a box score: lines without the fielding and baserunning extras.
 * `sideOf` says whose line it is where that isn't the player's club: an All-Star plays for his side (D-206).
 */
export function fromCompact(key: string, g: GameSummary, c: CompactBox, sideOf?: (id: string) => string | undefined): StoredGame {
  const side = (club: string, runs: number, ls?: number[], e?: number) => {
    const mine = (r: (string | number)[]) => (sideOf ? sideOf(String(r[0])) === club : String(r[0]).endsWith(`@${club}`));
    const batting = c.bat.filter(mine).map((r) => ({ id: String(r[0]), PA: +r[1]!, AB: +r[2]!, R: +r[3]!, H: +r[4]!, "2B": +r[5]!, "3B": +r[6]!, HR: +r[7]!, RBI: +r[8]!, BB: +r[9]!, SO: +r[10]!, SB: +r[11]!, HBP: +r[12]!, CS: 0, SH: 0, SF: 0, GIDP: 0, ROE: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    const pitching = c.pit.filter(mine).map((r) => ({ id: String(r[0]), outs: +r[1]!, H: +r[2]!, R: +r[3]!, ER: +r[4]!, BB: +r[5]!, SO: +r[6]!, HR: +r[7]!, pitches: +r[8]!, GS: +r[9]!, W: +r[10]!, L: +r[11]!, SV: +r[12]!, BF: 0, "2B": 0, "3B": 0, HBP: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    return { id: club, runs, hits: batting.reduce((t, b) => t + b.H, 0), errors: e ?? Number.NaN, lineScore: ls ?? [], batting, pitching };
  };
  return {
    key, summary: g,
    box: { away: side(g.away, g.awayRuns, g.ls?.[0], c.e?.[0]), home: side(g.home, g.homeRuns, g.ls?.[1], c.e?.[1]), innings: g.innings, winner: g.homeRuns > g.awayRuns ? "home" : "away", winningPitcher: g.wp, losingPitcher: g.lp, savePitcher: g.sv },
  };
}

/** "league:r:123" taken apart: the regular season ("r"), the playoffs ("p") or the All-Star Game ("s"), and the game's place in it. */
export function parseKey(key: string): { phase: "r" | "p" | "s"; i: number } | null {
  const m = /:(r|p|s):(\d+)$/.exec(key);
  return m ? { phase: m[1] as "r" | "p" | "s", i: Number(m[2]) } : null;
}

/** The game a key names in this season, or undefined: keys repeat from season to season. */
export function summaryOf(save: LeagueSave, key: string): GameSummary | undefined {
  const k = parseKey(key);
  if (k?.phase === "s") return save.star?.season === (save.seasonNo ?? 1) ? save.star.g : undefined;
  return k ? (k.phase === "r" ? save.season?.games : save.post?.state.games)?.[k.i] : undefined;
}

/** A hitter's night in runs: linear weights, the runs he scored and drove in, and how much he swung the game. */
const batNight = (b: BatLine) => 0.47 * (b.H - b["2B"] - b["3B"] - b.HR) + 0.77 * b["2B"] + 1.05 * b["3B"] + 1.4 * b.HR + 0.32 * (b.BB + b.HBP) + 0.2 * b.SB - 0.27 * (b.AB - b.H) + 0.15 * (b.R + b.RBI) + 5 * (b.wpa ?? 0);
/** A pitcher's: the runs he kept off the board, his strikeouts, and how much he swung the game. */
const armNight = (p: PitLine) => (4.6 * p.outs) / 27 - p.R + 0.05 * p.SO + 5 * (p.wpa ?? 0);
/**
 * The star of a game (D-206): the best night on the winning side, by what he did and by how much it swung the game. Win
 * probability alone (D-143) made stars of a man who went 1-for-3 in a four-run first. `arms` is how much a pitcher's
 * night counts: an All-Star MVP is nearly always a hitter.
 */
export function gameStar(box: StoredGame["box"], arms = 1): { id: string; line: string } | null {
  const won = box.home.runs > box.away.runs ? box.home : box.away;
  const some = (n: number, what: string) => (n ? `, ${n > 1 ? `${n} ` : ""}${what}` : "");
  const all = [
    ...won.batting.map((b) => ({ id: b.id, v: batNight(b), line: `${b.H}-for-${b.AB}${some(b["2B"], "2B")}${some(b["3B"], "3B")}${some(b.HR, "HR")}${some(b.RBI, "RBI")}${some(b.R, "R")}${some(b.SB, "SB")}` })),
    ...won.pitching.map((p) => ({ id: p.id, v: arms * armNight(p), line: `${fmtIp(p.outs)} IP, ${p.H} H, ${p.ER} ER, ${p.SO} K${p.W ? ", the win" : p.SV ? ", the save" : ""}` })),
  ].sort((a, b) => b.v - a.v)[0];
  return all ? { id: all.id, line: all.line } : null;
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
