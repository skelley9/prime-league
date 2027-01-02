/**
 * Who can play where. A hitter is eligible at a position he actually played
 * that season (10+ games, or 20% of his games in the field), plus the moves
 * scouts accept without argument: a center fielder can play the corners and a
 * shortstop can play second or third. Pitchers split into starters and
 * relievers by how they were used.
 */
import { FIELD_POSITIONS, type Card, type Pos } from "./types.js";
import { paceOuts } from "./usage.js";

const DOWNHILL: Partial<Record<Pos, Pos[]>> = { CF: ["LF", "RF"], SS: ["2B", "3B"] };

export type SlotPos = Pos | "SP" | "RP" | "BN";

const fieldGames = (c: Card) => FIELD_POSITIONS.reduce((s, p) => s + (c.posG[p] ?? 0), 0);

/** Positions where the card has real games (not counting downhill moves). */
export function naturalPositions(c: Card): Pos[] {
  if (!c.bat) return [];
  const tot = fieldGames(c);
  const out = FIELD_POSITIONS.filter((p) => {
    const g = c.posG[p] ?? 0;
    return g >= 10 || (tot > 0 && g >= 0.2 * tot);
  });
  if (c.pos !== "P" && c.pos !== "DH" && !out.includes(c.pos)) out.unshift(c.pos);
  return out;
}

export function fieldPositions(c: Card): Pos[] {
  const nat = naturalPositions(c);
  const out = new Set(nat);
  for (const p of nat) for (const q of DOWNHILL[p] ?? []) out.add(q);
  return FIELD_POSITIONS.filter((p) => out.has(p));
}

export const isHitter = (c: Card) => !!c.bat && (c.pos !== "P" || c.twoWay);
/**
 * A pitcher: by trade, a two-way man, or a position player who pitched 10 innings or more (at a season's pace). One who
 * threw an inning in a blowout isn't, and never fills a pitcher's spot (D-199).
 */
export const isPitcher = (c: Card) => !!c.pit && (c.pos === "P" || c.twoWay || paceOuts(c) >= 30);
export function isStarter(c: Card): boolean {
  if (!isPitcher(c)) return false;
  const g = c.pline?.g ?? 0, gs = c.pline?.gs ?? 0;
  return gs >= 8 || (g > 0 && gs / g >= 0.5);
}

export function eligible(c: Card, pos: SlotPos): boolean {
  switch (pos) {
    case "SP": return isStarter(c);
    case "RP": return isPitcher(c);
    case "P": return isPitcher(c);
    case "DH": return isHitter(c);
    case "BN": return isHitter(c);
    default: return isHitter(c) && fieldPositions(c).includes(pos);
  }
}

/** True when the card plays the position only via a downhill move. */
export const isDownhill = (c: Card, pos: Pos) => !naturalPositions(c).includes(pos) && fieldPositions(c).includes(pos);

/**
 * One standard deviation of fielding runs per 150 games among regulars at each
 * position (D-090, docs/RATINGS.md). The outfield grade is pooled in Lahman;
 * center field gets a little more of it and the corners a little less.
 */
const DEF_SD: Partial<Record<Pos, number>> = { C: 3.5, "1B": 4.5, "2B": 10.7, "3B": 7.2, SS: 10.6, LF: 8.8, CF: 10.8, RF: 8.8 };

/**
 * Fielding runs per 150 games a card saves at a position (D-105), from its
 * Defense grade there: 50 is average, 10 points one standard deviation. A
 * position he reaches by a move down the spectrum (a shortstop at second)
 * keeps his best grade's standing, less a run. A card without grades fields
 * like an average player. Null: he can't play it (the engine charges an
 * out-of-position cost). `can`: where he can play, when the caller knows.
 */
export function defRuns(c: Card, pos: Pos, can: Pos[] = fieldPositions(c)): number | null {
  if (pos === "DH" || pos === "P") return 0;
  if (!can.includes(pos)) return null;
  const sd = DEF_SD[pos] ?? 8;
  const g = c.def?.[pos]?.[0];
  if (typeof g === "number") return ((g - 50) / 10) * sd;
  const zs = Object.values(c.def ?? {}).map((x) => x?.[0]).filter((x): x is number => typeof x === "number").map((x) => (x - 50) / 10);
  return zs.length ? Math.max(...zs) * sd - 1 : 0;
}
