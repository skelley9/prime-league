/**
 * Who is on the field at each moment of a game, rebuilt from the play-by-play
 * (D-180). The engine logs the base state as a bitmask, who scored and who
 * came in for whom; this follows each runner by id so the live game can draw
 * the right little player on the right bag and run him around on a hit, and
 * says who is at the plate, on the mound and in the field (D-200). It only
 * drives the drawing.
 */
import type { Card } from "@prime/draft";
import type { PbpEvent } from "@prime/engine";
import type { ClubSave } from "./model.js";

export type Bases = [string | null, string | null, string | null];

const REACH = new Set(["1B", "2B", "3B", "BB", "IBB", "HBP", "ROE", "FC"]);
/** What a play was, bunted or not: a bunt single puts its batter on like any other (D-200). */
const kind = (e: PbpEvent) => e.event.replace(":BUNT", "");
const sameHalf = (a: PbpEvent, b: PbpEvent | undefined) => !!b && a.inning === b.inning && a.top === b.top;
/** A trip to the plate: not a steal, a wild pitch or a substitution. */
export const isPA = (e: PbpEvent) => !/^(SUB|SB|CS|WP|PB|BK)/.test(e.event);

/** Runners on first, second and third before each event (index i), and after the last one. */
export function basesBefore(pbp: PbpEvent[]): Bases[] {
  const out: Bases[] = [];
  let occ: Bases = [null, null, null];
  // Where the league puts a runner on second in extra innings, he's the last batter of the inning before, or whoever has his
  // place in the order by now: `spot` is whose place a substitute took, first to last, and `has` who holds it.
  const last: { top?: string; bottom?: string } = {}, spot = new Map<string, string>(), has = new Map<string, string>();
  const placed = (e: PbpEvent) => { const s = last[e.top ? "top" : "bottom"]; return s && (has.get(s) ?? s); };
  const nobody = (e: PbpEvent, b: number) => (b === 1 && e.inning > 9 && !e.outsBefore ? placed(e) : undefined) ?? "?";
  for (let i = 0; i < pbp.length; i++) {
    const e = pbp[i]!;
    // Trust the logged mask: clear what it says is empty, mark unknown runners.
    occ = occ.map((id, b) => (e.basesBefore & (1 << b) ? id ?? nobody(e, b) : null)) as Bases;
    out.push(occ);
    if (isPA(e)) last[e.top ? "top" : "bottom"] = spot.get(e.batter) ?? e.batter;
    else if (e.for) { const s = spot.get(e.for) ?? e.for; spot.set(e.batter, s); has.set(s, e.batter); }
    const next = pbp[i + 1];
    if (!sameHalf(e, next)) { occ = [null, null, null]; continue; }
    // A pinch runner stands where the man he runs for stood.
    if (e.event === "SUB:PR" && e.for) { occ = occ.map((id) => (id === e.for ? e.batter : id)) as Bases; continue; }
    const mask = next!.basesBefore, scored = new Set(e.scored ?? []), was = kind(e);
    const cands: string[] = [occ[2], occ[1], occ[0]].filter((x): x is string => !!x && !scored.has(x));
    // Somebody scored whom we didn't have on base (a pinch runner in a game from before he was logged): he was the one furthest along.
    for (const id of scored) if (id !== e.batter && !occ.includes(id)) cands.shift();
    const batter = REACH.has(was) && !scored.has(e.batter);
    if (batter) cands.push(e.batter);
    const k = [0, 1, 2].filter((b) => mask & (1 << b)).length;
    while (cands.length > k) {
      const gone = was.startsWith("CS") && cands.includes(e.batter) ? cands.indexOf(e.batter)
        // The lead runner is out on a failed bunt, a force at home with the bases full, or a line drive with a man on second.
        : was.startsWith("CS") || e.event === "FC:BUNT" || (was === "FC" && occ.every(Boolean)) ? 0
        : was === "LDP" && occ[1] ? cands.indexOf(occ[1])
        // On a single it's the man from second, thrown out at the plate (D-210): if he had stopped at third, nobody would be out.
        : was === "1B" && occ[1] && cands.includes(occ[1]) ? cands.indexOf(occ[1])
        // Otherwise the man from first is, on a force or a double play.
        : cands.length - (batter ? 2 : 1);
      cands.splice(Math.max(0, gone), 1);
    }
    const bags = [2, 1, 0].filter((b) => mask & (1 << b));
    const nx: Bases = [null, null, null];
    bags.forEach((b, j) => { nx[b] = cands[j] ?? nobody(next!, b); });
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

/**
 * Who is at the plate and on the mound before event i (D-200): the men of the next plate appearance, less any change
 * that hasn't been announced yet. A steal's log names the runner and a pitching change the new arm, not the batter.
 */
export function matchup(pbp: PbpEvent[], i: number): { batter?: string; pitcher?: string } {
  const now = pbp[i];
  let batter: string | undefined, pitcher: string | undefined;
  for (let j = i; now && j < pbp.length && !batter; j++) {
    const e = pbp[j]!;
    if (e.top !== now.top) continue;
    if (sameHalf(now, e)) pitcher ??= e.event === "SUB:P" ? e.for ?? e.pitcher : e.pitcher;
    if (e.event === "SUB:PH") batter = e.for ?? e.batter;
    else if (isPA(e)) batter = e.batter;
  }
  return { batter, pitcher };
}

const FIELD_POS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];

/**
 * The eight behind the pitcher as the game began: where the box score says they played (D-200), or, in a game from
 * before it did, by the club's depth chart and then by their own position.
 */
export function defense(club: Pick<ClubSave, "slots">, starters: { id: string; pos?: number }[], cardOf: (id: string) => Card | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const left: string[] = [];
  for (const b of starters) if (b.pos && b.pos >= 2 && b.pos <= 9) out[FIELD_POS[b.pos - 2]!] = b.id;
  if (Object.keys(out).length === 8) return out;
  for (const { id } of starters) {
    const cid = id.slice(0, id.indexOf("@") >= 0 ? id.indexOf("@") : undefined);
    const slot = Object.entries(club.slots).find(([k, v]) => v === cid && FIELD_POS.includes(k))?.[0];
    if (slot && !out[slot]) out[slot] = id; else left.push(id);
  }
  const rest: string[] = [];
  for (const id of left) {
    const p = cardOf(id)?.pos;
    if (p && FIELD_POS.includes(p) && !out[p]) out[p] = id; else rest.push(id);
  }
  for (const k of FIELD_POS) if (!out[k] && rest.length) out[k] = rest.shift()!;
  return out;
}

/** The fielders by position once the first `upto` events are played (D-200): whoever comes in takes the spot of the man he's in for. */
export function glovesAt(start: Record<string, string>, pbp: PbpEvent[], upto: number, side: "away" | "home"): Record<string, string> {
  const out = { ...start };
  for (const e of pbp.slice(0, upto)) {
    if (!e.for || !e.event.startsWith("SUB:") || e.event === "SUB:P") continue;
    // A new glove is logged while his club is in the field; a pinch hitter or runner while it bats.
    const home = (e.event === "SUB:DEF") === e.top;
    if (home !== (side === "home")) continue;
    const spot = Object.keys(out).find((k) => out[k] === e.for);
    if (spot) out[spot] = e.batter;
  }
  return out;
}

/** How every runner (and the batter) moves on event i. */
export function movesOn(pbp: PbpEvent[], bases: Bases[], i: number): Move[] {
  const e = pbp[i];
  if (!e) return [];
  const before = bases[i]!;
  const after = sameHalf(e, pbp[i + 1]) ? bases[i + 1]! : null;
  // Nobody runs on a substitution: the men on base stand there, a pinch runner in for his man.
  if (e.event.startsWith("SUB")) return (after ?? before).flatMap((id, b) => (id ? [{ id, from: b + 1, to: b + 1 }] : []));
  const scored = new Set(e.scored ?? []), was = kind(e);
  const where = (id: string) => (after ? after.indexOf(id) : -1);
  const moves: Move[] = [];
  before.forEach((id, b) => {
    if (!id) return;
    const w = where(id);
    if (was.startsWith("CS") && id === e.batter) moves.push({ id, from: b + 1, to: b + 1.8, out: true });
    else if (scored.has(id)) moves.push({ id, from: b + 1, to: 4 });
    else if (w >= 0) moves.push({ id, from: b + 1, to: w + 1 });
    else if (after) moves.push({ id, from: b + 1, to: b + 1.6, out: true });
    else moves.push({ id, from: b + 1, to: b + 1 }); // the inning ended: stranded
  });
  // A steal's "batter" is the runner, who has his move above.
  if (!isPA(e)) return moves;
  if (scored.has(e.batter)) moves.push({ id: e.batter, from: 0, to: 4, batter: true });
  else if (where(e.batter) >= 0) moves.push({ id: e.batter, from: 0, to: where(e.batter) + 1, batter: true });
  else if (["OUT:GB", "DP", "SH"].includes(was) || (REACH.has(was) && !after)) moves.push({ id: e.batter, from: 0, to: REACH.has(was) ? 1 : 0.85, out: !REACH.has(was), batter: true });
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
