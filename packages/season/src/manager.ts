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
  assignPositions, battingOrder, defRuns, eligible, fieldPositions, isHitter, isPitcher, isStarter, winsAt,
  type Card, type OrderStyle, type Pos,
} from "@prime/draft";
import type { BenchEntry, BullpenEntry, BullpenRole, Hand, LineupSlot, ManagerSettings, PlayerCard, SubOrders } from "@prime/engine";
import { outsBudget, paBudget, PA_PER_GAME, type UsageRules } from "@prime/draft";

export const POS_CODE: Record<string, number> = { P: 1, C: 2, "1B": 3, "2B": 4, "3B": 5, SS: 6, LF: 7, CF: 8, RF: 9, DH: 10 };
/** Fielding runs per 150 games at a position a player never plays (the engine's table, by name). */
const OUT_OF_POSITION: Partial<Record<Pos, number>> = { C: -15, "1B": -4, "2B": -10, "3B": -10, SS: -12, LF: -6, CF: -12, RF: -6 };

export interface DepthChart {
  lineup: { id: string; pos: Pos }[];
  bench: string[];
  rotation: string[];
  bullpen: { id: string; role: BullpenRole }[];
}

/**
 * The manager's plan (D-105): everything a person can set by hand, each part
 * optional. Anything left out is the CPU manager's call ("auto"), so a plan
 * can be as light as one platoon or as full as every order and rest day.
 */
export interface ManagerPlan {
  /** Platoons: at a position, who starts against right-handed starters and who against lefties. */
  platoons?: { pos: Pos; vsR: string; vsL: string }[];
  /** Batting orders set by hand (card ids, leadoff first), against right- and left-handed starters. */
  orderR?: string[];
  orderL?: string[];
  /** Who fills in when a starter rests, by position, first choice first. */
  backups?: Partial<Record<Pos, string[]>>;
  /**
   * Rest. A player rests after this many starts in a row (0 = never rests).
   * Unset: the manager's rule, six for a catcher and eighteen for everyone
   * else. A player past his limit plays worn down (see WEAR).
   */
  restAfter?: Record<string, number>;
  /** Pinch hitters, pinch runners and defensive replacements, first choice first. */
  subs?: SubOrders;
  /** Days of rest a starter needs for a full start (default 4; 3 is a short-rest rotation). */
  starterRest?: number;
  /** After an off day, the ace starts instead of the fifth starter when he is rested. */
  skipFifth?: boolean;
  /** Most days in a row a reliever may pitch (default 2). */
  relieverDays?: number;
}

export interface ClubSpec {
  id: string;
  name: string;
  roster: Card[];
  /** A person's depth chart; missing parts are filled by the CPU's choice. */
  depth?: Partial<DepthChart>;
  orderStyle?: OrderStyle;
  manager?: Partial<ManagerSettings>;
  plan?: ManagerPlan;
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
  /** Playoff games (D-200): the best rested starter pitches, and no regular is given a day off. */
  playoffs?: boolean;
}

/**
 * Overuse: a player past his playing-time budget plays tired, about 10% worse
 * (fewer walks, hits and homers, more strikeouts; mirrored for a pitcher). The
 * cap is soft in this way only when a club has no one else for the job.
 */
const TIRED = [1.1, 0.9, 1, 0.93, 0.9, 0.9, 0.88];
/** How tired a starter is for each day he comes back early in the playoffs, where no innings budget pays for it (D-200). */
const SHORT_REST = 0.5;
/** `k` = how tired, 1 = the full 10% (a player past his budget). */
function tire(rates: number[], hitter: boolean, k = 1): number[] {
  const r = rates.map((x, i) => (i < 7 ? x * Math.pow(hitter ? TIRED[i]! : 1 / TIRED[i]!, k) : x));
  r[7] = Math.max(0, 1 - r.slice(0, 7).reduce((a, b) => a + b, 0));
  return r;
}

/**
 * Wear (D-105): an everyday player who never rests wears down. Past his rest
 * point (six starts in a row for a catcher, eighteen for anyone else) each
 * further start in a row costs a catcher 15% and anyone else 6% of the
 * "tired" penalty, up to the whole of it. The manager's rest rule avoids it;
 * a person who rests nobody pays it in August.
 */
export const WEAR = { C: 6, other: 18, perGameC: 0.15, perGame: 0.06 };
export function wear(streak: number, pos: Pos): number {
  const over = streak - (pos === "C" ? WEAR.C : WEAR.other);
  return over <= 0 ? 0 : Math.min(1, over * (pos === "C" ? WEAR.perGameC : WEAR.perGame));
}

export const toPlayer = (c: Card, startOuts?: number, tired: boolean | number = false): PlayerCard => {
  const k = typeof tired === "number" ? tired : tired ? 1 : 0;
  return {
    id: c.id, name: c.dyn ? c.name : `${c.name} ${c.year}`, bats: c.bats, throws: c.throws,
    bat: c.bat ? { rates: k > 0 ? tire(c.bat.rates, true, k) : c.bat.rates, base: c.bat.base, speed: c.bat.speed, sbAtt: c.bat.sbAtt, sbSucc: c.bat.sbSucc, gidp: null } : null,
    pit: c.pit ? { rates: k > 0 ? tire(c.pit.rates, false, k) : c.pit.rates, base: c.pit.base, startOuts: startOuts ?? c.pit.startOuts ?? null, reliefOuts: c.pit.reliefOuts ?? null, bfPerOut: c.pit.bfPerOut } : null,
  };
};

/** A bench player as the engine sees him: where he can field and how well (D-105). */
export function benchEntry(c: Card, tired: boolean | number = false): BenchEntry {
  const positions: number[] = [];
  const def: Partial<Record<number, number>> = {};
  for (const p of fieldPositions(c)) {
    const code = POS_CODE[p]!;
    positions.push(code);
    def[code] = defRuns(c, p) ?? 0;
  }
  return { player: toPlayer(c, undefined, tired), positions, def };
}

const batValue = (c: Card) => c.batWar ?? c.war;
const pitValue = (c: Card) => c.pitWar ?? c.war;
/** The same, in the job he'd be given (a starter's two jobs are priced apart, D-197). */
const startValue = (c: Card) => c.startWar ?? pitValue(c), reliefValue = (c: Card) => c.reliefWar ?? pitValue(c);

/** Wins a hitter is worth at a position, his glove included (out of position costs 3). */
function valueAt(c: Card, pos: Pos): number {
  const w = winsAt(c, { id: pos, pos, group: "lineup", label: pos, importance: 1 });
  return w ? w.wins + (defRuns(c, pos) ?? 0) / 10 : batValue(c) - 3;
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
    .sort((a, b) => (isStarter(b) ? 1 : 0) - (isStarter(a) ? 1 : 0) || startValue(b) - startValue(a))
    .slice(0, size).map((c) => c.id);
  const inRot = new Set(rotation);
  let bullpen = given.bullpen;
  if (!bullpen) {
    const rest = pitchers.filter((c) => !inRot.has(c.id)).sort((a, b) => reliefValue(b) - reliefValue(a));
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
  /** Hitters available off the bench today (D-105). */
  bench: BenchEntry[];
  /** Plain-English notes for the manager's log ("Smith rests", "Jones spot start"). */
  notes: string[];
}

/**
 * Who starts today: the next man in the rotation who is healthy, rested and
 * has innings left; then one on short rest, a long man out of the bullpen, or
 * the most rested arm there is. Its own function since D-199, so a preview
 * names the pitcher the games will use. `use` is only read.
 *
 * In the playoffs nobody waits his turn (D-200): the first man on the list who
 * is rested starts, so a club's best pitch as often as they can. A manager who
 * starts men on three days' rest gets shorter, less sharp starts for it.
 * (In a league without fatigue everyone is always rested, so turns are kept.)
 */
export function pickStarter(args: {
  depth: DepthChart; cards: Map<string, Card>; use: Record<string, PlayerUse>; rotIdx: number;
  day: number; rules: DayRules; plan?: ManagerPlan; out?: Set<string>;
}): { id: string; /** Outs he's good for, when it isn't his usual start. */ outs?: number; /** How tired he starts, 0 to 1. */ tired?: number; rotIdx: number; notes: string[] } {
  const { depth, day, rules } = args, rotIdx = rules.playoffs && rules.fatigue ? 0 : args.rotIdx;
  const rot = depth.rotation, plan = args.plan ?? {};
  const fresh = newUse();
  const u = (id: string) => args.use[id] ?? fresh;
  const card = (id: string) => args.cards.get(id)!;
  const hurt = (id: string) => !!args.out?.has(id);
  const outsLeft = (id: string) => outsBudget(card(id), rules) - u(id).outs;
  const rested = (id: string, days: number) => !hurt(id) && (!rules.fatigue || day - u(id).lastGs >= days + 1);
  const full = Math.min(6, Math.max(3, plan.starterRest ?? 4));
  // Skip the fifth starter: after an off day the ace goes on his normal rest instead.
  const ace = rot[0]!;
  if (plan.skipFifth && rot.length >= 5 && rotIdx === rot.length - 1 && rested(ace, full) && outsLeft(ace) >= 9 && u(ace).lastGs > -99) {
    return { id: ace, rotIdx: 1, notes: [`${card(ace).name} starts in the fifth starter's turn (skip-the-fifth)`] };
  }
  const turn = (days: number) => {
    for (let k = 0; k < rot.length; k++) {
      const id = rot[(rotIdx + k) % rot.length]!;
      if (rested(id, days) && outsLeft(id) >= 9) return { id, rotIdx: (rotIdx + k + 1) % rot.length };
    }
    return null;
  };
  const early = (id: string, days: number) => ({
    outs: (card(id).pit?.startOuts ?? 15) * 0.85, tired: rules.playoffs ? Math.max(0, 4 - days) * SHORT_REST : undefined, notes: [`${card(id).name} starts on ${days} days' rest`],
  });
  const normal = turn(full);
  if (normal && rules.playoffs && !rested(normal.id, 4)) return { ...normal, ...early(normal.id, full) };
  if (normal) return { ...normal, notes: [] };
  const short = rules.fatigue ? turn(full - 1) : null;
  if (short) return { ...short, ...early(short.id, full - 1) };
  const spot = depth.bullpen.map((b) => b.id).filter((id) => !hurt(id) && !u(id).recent.some(([d]) => d === day - 1) && outsLeft(id) >= 6)
    .sort((a, b) => (card(b).pit?.reliefOuts ?? 0) - (card(a).pit?.reliefOuts ?? 0))[0];
  if (spot) return { id: spot, rotIdx, outs: Math.min(Math.max((card(spot).pit?.reliefOuts ?? 4) * 2, 9), 15), notes: [`${card(spot).name} makes a spot start`] };
  // Nobody is fresh or within budget: the most rested starter goes anyway.
  const healthy = rot.filter((id) => !hurt(id));
  const id = [...(healthy.length ? healthy : rot)].sort((a, b) => u(a).lastGs - u(b).lastGs)[0]!;
  return { id, rotIdx: (rot.indexOf(id) + 1) % rot.length, outs: (card(id).pit?.startOuts ?? 15) * 0.7, tired: rules.playoffs ? 1 : undefined, notes: [`${card(id).name} starts tired: no rested arm left`] };
}

/** The day's decisions for one club. `teamGames` = games the club has played so far. */
export function planDay(args: {
  depth: DepthChart; cards: Map<string, Card>; use: Record<string, PlayerUse>; rotIdx: number;
  day: number; teamGames: number; rules: DayRules; vsHand?: Hand; orderStyle?: OrderStyle; seed: string; plan?: ManagerPlan;
  /** Players who can't play today (injured, D-113). */
  out?: Set<string>;
}): ClubDay & { rotIdx: number } {
  const { depth, cards, use, day, rules } = args;
  const out = args.out ?? new Set<string>();
  const hurt = (id: string) => out.has(id);
  const plan = args.plan ?? {};
  const u = (id: string) => (use[id] ??= newUse());
  const card = (id: string) => cards.get(id)!;
  const notes: string[] = [];

  // --- Starting pitcher -----------------------------------------------------
  const outsLeft = (id: string) => outsBudget(card(id), rules) - u(id).outs;
  const { id: sp, outs: spOuts, tired: spTired, rotIdx, notes: why } = pickStarter(args);
  notes.push(...why);

  // --- Bullpen ----------------------------------------------------------------
  const tired = (id: string) => {
    if (!rules.fatigue) return false;
    const r = u(id).recent;
    const y = r.filter(([d]) => d === day - 1).reduce((s, [, p]) => s + p, 0);
    const most = Math.min(4, Math.max(1, plan.relieverDays ?? 2));
    let two = true;
    for (let k = 1; k <= most; k++) if (!r.some(([d]) => d === day - k)) { two = false; break; }
    const three = r.filter(([d]) => d >= day - 3).reduce((s, [, p]) => s + p, 0);
    return y >= 30 || two || three >= 60;
  };
  const lastSeen = (id: string) => u(id).recent.at(-1)?.[0] ?? -99;
  let pen = depth.bullpen.filter((b) => b.id !== sp && !hurt(b.id) && !tired(b.id) && outsLeft(b.id) > 0);
  if (pen.length < 3) {
    // Short of fresh arms within budget: first rested arms past their budget, then the
    // least recently used of the tired ones, so no one pitches every day.
    const rest = depth.bullpen.filter((b) => b.id !== sp && !hurt(b.id) && !pen.includes(b))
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
  const restAt = (id: string, pos: Pos) => plan.restAfter?.[id] ?? (pos === "C" ? WEAR.C : WEAR.other);
  const restDue = (id: string, pos: Pos) => { const n = restAt(id, pos); return rules.fatigue && !rules.playoffs && n > 0 && u(id).streak >= n; };
  const withinBudget = (id: string) => {
    const s = share(id);
    if (!Number.isFinite(s)) return true;
    if (u(id).pa + PA_PER_GAME > paBudget(card(id), rules)) return false;
    return s >= 1 || u(id).starts < s * (args.teamGames + 1) + 0.5;
  };
  const ok = (id: string, pos: Pos) => !hurt(id) && !restDue(id, pos) && withinBudget(id) && id !== sp;
  const score = (id: string, pos: Pos) => valueAt(card(id), pos) + (rules.platoon ? platoonTilt(card(id), args.vsHand) : 0);

  const used = new Set<string>();
  const chosen: { id: string; pos: Pos }[] = [];
  // Who a fill-in replaced, so he bats in that spot of a hand-set order.
  const standsFor = new Map<string, string>();
  const vsL = args.vsHand === "L";
  for (const slot of depth.lineup) {
    const order = plan.backups?.[slot.pos];
    const rank = (id: string) => { const i = order?.indexOf(id) ?? -1; return i < 0 ? 99 : i; };
    const benchFor = (strict: boolean) => depth.bench
      .filter((id) => !used.has(id) && !depth.lineup.some((l) => l.id === id) && ok(id, slot.pos) && (!strict || slot.pos === "DH" || eligible(card(id), slot.pos)))
      .sort((a, b) => rank(a) - rank(b) || score(b, slot.pos) - score(a, slot.pos));
    let pick: string | null = null;
    // A platoon set by hand: this hand's man starts if he can.
    const pair = plan.platoons?.find((p) => p.pos === slot.pos && (p.vsR === slot.id || p.vsL === slot.id));
    const platoonPick = pair && args.vsHand && args.vsHand !== "?" ? (vsL ? pair.vsL : pair.vsR) : null;
    if (platoonPick && cards.has(platoonPick) && !used.has(platoonPick) && ok(platoonPick, slot.pos)) {
      pick = platoonPick;
      if (pick !== slot.id) standsFor.set(pick, slot.id);
    } else if (ok(slot.id, slot.pos)) {
      pick = slot.id;
      const alt = pair ? undefined : benchFor(true)[0];
      if (alt && rules.platoon && args.vsHand && score(alt, slot.pos) > score(slot.id, slot.pos) + 1.0) { pick = alt; standsFor.set(alt, slot.id); }
    } else {
      pick = benchFor(true)[0] ?? benchFor(false)[0] ?? null;
      // Injured and nobody rested to spare: any healthy hitter left on the bench, past his budget if need be.
      if (!pick && hurt(slot.id)) pick = depth.bench.find((id) => !used.has(id) && !hurt(id) && id !== sp && !depth.lineup.some((l) => l.id === id) && isHitter(card(id))) ?? null;
      if (pick) standsFor.set(pick, slot.id);
      if (pick) notes.push(hurt(slot.id) ? `${card(slot.id).name} is injured; ${card(pick).name} plays ${slot.pos}` : restDue(slot.id, slot.pos) ? `${card(slot.id).name} rests; ${card(pick).name} plays ${slot.pos}` : `${card(pick).name} plays ${slot.pos} (${card(slot.id).name}'s playing time is rationed)`);
      else {
        pick = slot.id;
        if (hurt(slot.id)) notes.push(`${card(slot.id).name} plays hurt: no one else can play ${slot.pos}`);
        else if (!withinBudget(slot.id)) notes.push(`${card(slot.id).name} plays past his playing-time cap: no one else can play ${slot.pos}`);
      }
    }
    used.add(pick);
    chosen.push({ id: pick, pos: slot.pos });
  }
  let order = battingOrder({ hitters: chosen.map((c) => card(c.id)), style: args.orderStyle ?? "modern", vsHand: rules.platoon ? args.vsHand : undefined, wildness: 0, seed: args.seed }).map((o) => o.card);
  const manual = vsL ? plan.orderL ?? plan.orderR : plan.orderR ?? plan.orderL;
  if (manual?.length) {
    // A hand-set order: each starter in his spot; a fill-in bats where the man he replaced would.
    const at = (id: string) => { let i = manual.indexOf(id); if (i < 0 && standsFor.has(id)) i = manual.indexOf(standsFor.get(id)!); return i < 0 ? 50 + order.findIndex((c) => c.id === id) : i; };
    order = [...order].sort((a, b) => at(a.id) - at(b.id));
  }
  const posOf = new Map(chosen.map((c) => [c.id, c.pos]));
  const lineup: LineupSlot[] = order.map((c) => {
    const pos = posOf.get(c.id)!;
    const over = u(c.id).pa + PA_PER_GAME > paBudget(c, rules);
    // Starting again today extends his run of starts by one.
    const worn = rules.fatigue ? wear(u(c.id).streak + 1, pos) : 0;
    if (worn >= 0.5) notes.push(`${c.name} is worn down (${u(c.id).streak + 1} starts in a row)`);
    return { player: toPlayer(c, undefined, over ? 1 : worn), pos: POS_CODE[pos]!, def: pos === "DH" ? 0 : defRuns(c, pos) ?? OUT_OF_POSITION[pos] ?? -10 };
  });
  const starter = toPlayer(card(sp), spOuts, outsLeft(sp) < 9 ? 1 : spTired);
  if (!rules.dh) lineup.push({ player: starter, pos: 1 });
  // Today's bench: every hitter on the depth chart not starting (resting regulars can pinch-hit).
  const inLineup = new Set(chosen.map((c) => c.id));
  const benchIds = [...depth.bench, ...depth.lineup.map((l) => l.id)].filter((id, i, a) => a.indexOf(id) === i && !inLineup.has(id) && id !== sp && !hurt(id) && cards.has(id) && isHitter(card(id)));
  const bench = benchIds.map((id) => benchEntry(card(id), u(id).pa + PA_PER_GAME > paBudget(card(id), rules)));
  return { lineup, startingPitcher: starter, bullpen, bench, notes, rotIdx };
}
