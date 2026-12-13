/**
 * Win expectancy (D-135): the home club's chance to win from any inning,
 * half, outs, bases and score, built from how often the batting side scores
 * 0, 1, ... 10+ more runs from each base-out state before the half ends. That
 * distribution was measured from this engine (`bench/win-exp.ts`: 60,000
 * games of league-average clubs in the 2019 environment, 4.70 R/G), so win
 * probability added (WPA) is in line with the sim's own scoring. Both sides
 * are treated as average and the home edge is left out, so a tied game
 * before the first pitch is .500.
 */
export const RUN_DIST: readonly (readonly number[])[] = [
  [7168, 1484, 734, 346, 155, 67, 27, 11, 4, 2, 1], // 0 out, bases 0
  [5874, 1531, 1314, 693, 331, 150, 64, 26, 10, 4, 2], // 0 out, bases 1
  [4197, 2981, 1464, 731, 358, 159, 62, 30, 12, 4, 3], // 0 out, bases 2
  [4021, 1936, 1387, 1349, 707, 341, 148, 65, 27, 12, 8], // 0 out, bases 3
  [2057, 5117, 1478, 735, 340, 150, 77, 33, 11, 0, 2], // 0 out, bases 4
  [2015, 3775, 1536, 1357, 698, 346, 161, 65, 25, 13, 10], // 0 out, bases 5
  [1963, 2390, 2816, 1505, 711, 349, 167, 59, 26, 7, 6], // 0 out, bases 6
  [1599, 2504, 1855, 1420, 1314, 714, 330, 144, 63, 31, 25], // 0 out, bases 7
  [8237, 1044, 434, 175, 69, 26, 10, 3, 1, 0, 0], // 1 out, bases 0
  [7279, 1063, 960, 419, 174, 66, 24, 10, 4, 1, 1], // 1 out, bases 1
  [5934, 2325, 1023, 438, 179, 65, 24, 9, 3, 1, 0], // 1 out, bases 2
  [5793, 1523, 984, 976, 436, 179, 68, 26, 10, 3, 2], // 1 out, bases 3
  [3895, 4327, 1053, 427, 181, 75, 29, 7, 3, 0, 1], // 1 out, bases 4
  [4341, 2903, 1098, 975, 410, 159, 71, 27, 10, 4, 2], // 1 out, bases 5
  [3799, 2173, 2242, 1062, 442, 165, 72, 28, 11, 4, 2], // 1 out, bases 6
  [3652, 2135, 1505, 992, 991, 431, 183, 69, 28, 9, 5], // 1 out, bases 7
  [9202, 543, 173, 56, 18, 6, 2, 1, 0, 0, 0], // 2 out, bases 0
  [8647, 568, 529, 174, 56, 18, 5, 2, 1, 0, 0], // 2 out, bases 1
  [7693, 1502, 550, 172, 56, 17, 7, 2, 1, 0, 0], // 2 out, bases 2
  [7569, 1107, 528, 540, 174, 56, 17, 7, 2, 1, 0], // 2 out, bases 3
  [7252, 1933, 555, 173, 59, 18, 6, 3, 1, 0, 0], // 2 out, bases 4
  [7202, 1442, 565, 532, 169, 59, 20, 7, 2, 1, 0], // 2 out, bases 5
  [7166, 480, 1543, 553, 177, 53, 19, 6, 2, 1, 0], // 2 out, bases 6
  [6545, 987, 1087, 556, 556, 184, 57, 20, 5, 1, 0], // 2 out, bases 7
];

const K = 11, D = 25, W = 2 * D + 1, MAXI = 30, KEEP = 12;
const P = RUN_DIST.map((r) => { const n = r.reduce((a, b) => a + b, 0); return r.map((x) => x / n); });
const tables = new Map<string, Float64Array>();

/** mid[((i * 2 + h) * 24 + state) * W + d + D] for innings 1..KEEP (later ones use KEEP). */
function build(innings: number, ghost: boolean): Float64Array {
  const key = `${innings}|${ghost ? 1 : 0}`;
  const have = tables.get(key);
  if (have) return have;
  const clamp = (d: number) => (d < -D ? -D : d > D ? D : d);
  // start[i][h][d]: the chance at the start of a half (i from 1 to MAXI + 1).
  const start = Array.from({ length: MAXI + 2 }, () => [new Float64Array(W), new Float64Array(W)] as const);
  for (let d = -D; d <= D; d++) { start[MAXI + 1]![0][d + D] = d > 0 ? 1 : d < 0 ? 0 : 0.5; start[MAXI + 1]![1][d + D] = start[MAXI + 1]![0][d + D]!; }
  const end = (i: number, h: number, d: number): number => {
    d = clamp(d);
    if (h === 0) return i >= innings && d > 0 ? 1 : start[i]![1][d + D]!;
    return i >= innings && d !== 0 ? (d > 0 ? 1 : 0) : start[i + 1]![0][d + D]!;
  };
  const mid = (i: number, h: number, s: number, d: number) => {
    const p = P[s]!;
    let v = 0;
    for (let r = 0; r < K; r++) v += p[r]! * end(i, h, h === 0 ? d - r : d + r);
    return v;
  };
  const opening = (i: number) => (ghost && i > innings ? 2 : 0);
  for (let i = MAXI; i >= 1; i--) for (let h = 1; h >= 0; h--) for (let d = -D; d <= D; d++) start[i]![h]![d + D] = mid(i, h, opening(i), d);
  const out = new Float64Array((KEEP + 1) * 2 * 24 * W);
  for (let i = 1; i <= KEEP; i++) for (let h = 0; h < 2; h++) for (let s = 0; s < 24; s++) for (let d = -D; d <= D; d++) out[((i * 2 + h) * 24 + s) * W + d + D] = mid(i, h, s, d);
  tables.set(key, out);
  return out;
}

/**
 * The home club's chance to win with `outs` out and `bases` occupied (1 first,
 * 2 second, 4 third) in this half, home leading by `homeLead`. Three outs means
 * the half just ended; a home lead in the bottom of the last inning or later
 * means the game is over.
 */
export function winExp(inning: number, top: boolean, outs: number, bases: number, homeLead: number, opts: { innings?: number; ghost?: boolean } = {}): number {
  const innings = opts.innings ?? 9;
  if (!top && inning >= innings && homeLead > 0) return 1;
  const t = build(innings, !!opts.ghost);
  const i = Math.min(KEEP, Math.max(1, inning));
  const d = homeLead < -D ? -D : homeLead > D ? D : homeLead;
  if (outs >= 3) {
    if (top) {
      if (inning >= innings && d > 0) return 1;
      return t[((i * 2 + 1) * 24 + (opts.ghost && inning > innings ? 2 : 0)) * W + d + D]!;
    }
    if (inning >= innings && d !== 0) return d > 0 ? 1 : 0;
    const n = Math.min(KEEP, inning + 1);
    return t[((n * 2) * 24 + (opts.ghost && inning + 1 > innings ? 2 : 0)) * W + d + D]!;
  }
  return t[((i * 2 + (top ? 0 : 1)) * 24 + outs * 8 + bases) * W + d + D]!;
}

/** Expected runs for the rest of the half from each base-out state (outs * 8 + bases), from RUN_DIST; 0 once three are out. */
export const RUN_EXP: readonly number[] = P.map((p) => p.reduce((a, x, r) => a + x * r, 0));
export const runExp = (outs: number, bases: number): number => (outs >= 3 ? 0 : RUN_EXP[outs * 8 + bases]!);
