/**
 * Who can play where. A hitter is eligible at a position he actually played
 * that season (10+ games, or 20% of his games in the field), plus the moves
 * scouts accept without argument: a center fielder can play the corners and a
 * shortstop can play second or third. Pitchers split into starters and
 * relievers by how they were used.
 */
import { FIELD_POSITIONS, type Card, type Pos } from "./types.js";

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
export const isPitcher = (c: Card) => !!c.pit;
export function isStarter(c: Card): boolean {
  if (!c.pit) return false;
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
