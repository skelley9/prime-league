/**
 * Season splits (D-130): every player's sim stats cut by situation, kept as
 * the games are played so they always add up to his season line.
 *
 * - By plate appearance (from the engine, `SplitSet`): vs left- and
 *   right-handed pitchers (for a pitcher: vs batters hitting from each side),
 *   bases empty, men on, runners in scoring position, late and close.
 * - By game: home and away, and by month of a real calendar (opening day is
 *   April 1, one game day a day; late games fold into Sep/Oct).
 *
 * Lines are arrays in a fixed key order to keep saves small.
 */
import { SPLIT_KEYS, SPLIT_SITS, type BatLine, type PitLine, type SplitSet } from "@prime/engine";

export const BAT_SPLIT_KEYS = ["G", "PA", "AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "HBP", "SO", "SB", "CS", "SF"] as const;
export const PIT_SPLIT_KEYS = ["G", "GS", "BF", "outs", "H", "HR", "BB", "HBP", "SO", "R", "ER", "W", "L", "SV"] as const;
export const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep/Oct"] as const;

/** The month (index into MONTHS) of a game day. */
export function monthOf(day: number): number {
  // Apr 30, May 31, Jun 30, Jul 31, Aug 31 days; everything after is Sep/Oct.
  const starts = [0, 30, 61, 91, 122, 153];
  let m = 0;
  while (m + 1 < starts.length && day >= starts[m + 1]!) m++;
  return m;
}

export interface SideSplits {
  /** By plate appearance, from the engine. */
  sp: SplitSet;
  home: number[];
  away: number[];
  /** By month; a month with no games is absent (null). */
  month: (number[] | null)[];
  /** Win probability added this season (D-135); absent before it was kept. */
  wpa?: number;
  /** Runs added from the base-out state this season (RE24, D-135). */
  re24?: number;
  /** Total win-probability swing of his plate appearances (leverage = swing per PA over the league's). */
  swing?: number;
}
export interface PlayerSplits { bat?: SideSplits; pit?: SideSplits }

const zeros = (n: number) => new Array<number>(n).fill(0);
const newSide = (): SideSplits => ({ sp: {}, home: [], away: [], month: [] });

/** Add a line's flat engine splits to the season's, situation by situation (a situation that never came up stays absent). */
function addSp(into: SplitSet, from: number[] | undefined) {
  if (!from) return;
  const n = SPLIT_KEYS.length;
  SPLIT_SITS.forEach((k, s) => {
    if (!from[s * n]) return; // no plate appearances in this situation
    const t = (into[k] ??= zeros(n));
    for (let i = 0; i < n; i++) t[i]! += from[s * n + i]!;
  });
}

function addLine(side: SideSplits, slot: "home" | "away", month: number, keys: readonly string[], line: Record<string, number>, extra: Record<string, number>) {
  const row = (arr: number[]) => { if (!arr.length) arr.push(...zeros(keys.length)); for (let i = 0; i < keys.length; i++) arr[i]! += extra[keys[i]!] ?? line[keys[i]!] ?? 0; };
  row(side[slot]);
  while (side.month.length <= month) side.month.push(null);
  row((side.month[month] ??= []));
}

/** A running total kept to a few decimals. A sum just under nothing rounds to -0, which a saved league doesn't give back (D-201): it's 0. */
const sumTo = (sum: number | undefined, x: number, scale: number) => Math.round(((sum ?? 0) + x) * scale) / scale + 0;

/** Add one game's lines to the season splits, then drop the per-PA splits from the lines (box scores stay small). */
export function addSplits(all: Record<string, PlayerSplits>, lines: { bat: BatLine[]; pit: PitLine[] }, home: boolean, day: number) {
  const m = monthOf(day);
  for (const l of lines.bat) {
    const s = ((all[l.id] ??= {}).bat ??= newSide());
    addSp(s.sp, l.sp);
    if (l.wpa !== undefined) s.wpa = sumTo(s.wpa, l.wpa, 1e4);
    if (l.re24 !== undefined) s.re24 = sumTo(s.re24, l.re24, 1e3);
    if (l.swing !== undefined) s.swing = sumTo(s.swing, l.swing, 1e4);
    addLine(s, home ? "home" : "away", m, BAT_SPLIT_KEYS, l as unknown as Record<string, number>, { G: 1 });
    delete l.sp;
  }
  for (const l of lines.pit) {
    const s = ((all[l.id] ??= {}).pit ??= newSide());
    addSp(s.sp, l.sp);
    if (l.wpa !== undefined) s.wpa = sumTo(s.wpa, l.wpa, 1e4);
    if (l.re24 !== undefined) s.re24 = sumTo(s.re24, l.re24, 1e3);
    if (l.swing !== undefined) s.swing = sumTo(s.swing, l.swing, 1e4);
    addLine(s, home ? "home" : "away", m, PIT_SPLIT_KEYS, l as unknown as Record<string, number>, { G: 1 });
    delete l.sp;
  }
}

/** A split line as named numbers. */
export const named = <K extends string>(keys: readonly K[], arr: number[] | null | undefined): Record<K, number> | null =>
  arr && arr.length ? (Object.fromEntries(keys.map((k, i) => [k, arr[i] ?? 0])) as Record<K, number>) : null;
