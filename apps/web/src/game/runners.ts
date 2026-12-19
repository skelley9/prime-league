/**
 * Who is on which base, rebuilt from the play-by-play (D-180). The engine logs
 * the base state as a bitmask and who scored; this follows each runner by id so
 * the live game can draw the right little player on the right bag and run him
 * around on a hit. Where the log can't say who was put out (a fielder's choice,
 * a double play), the trailing runner is taken; a caught stealing takes the
 * lead runner. It only drives the drawing.
 */
import type { PbpEvent } from "@prime/engine";

export type Bases = [string | null, string | null, string | null];

const REACH = new Set(["1B", "2B", "3B", "BB", "IBB", "HBP", "ROE", "FC"]);
const sameHalf = (a: PbpEvent, b: PbpEvent | undefined) => !!b && a.inning === b.inning && a.top === b.top;

/** Runners on first, second and third before each event (index i), and after the last one. */
export function basesBefore(pbp: PbpEvent[]): Bases[] {
  const out: Bases[] = [];
  let occ: Bases = [null, null, null];
  for (let i = 0; i < pbp.length; i++) {
    const e = pbp[i]!;
    // Trust the logged mask: clear what it says is empty, mark unknown runners.
    occ = occ.map((id, b) => (e.basesBefore & (1 << b) ? id ?? "?" : null)) as Bases;
    out.push(occ);
    const next = pbp[i + 1];
    if (!sameHalf(e, next)) { occ = [null, null, null]; continue; }
    const mask = next!.basesBefore;
    const scored = new Set(e.scored ?? []);
    const cands: string[] = [occ[2], occ[1], occ[0]].filter((x): x is string => !!x && !scored.has(x));
    const batter = REACH.has(e.event) && !scored.has(e.batter);
    if (batter) cands.push(e.batter);
    const k = [0, 1, 2].filter((b) => mask & (1 << b)).length;
    while (cands.length > k) {
      if (e.event.startsWith("CS") || e.event.startsWith("PO")) cands.shift();
      else cands.splice(Math.max(0, batter ? cands.length - 2 : cands.length - 1), 1);
    }
    const bags = [2, 1, 0].filter((b) => mask & (1 << b));
    const nx: Bases = [null, null, null];
    bags.forEach((b, j) => { nx[b] = cands[j] ?? "?"; });
    occ = nx;
  }
  out.push([null, null, null]);
  return out;
}

export interface Move {
  id: string;
  /** Base path position: 0 home, 1 first, 2 second, 3 third, 4 home again (scored). */
  from: number;
  to: number;
  /** Put out on the play: he stops short and leaves the field. */
  out?: boolean;
  batter?: boolean;
}

/** How every runner (and the batter) moves on event i. */
export function movesOn(pbp: PbpEvent[], bases: Bases[], i: number): Move[] {
  const e = pbp[i];
  if (!e) return [];
  const before = bases[i]!;
  const after = sameHalf(e, pbp[i + 1]) ? bases[i + 1]! : null;
  const scored = new Set(e.scored ?? []);
  const where = (id: string) => (after ? after.indexOf(id) : -1);
  const moves: Move[] = [];
  before.forEach((id, b) => {
    if (!id) return;
    const w = where(id);
    if (scored.has(id)) moves.push({ id, from: b + 1, to: 4 });
    else if (w >= 0) moves.push({ id, from: b + 1, to: w + 1 });
    else if (after) moves.push({ id, from: b + 1, to: b + 1.6, out: true });
    else moves.push({ id, from: b + 1, to: b + 1 }); // the inning ended: stranded
  });
  if (e.event.startsWith("SUB")) return moves;
  if (scored.has(e.batter)) moves.push({ id: e.batter, from: 0, to: 4, batter: true });
  else if (where(e.batter) >= 0) moves.push({ id: e.batter, from: 0, to: where(e.batter) + 1, batter: true });
  else if (["OUT:GB", "DP", "SH", "FC", "ROE"].includes(e.event) || (REACH.has(e.event) && !after)) moves.push({ id: e.batter, from: 0, to: REACH.has(e.event) ? 1 : 0.85, out: !REACH.has(e.event), batter: true });
  return moves;
}

/** A point on the base path (field feet, home at the origin, second up). */
export function basePoint(pos: number): [number, number] {
  const P: [number, number][] = [[0, 0], [63.6, -63.6], [0, -127.3], [-63.6, -63.6], [0, 0]];
  const p = Math.max(0, Math.min(4, pos));
  const i = Math.min(3, Math.floor(p)), f = p - i;
  const a = P[i]!, b = P[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
