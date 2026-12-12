/**
 * The manager: who starts today, who pitches, who rests (D-094).
 *
 * A depth chart is set once (the person's, or the CPU's best: nine hitters
 * placed by an exact position search, the rotation by pitching value, relief
 * roles by value and length). Each day the manager fills it from who is
 * available:
 *
 *   rest      with fatigue on, catchers sit after six straight starts and
 *             everyday players after eighteen; an off day counts as rest.
 *   budget    with a playing-time cap, a part-timer starts in proportion to
 *             his budget, spread over the season, and never past it while
 *             anyone else can play the spot.
 *   platoon   a bench bat replaces the starter against a pitcher's hand only
 *             when he is clearly better that day (one win per 162 games).
 *   starters  a full start needs four days of rest; on three a starter can go
 *             at 85% of his usual length if no one else is rested; otherwise
 *             the longest rested reliever makes a spot start.
 *   bullpen   a reliever is unavailable after 30+ pitches yesterday, after
 *             pitching on each of the last two days, or after 60+ pitches in
 *             three days. The engine picks among the rest by role, less often
 *             for a reliever ahead of his budget's pace. Short of fresh arms,
 *             rested arms past their budget come first, then the least
 *             recently used: no one pitches every day.
 *
 * With fatigue off, nobody needs rest (a pure ratings game). With the cap at
 * 0, nobody runs out of playing time.
 */
import {
  assignPositions, battingOrder, eligible, isHitter, isPitcher, isStarter, winsAt,
  type Card, type OrderStyle, type Pos,
} from "@prime/draft";
import type { BullpenEntry, BullpenRole, Hand, LineupSlot, ManagerSettings, PlayerCard } from "@prime/engine";
import { outsBudget, paBudget, PA_PER_GAME, type UsageRules } from "@prime/draft";

export const POS_CODE: Record<string, number> = { P: 1, C: 2, "1B": 3, "2B": 4, "3B": 5, SS: 6, LF: 7, CF: 8, RF: 9, DH: 10 };

export interface DepthChart {
  lineup: { id: string; pos: Pos }[];
  bench: string[];
  rotation: string[];
  bullpen: { id: string; role: BullpenRole }[];
}

export interface ClubSpec {
  id: string;
  name: string;
  roster: Card[];
  /** A person's depth chart; missing parts are filled by the CPU's choice. */
  depth?: Partial<DepthChart>;
  orderStyle?: OrderStyle;
  manager?: Partial<ManagerSettings>;
}

/** Between-game state of one player. Plain data, so a season can be stored as JSON. */
export interface PlayerUse {
  pa: number;
  outs: number;
  starts: number;
  gs: number;
  /** Day of the last start in the field (-99 = none). */
  lastStart: number;
  /** Consecutive starts in the field. */
  streak: number;
  /** Day of the last start on the mound. */
  lastGs: number;
  /** Recent mound appearances as [day, pitches], newest last (at most 4). */
  recent: [number, number][];
}

export const newUse = (): PlayerUse => ({ pa: 0, outs: 0, starts: 0, gs: 0, lastStart: -99, streak: 0, lastGs: -99, recent: [] });

export interface DayRules extends UsageRules {
  dh: boolean;
  fatigue: boolean;
  platoon: boolean;
}

/**
 * Overuse: a player past his playing-time budget plays tired, about 10% worse
 * (fewer walks, hits and homers, more strikeouts; mirrored for a pitcher). The
 * cap is soft in this way only when a club has no one else for the job.
 */
const TIRED = [1.1, 0.9, 1, 0.93, 0.9, 0.9, 0.88];
function tire(rates: number[], hitter: boolean): number[] {
  const r = rates.map((x, i) => (i < 7 ? x * (hitter ? TIRED[i]! : 1 / TIRED[i]!) : x));
  r[7] = Math.max(0, 1 - r.slice(0, 7).reduce((a, b) => a + b, 0));
  return r;
}

export const toPlayer = (c: Card, startOuts?: number, tired = false): PlayerCard => ({
  id: c.id, name: `${c.name} ${c.year}`, bats: c.bats, throws: c.throws,
  bat: c.bat ? { rates: tired ? tire(c.bat.rates, true) : c.bat.rates, base: c.bat.base, speed: c.bat.speed, sbAtt: c.bat.sbAtt, sbSucc: c.bat.sbSucc, gidp: null } : null,
  pit: c.pit ? { rates: tired ? tire(c.pit.rates, false) : c.pit.rates, base: c.pit.base, startOuts: startOuts ?? c.pit.startOuts ?? null, reliefOuts: c.pit.reliefOuts ?? null, bfPerOut: c.pit.bfPerOut } : null,
});

const batValue = (c: Card) => c.batWar ?? c.war;
const pitValue = (c: Card) => c.pitWar ?? c.war;

/** Wins a hitter is worth at a position (out of position costs 3). */
function valueAt(c: Card, pos: Pos): number {
  const w = winsAt(c, { id: pos, pos, group: "lineup", label: pos, importance: 1 });
  return w ? w.wins : batValue(c) - 3;
}

/** Platoon tilt in wins per 162 games against a starter's hand. */
function platoonTilt(c: Card, vs: Hand | undefined): number {
  if (!vs || vs === "?" || vs === "B" || c.bats === "?") return 0;
  if (c.bats === "B") return 0.2;
  return c.bats !== vs ? 0.5 : -0.5;
}

function combinations<T>(xs: T[], k: number): T[][] {
  const out: T[][] = [];
  const go = (start: number, acc: T[]) => {
    if (acc.length === k) { out.push([...acc]); return; }
    for (let i = start; i <= xs.length - (k - acc.length); i++) { acc.push(xs[i]!); go(i + 1, acc); acc.pop(); }
  };
  go(0, []);
  return out;
}

/** The CPU's depth chart: best nine (or eight) by an exact position search over the top twelve bats. */
export function cpuDepth(roster: Card[], rules: Pick<DayRules, "dh" | "rotation">, given: Partial<DepthChart> = {}): DepthChart {
  const need = rules.dh ? 9 : 8;
  const hitters = roster.filter(isHitter).sort((a, b) => batValue(b) - batValue(a));
  let lineup = given.lineup;
  if (!lineup) {
    if (hitters.length < need) throw new Error(`a lineup needs ${need} hitters; the roster has ${hitters.length}`);
    let best: { total: number; placed: { id: string; pos: Pos }[] } | null = null;
    for (const group of combinations(hitters.slice(0, Math.min(12, hitters.length)), need)) {
      const placed = assignPositions(group, { dh: rules.dh });
      const total = placed.reduce((s, p) => s + p.wins, 0);
      if (!best || total > best.total) best = { total, placed: placed.map((p) => ({ id: p.card.id, pos: p.pos })) };
    }
    lineup = best!.placed;
  }
  const inLineup = new Set(lineup.map((l) => l.id));
  const pitchers = roster.filter(isPitcher).filter((c) => !inLineup.has(c.id) || c.twoWay);
  const size = rules.rotation ?? 5;
  const rotation = given.rotation ?? [...pitchers]
    .sort((a, b) => (isStarter(b) ? 1 : 0) - (isStarter(a) ? 1 : 0) || pitValue(b) - pitValue(a))
    .slice(0, size).map((c) => c.id);
  const inRot = new Set(rotation);
  let bullpen = given.bullpen;
  if (!bullpen) {
    const rest = pitchers.filter((c) => !inRot.has(c.id)).sort((a, b) => pitValue(b) - pitValue(a));
    const roles = new Map<string, BullpenRole>();
    rest.forEach((c, i) => roles.set(c.id, i === 0 ? "CL" : i <= 2 ? "SU" : "MR"));
    // The two longest arms among the rest pitch long relief.
    [...rest.slice(3)].sort((a, b) => (b.pit?.reliefOuts ?? 0) - (a.pit?.reliefOuts ?? 0)).slice(0, 2).forEach((c) => roles.set(c.id, "LR"));
    bullpen = rest.map((c) => ({ id: c.id, role: roles.get(c.id)! }));
  }
  const bench = given.bench ?? hitters.filter((c) => !inLineup.has(c.id) && !inRot.has(c.id)).map((c) => c.id);
  return { lineup, bench, rotation, bullpen };
}

export interface ClubDay {
  lineup: LineupSlot[];
  startingPitcher: PlayerCard;
  bullpen: BullpenEntry[];
  /** Plain-English notes for the manager's log ("Smith rests", "Jones spot start"). */
  notes: string[];
}

/** The day's decisions for one club. `teamGames` = games the club has played so far. */
export function planDay(args: {
  depth: DepthChart; cards: Map<string, Card>; use: Record<string, PlayerUse>; rotIdx: number;
  day: number; teamGames: number; rules: DayRules; vsHand?: Hand; orderStyle?: OrderStyle; seed: string;
}): ClubDay & { rotIdx: number } {
  const { depth, cards, use, day, rules } = args;
  const u = (id: string) => (use[id] ??= newUse());
  const card = (id: string) => cards.get(id)!;
  const notes: string[] = [];

  // --- Starting pitcher -----------------------------------------------------
  const rot = depth.rotation;
  const outsLeft = (id: string) => outsBudget(card(id), rules) - u(id).outs;
  const rested = (id: string, days: number) => !rules.fatigue || day - u(id).lastGs >= days + 1;
  let sp: string | null = null, spOuts: number | undefined, rotIdx = args.rotIdx;
  for (let k = 0; k < rot.length && !sp; k++) {
    const id = rot[(args.rotIdx + k) % rot.length]!;
    if (rested(id, 4) && outsLeft(id) >= 9) { sp = id; rotIdx = (args.rotIdx + k + 1) % rot.length; }
  }
  if (!sp && rules.fatigue) {
    for (let k = 0; k < rot.length && !sp; k++) {
      const id = rot[(args.rotIdx + k) % rot.length]!;
      if (rested(id, 3) && outsLeft(id) >= 9) {
        sp = id; rotIdx = (args.rotIdx + k + 1) % rot.length;
        spOuts = (card(id).pit?.startOuts ?? 15) * 0.85;
        notes.push(`${card(id).name} starts on three days' rest`);
      }
    }
  }
  const pitchedRecently = (id: string) => u(id).recent.some(([d]) => d === day - 1);
  if (!sp) {
    const spot = depth.bullpen.map((b) => b.id).filter((id) => !pitchedRecently(id) && outsLeft(id) >= 6)
      .sort((a, b) => (card(b).pit?.reliefOuts ?? 0) - (card(a).pit?.reliefOuts ?? 0))[0];
    if (spot) {
      sp = spot;
      spOuts = Math.min(Math.max((card(spot).pit?.reliefOuts ?? 4) * 2, 9), 15);
      notes.push(`${card(spot).name} makes a spot start`);
    } else {
      // Nobody is fresh or within budget: the most rested starter goes anyway.
      sp = [...rot].sort((a, b) => u(a).lastGs - u(b).lastGs)[0]!;
      rotIdx = (rot.indexOf(sp) + 1) % rot.length;
      spOuts = (card(sp).pit?.startOuts ?? 15) * 0.7;
      notes.push(`${card(sp).name} starts tired: no rested arm left`);
    }
  }

  // --- Bullpen ----------------------------------------------------------------
  const tired = (id: string) => {
    if (!rules.fatigue) return false;
    const r = u(id).recent;
    const y = r.filter(([d]) => d === day - 1).reduce((s, [, p]) => s + p, 0);
    const two = r.some(([d]) => d === day - 1) && r.some(([d]) => d === day - 2);
    const three = r.filter(([d]) => d >= day - 3).reduce((s, [, p]) => s + p, 0);
    return y >= 30 || two || three >= 60;
  };
  const lastSeen = (id: string) => u(id).recent.at(-1)?.[0] ?? -99;
  let pen = depth.bullpen.filter((b) => b.id !== sp && !tired(b.id) && outsLeft(b.id) > 0);
  if (pen.length < 3) {
    // Short of fresh arms within budget: first rested arms past their budget, then the
    // least recently used of the tired ones, so no one pitches every day.
    const rest = depth.bullpen.filter((b) => b.id !== sp && !pen.includes(b))
      .sort((a, b) => Number(tired(a.id)) - Number(tired(b.id)) || lastSeen(a.id) - lastSeen(b.id));
    const add = rest.slice(0, 3 - pen.length);
    for (const b of add) if (outsLeft(b.id) <= 0) notes.push(`${card(b.id).name} pitches past his playing-time cap`);
    pen = [...pen, ...add];
  }
  // A reliever ahead of his budget's pace is used less within his role.
  const paceWeight = (id: string) => {
    const b = outsBudget(card(id), rules);
    if (!Number.isFinite(b) || b <= 0) return 1;
    const left = Math.max(0, b - u(id).outs) / b;
    const seasonLeft = Math.max(0.05, 1 - args.teamGames / rules.games);
    return Math.min(1.5, Math.max(0.15, left / seasonLeft));
  };
  const bullpen: BullpenEntry[] = pen.map((b) => ({ player: toPlayer(card(b.id), undefined, outsLeft(b.id) <= 0), role: b.role, weight: paceWeight(b.id) }));

  // --- Lineup -----------------------------------------------------------------
  const share = (id: string) => {
    const b = paBudget(card(id), rules);
    return Number.isFinite(b) ? b / (rules.games * PA_PER_GAME) : Infinity;
  };
  const restDue = (id: string, pos: Pos) => rules.fatigue && u(id).streak >= (pos === "C" ? 6 : 18);
  const withinBudget = (id: string) => {
    const s = share(id);
    if (!Number.isFinite(s)) return true;
    if (u(id).pa + PA_PER_GAME > paBudget(card(id), rules)) return false;
    return s >= 1 || u(id).starts < s * (args.teamGames + 1) + 0.5;
  };
  const ok = (id: string, pos: Pos) => !restDue(id, pos) && withinBudget(id) && id !== sp;
  const score = (id: string, pos: Pos) => valueAt(card(id), pos) + (rules.platoon ? platoonTilt(card(id), args.vsHand) : 0);

  const used = new Set<string>();
  const chosen: { id: string; pos: Pos }[] = [];
  for (const slot of depth.lineup) {
    const benchFor = (strict: boolean) => depth.bench
      .filter((id) => !used.has(id) && !depth.lineup.some((l) => l.id === id) && ok(id, slot.pos) && (!strict || slot.pos === "DH" || eligible(card(id), slot.pos)))
      .sort((a, b) => score(b, slot.pos) - score(a, slot.pos));
    let pick: string | null = null;
    if (ok(slot.id, slot.pos)) {
      pick = slot.id;
      const alt = benchFor(true)[0];
      if (alt && rules.platoon && args.vsHand && score(alt, slot.pos) > score(slot.id, slot.pos) + 1.0) pick = alt;
    } else {
      pick = benchFor(true)[0] ?? benchFor(false)[0] ?? null;
      if (pick) notes.push(restDue(slot.id, slot.pos) ? `${card(slot.id).name} rests; ${card(pick).name} plays ${slot.pos}` : `${card(pick).name} plays ${slot.pos} (${card(slot.id).name}'s playing time is rationed)`);
      else {
        pick = slot.id;
        if (!withinBudget(slot.id)) notes.push(`${card(slot.id).name} plays past his playing-time cap: no one else can play ${slot.pos}`);
      }
    }
    used.add(pick);
    chosen.push({ id: pick, pos: slot.pos });
  }
  const order = battingOrder({ hitters: chosen.map((c) => card(c.id)), style: args.orderStyle ?? "modern", vsHand: args.vsHand, wildness: 0, seed: args.seed });
  const posOf = new Map(chosen.map((c) => [c.id, c.pos]));
  const lineup: LineupSlot[] = order.map((o) => ({ player: toPlayer(o.card, undefined, u(o.card.id).pa + PA_PER_GAME > paBudget(o.card, rules)), pos: POS_CODE[posOf.get(o.card.id)!]! }));
  const starter = toPlayer(card(sp), spOuts, outsLeft(sp) < 9);
  if (!rules.dh) lineup.push({ player: starter, pos: 1 });
  return { lineup, startingPitcher: starter, bullpen, notes, rotIdx };
}
