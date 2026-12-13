/**
 * Game logs (D-117): every game a player appeared in, read from the box
 * scores this device stored when it played the days, and (online) from the
 * shared box-score table for days another member played.
 */
import type { CompactBox } from "../online/cloud.js";
import type { StoredGame } from "./league.js";

/** A stored game cut to the lines a game log needs. */
export function compactBox(g: StoredGame): CompactBox {
  const b = g.box;
  return {
    day: g.summary.day, away: g.summary.away, home: g.summary.home, ar: g.summary.awayRuns, hr: g.summary.homeRuns,
    bat: [...b.away.batting, ...b.home.batting].map((l) => [l.id, l.PA, l.AB, l.R, l.H, l["2B"], l["3B"], l.HR, l.RBI, l.BB, l.SO, l.SB, l.HBP, ...(l.wpa === undefined ? [] : [Math.round(l.wpa * 1000) / 1000])]),
    pit: [...b.away.pitching, ...b.home.pitching].map((l) => [l.id, l.outs, l.H, l.R, l.ER, l.BB, l.SO, l.HR, l.pitches, l.GS, l.W, l.L, l.SV, ...(l.wpa === undefined ? [] : [Math.round(l.wpa * 1000) / 1000])]),
  };
}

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
