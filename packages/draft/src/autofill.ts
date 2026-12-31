/**
 * Roster auto-fill. Fills whatever is open, from one slot to a whole club,
 * under the cap, in a chosen style, with a controllable dose of randomness.
 *
 * How money is spent: salary is convex in wins (stars cost a premium per
 * win), so the filler solves for the price of a win, lambda, at which the
 * open slots would spend exactly the budget left, then fills each slot with
 * the card that maximizes
 *
 *     importance x (wins at this slot + style lean) - lambda x salary + noise
 *
 * and re-solves after every pick. Locked slots, players already taken in the
 * league and the cap are hard constraints; the style only tilts the choice.
 * Noise is a Gumbel draw keyed by (seed, slot, card), so the same seed always
 * gives the same club and a reroll gives a different but still sensible one.
 */
import { cyrb128, Rng } from "@prime/engine";
import { eligible, fieldPositions, isDownhill, isHitter, isStarter, naturalPositions, type SlotPos } from "./positions.js";
import type { Filters, Pool } from "./pool.js";
import { styleById, type Style, type SlotGroup, type StyleEnv, type StyleParams } from "./styles.js";
import { teamKey, type TeamIndex } from "./teams.js";
import { clubSeasons, FIELD_POSITIONS, type Card, type Pos } from "./types.js";
import { hitterAvailability, paceOuts, pacePa, pitcherAvailability, type UsageRules } from "./usage.js";

export interface RosterRules {
  dh: boolean;
  /**
   * Under a soft cap (D-166, D-168): when the money left can't cover the
   * cheapest available player at every open spot, spend that much anyway, so
   * the roster is complete and the club owes the least tax it can.
   */
  fillOverCap?: boolean;
  /** Bench hitters. */
  bench: number;
  /**
   * Auto-fill puts a catcher on the first bench spot (default true). It is a
   * suggestion only (D-104): a person may carry any hitter there, and a club
   * with no backup catcher plays someone out of position when its catcher rests.
   */
  backupC?: boolean;
  rotation: number;
  /** Relievers, including the closer. */
  bullpen: number;
  /** Salary cap, $M. */
  cap: number;
  /** Cheapest possible card, $M (held back for every open slot). */
  minSalary: number;
  /** Salary curve $M = a + b W + c W^2 the pool was priced with (default the value model's v0). */
  salaryCurve?: [number, number, number];
  /**
   * The hitters' real plate appearances, at a 162-game pace (`pacePa`), must add
   * up to at least this (D-094). 0 or absent: no minimum.
   */
  minPa?: number;
  /** The pitchers' real outs, at a 162-game pace (`paceOuts`), must add up to at least this. */
  minOuts?: number;
  /**
   * The league's playing-time rules, when it caps them. A style's lean then
   * counts only for the share of the job a card can fill: a 30-PA slugger
   * brings his power to a week of games, not a season.
   */
  usage?: UsageRules;
}

export const DEFAULT_RULES: RosterRules = { dh: true, bench: 4, rotation: 5, bullpen: 8, cap: 200, minSalary: 0.5 };

export interface Slot {
  id: string;
  pos: SlotPos;
  group: SlotGroup;
  label: string;
  /** How much a win at this slot is worth to the team, before style. */
  importance: number;
}

/** Positional adjustment, runs per 162, as in the value metric. */
const POS_RUNS: Record<Pos, number> = { C: 12.5, SS: 7.5, "2B": 2.5, "3B": 2.5, CF: 2.5, LF: -7.5, RF: -7.5, "1B": -12.5, DH: -17.5, P: 0 };
const RUNS_PER_WIN = 10;
/** Fill order among equals: hardest positions first. */
const SCARCITY: SlotPos[] = ["C", "SS", "CF", "2B", "3B", "RF", "LF", "1B", "DH", "SP", "RP", "BN"];

export function rosterSlots(r: RosterRules = DEFAULT_RULES): Slot[] {
  const out: Slot[] = [];
  for (const p of FIELD_POSITIONS) out.push({ id: p, pos: p, group: "lineup", label: p, importance: 1 });
  if (r.dh) out.push({ id: "DH", pos: "DH", group: "lineup", label: "DH", importance: 1 });
  for (let i = 0; i < r.rotation; i++)
    out.push({ id: `SP${i + 1}`, pos: "SP", group: "rotation", label: `SP${i + 1}`, importance: i < 4 ? 1 : 0.85 });
  if (r.bullpen > 0) out.push({ id: "CL", pos: "RP", group: "closer", label: "CL", importance: 1.15 });
  for (let i = 1; i < r.bullpen; i++) out.push({ id: `RP${i}`, pos: "RP", group: "bullpen", label: `RP${i}`, importance: i <= 2 ? 0.8 : 0.6 });
  for (let i = 0; i < r.bench; i++)
    out.push(i === 0 && r.backupC !== false
      ? { id: "BN1", pos: "C", group: "bench", label: "Bench 1", importance: 0.2 }
      : { id: `BN${i + 1}`, pos: "BN", group: "bench", label: `Bench ${i + 1}`, importance: 0.25 });
  return out;
}

export interface StylePick {
  id: string;
  /** Share of the blend; weights are normalized. */
  weight?: number;
  /** Fix a theme instead of rolling it (e.g. { franch: "BOS" } for Hometown). */
  params?: StyleParams;
}

export interface AutoFillRequest {
  pool: Pool;
  teams?: TeamIndex;
  rules?: RosterRules;
  /** Cards already on the roster, by slot id. */
  locked?: Record<string, Card>;
  /** Fill only these slot ids (default: every open slot). Other open slots keep the minimum salary in reserve. */
  fill?: string[];
  /** People already on a roster in this league. */
  taken?: Set<string>;
  /** Up to two styles (default By the Book). */
  styles?: StylePick[];
  /** 0 = always the best value (no randomness); 1 = loose and surprising. Default 0.35. */
  wildness?: number;
  seed?: string | number;
  /** Restrict candidates (a team-season, an era, a league...). Slots the filter cannot fill go outside it, with a note. */
  filters?: Filters;
  /**
   * Cards from outside the filter are replacements: the cheapest available, and
   * never upgraded (a real club's spots its own players can't fill, D-161).
   */
  replacementOutside?: boolean;
  /**
   * Where a replacement comes from first (D-168): a real club's era, so the
   * 1944 Memphis Red Sox fill a spot with a 1940s Negro Leagues player, not a
   * 2019 one. Only if nobody there is left does a replacement come from anywhere.
   */
  replacementFilters?: Filters;
}

export interface Pick {
  slot: Slot;
  card: Card;
  locked: boolean;
  /** Wins credited at this slot (position moves included). */
  wins: number;
  why: string[];
  /** True when the filter had no one for this slot. */
  outsideFilter?: boolean;
}

export interface AutoFillResult {
  picks: Pick[];
  /** Slots still empty (not requested, or nobody affordable). */
  empty: Slot[];
  payroll: number;
  left: number;
  notes: string[];
  styles: { style: Style; weight: number; params: StyleParams }[];
  seed: string;
}

interface ActiveStyle { style: Style; weight: number; env: StyleEnv }

/** Wins a card is worth at a slot, and why that differs from its card value. */
export function winsAt(c: Card, slot: Slot): { wins: number; note?: string } | null {
  if (!eligible(c, slot.pos)) return null;
  const pw = c.pitWar ?? c.war, bw = c.batWar ?? c.war;
  // A reliever stretched into the rotation lasts a few innings a start (D-094).
  if (slot.group === "rotation") return isStarter(c) ? { wins: c.startWar ?? pw } : { wins: Math.min(0.5 * pw, pw), note: "reliever in the rotation" };
  if (slot.group === "closer" || slot.group === "bullpen") {
    if (!c.pit) return null;
    return isStarter(c) ? { wins: c.reliefWar ?? 0.45 * pw, note: "starter in relief" } : { wins: pw };
  }
  if (!isHitter(c)) return null;
  const home: Pos = c.pos === "P" || !(c.pos in POS_RUNS) ? "DH" : c.pos;
  let target: Pos;
  if (slot.pos === "BN") {
    // A bench bat is worth more if he can cover several spots.
    const flex = Math.min(fieldPositions(c).length - 1, 3);
    return { wins: bw + 0.15 * Math.max(flex, 0), note: flex >= 2 ? `covers ${fieldPositions(c).join("/")}` : undefined };
  } else target = slot.pos as Pos;
  if (target === home) return { wins: bw };
  const shift = (POS_RUNS[home] - POS_RUNS[target]) / RUNS_PER_WIN;
  const downhill = target !== "DH" && isDownhill(c, target);
  const wins = bw - Math.max(shift, 0) - (downhill ? 0.3 : 0);
  const note = target === "DH" ? `DH (normally ${home})` : downhill ? `moves over from ${naturalPositions(c)[0]}` : `plays ${target} (primary ${home})`;
  return { wins, note };
}

// --- candidate lists -------------------------------------------------------

type CandList = { cards: Card[]; wins: Float64Array; work: Float64Array; idx: Int32Array };
const EMPTY_LIST: CandList = { cards: [], wins: new Float64Array(0), work: new Float64Array(0), idx: new Int32Array(0) };
const LIST_CACHE = new WeakMap<Card[], Map<string, CandList>>();

/** Cards that can fill a slot, cheapest first (ties in pool order), with their wins there. */
function eligibleList(pool: Card[], s: Slot): CandList {
  let byKey = LIST_CACHE.get(pool);
  if (!byKey) { byKey = new Map(); LIST_CACHE.set(pool, byKey); }
  const key = `${s.pos}|${s.group}`;
  let hit = byKey.get(key);
  if (!hit) {
    const rows: { c: Card; w: number; i: number }[] = [];
    pool.forEach((c, i) => { const w = winsAt(c, s); if (w) rows.push({ c, w: w.wins, i }); });
    rows.sort((a, b) => a.c.salary - b.c.salary || a.i - b.i);
    const pitching = s.group === "rotation" || s.group === "closer" || s.group === "bullpen";
    hit = { cards: rows.map((r) => r.c), wins: Float64Array.from(rows, (r) => r.w), work: Float64Array.from(rows, (r) => (pitching ? paceOuts(r.c) : pacePa(r.c))), idx: Int32Array.from(rows, (r) => r.i) };
    byKey.set(key, hit);
  }
  return hit;
}

/** Index of the first card costing more than `salary` (lists are sorted by salary). */
function firstAbove(cards: Card[], salary: number): number {
  let lo = 0, hi = cards.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cards[mid]!.salary <= salary) lo = mid + 1; else hi = mid; }
  return lo;
}

/** A filter's cards, cached per pool so repeated fills reuse their candidate lists. */
const FILTER_CACHE = new WeakMap<Pool, Map<string, Card[]>>();
function filteredCards(pool: Pool, key: string, f: Filters): Card[] {
  let m = FILTER_CACHE.get(pool);
  if (!m) { m = new Map(); FILTER_CACHE.set(pool, m); }
  let hit = m.get(key);
  if (!hit) {
    hit = pool.search({ ...f, excludePersons: undefined }, "war").cards;
    if (m.size >= 8) m.delete(m.keys().next().value!); // a few recent filters
    m.set(key, hit);
  }
  return hit;
}

/**
 * Playing-time shares by pool index, for one set of usage rules: the same for
 * every club in a league, so CPU fills share them. NaN = not computed yet.
 */
const SHARE_CACHE = new WeakMap<Card[], Map<string, Float64Array>>();
function shareCache(pool: Card[], u: UsageRules, g: SlotGroup): Float64Array {
  let m = SHARE_CACHE.get(pool);
  if (!m) { m = new Map(); SHARE_CACHE.set(pool, m); }
  const kind = g === "lineup" || g === "bench" ? "bat" : g === "rotation" ? "sp" : "rp";
  const key = `${kind}|${u.cap}|${u.games}|${u.rotation ?? ""}`;
  let a = m.get(key);
  if (!a) { a = new Float64Array(pool.length).fill(NaN); m.set(key, a); }
  return a;
}

// --- noise ---------------------------------------------------------------

const cardHash = new WeakMap<Card, number>();
function hashOf(c: Card): number {
  let h = cardHash.get(c);
  if (h === undefined) { h = cyrb128(c.id)[0]; cardHash.set(c, h); }
  return h;
}
/** Uniform (0,1) from two 32-bit keys (murmur3 finalizer). */
function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) + 0.5) / 4294967296;
}
const gumbel = (u: number) => -Math.log(-Math.log(u));
/** Cards per block in choose()'s skip test. */
const LEAN_BLOCK = 32;

// --- spending ------------------------------------------------------------

/** Salary curve of the value model (v0): $M = a + b W + c W^2. */
const SAL_V0: [number, number, number] = [0.5, 3, 0.3];
/** An upgrade must buy at least this many weighted wins per $1M. */
const MIN_UPGRADE = 0.06;
/** Price of a win at which these slots spend `budget` (bisection in log space). */
function solveLambda(slots: { m: number; ceil: number; min: number }[], budget: number, [a, b, c]: [number, number, number]): number {
  const salaryFor = (w: number, min: number) => Math.max(min, a + b * w + c * w * w);
  // Wins a slot buys at price lambda: where marginal salary b + 2cW equals m / lambda.
  const winsAt = (m: number, lam: number) => (c > 1e-9 ? (m / lam - b) / (2 * c) : m / lam > b ? Infinity : 0);
  const spend = (lam: number) =>
    slots.reduce((s, x) => s + salaryFor(Math.min(Math.max(winsAt(x.m, lam), 0), x.ceil), x.min), 0);
  let lo = Math.log(0.004), hi = Math.log(20);
  if (spend(Math.exp(lo)) <= budget) return Math.exp(lo);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (spend(Math.exp(mid)) > budget) lo = mid; else hi = mid;
  }
  return Math.exp(hi);
}

// --- main ----------------------------------------------------------------

export function autoFill(req: AutoFillRequest): AutoFillResult {
  const rules = req.rules ?? DEFAULT_RULES;
  const seed = String(req.seed ?? "prime");
  const wild = Math.min(Math.max(req.wildness ?? 0.35, 0), 1);
  const sigma = 1.25 * wild;
  const slots = rosterSlots(rules);
  const locked = req.locked ?? {};
  const notes: string[] = [];

  for (const id of Object.keys(locked)) if (!slots.some((s) => s.id === id)) throw new Error(`no roster slot "${id}"`);
  const usedPersons = new Set<string>(req.taken ?? []);
  for (const c of Object.values(locked)) usedPersons.add(c.person);

  // Styles, their rolled themes and environment.
  const picks = (req.styles?.length ? req.styles : [{ id: "balanced" }]).slice(0, 2);
  const totalW = picks.reduce((s, p) => s + (p.weight ?? 1), 0);
  const active: ActiveStyle[] = picks.map((p) => {
    const style = styleById(p.id);
    let params: StyleParams = { ...(p.params ?? {}) };
    if (style.roll && !hasTheme(style, params)) {
      params = { ...style.roll(new Rng(`${seed}|roll|${style.id}`), rollContext(req.pool, req.teams)), ...params };
    }
    if (style.id === "hometown" && params.franch && !params.franchName && req.teams) {
      params.franchName = req.teams.teams.find((t) => t.franch === params.franch)?.franchName ?? params.franch;
    }
    const env: StyleEnv = { params };
    if (style.id === "hometown" && params.franch) env.hometown = hometownCards(req.pool, req.teams, params.franch);
    const note = style.themeNote?.(params);
    if (note) notes.push(note);
    return { style, weight: (p.weight ?? 1) / totalW, env };
  });

  // Importance by slot, after style budgets, flattening and star slots.
  const imp = new Map<string, number>();
  for (const s of slots) {
    let m = s.importance;
    for (const a of active) m *= 1 + ((a.style.budget?.[s.group] ?? 1) - 1) * a.weight;
    imp.set(s.id, m);
  }
  const flatten = active.reduce((f, a) => f + (a.style.flatten ?? 0) * a.weight, 0);
  if (flatten > 0) {
    const mean = [...imp.values()].reduce((a, b) => a + b, 0) / imp.size;
    for (const [k, m] of imp) imp.set(k, m + (mean - m) * flatten);
  }
  const starCount = Math.round(active.reduce((n, a) => n + (a.style.stars ?? 0) * a.weight, 0));
  if (starCount > 0) {
    const rng = new Rng(`${seed}|stars`);
    const open = slots.filter((s) => !locked[s.id] && (s.group === "lineup" || s.id === "SP1" || s.id === "SP2"));
    const chosen: Slot[] = [];
    while (chosen.length < starCount && open.length) chosen.push(open.splice(Math.floor(rng.next() * open.length), 1)[0]!);
    for (const s of slots) {
      if (s.group === "lineup" || s.group === "rotation") imp.set(s.id, imp.get(s.id)! * (chosen.includes(s) ? 2.6 : 0.75));
    }
    if (chosen.length) notes.push(`Star slots: ${chosen.map((s) => s.label).join(", ")}.`);
  }

  // Candidates: the filtered pool first, the whole pool as a fallback.
  // An empty filter is no filter (it would copy the pool and rebuild every list).
  const fkey = req.filters ? JSON.stringify({ ...req.filters, excludePersons: undefined }) : "{}";
  if (fkey === "{}") req = { ...req, filters: undefined };
  const filtered = req.filters ? filteredCards(req.pool, fkey, req.filters) : null;
  if (req.filters && filtered && !filtered.length) notes.push("The filter matched no one; filled from the whole pool.");
  const primary = filtered?.length ? filtered : req.pool.cards;
  const filterEmpty = !!req.filters && !filtered?.length;
  const near = req.replacementOutside && req.replacementFilters ? filteredCards(req.pool, JSON.stringify(req.replacementFilters), req.replacementFilters) : null;

  const usage = rules.usage && rules.usage.cap > 0 ? rules.usage : null;
  const share = (c: Card, g: SlotGroup) =>
    !usage ? 1
    : g === "lineup" || g === "bench" ? hitterAvailability(c, usage)
    : pitcherAvailability(c, usage, g === "rotation");
  const shareAt = (sh: Float64Array, from: Card[], i: number, g: SlotGroup) => {
    let v = sh[i]!;
    if (v !== v) { v = share(from[i]!, g); sh[i] = v; }
    return v;
  };
  const NO_LEAN = { wins: 0, why: [] as string[] };
  const anyLean = active.some((a) => a.style.lean);
  const leanMemo = new Map<SlotGroup, Map<Card, { wins: number; why: string[] }>>();
  const lean = (c: Card, g: SlotGroup): { wins: number; why: string[] } => {
    if (!anyLean) return NO_LEAN;
    let m = leanMemo.get(g);
    if (!m) { m = new Map(); leanMemo.set(g, m); }
    let hit = m.get(c);
    if (!hit) { hit = leanOf(c, g); m.set(c, hit); }
    return hit;
  };
  const leanOf = (c: Card, g: SlotGroup, avail = anyLean ? share(c, g) : 1): { wins: number; why: string[] } => {
    let w = 0;
    const why: string[] = [];
    for (const a of active) {
      if (!a.style.lean) continue;
      const l = a.style.lean(c, g, a.env);
      const lw = l.wins * avail;
      w += lw * a.weight * (active.length > 1 ? 1.4 : 1); // a blend keeps most of each lean
      if (l.why && lw * a.weight > 0.3) why.push(l.why);
    }
    return { wins: w, why };
  };

  const seedKey = cyrb128(seed)[0];
  const slotKey = new Map(slots.map((s) => [s.id, mix(seedKey, cyrb128(s.id)[1]) * 4294967296 >>> 0]));
  const noise = (s: Slot, c: Card) => sigma * Math.max(imp.get(s.id)!, 0.4) * gumbel(mix(slotKey.get(s.id)!, hashOf(c)));

  // Candidate lists by slot position, cheapest first, with each card's wins
  // there (cached per pool: CPU clubs in one league share the work).
  const lists = new Map<string, { inFilter: Card[]; all: Card[]; winIn: Float64Array; winAll: Float64Array; workIn: Float64Array; workAll: Float64Array; idxIn: Int32Array; idxAll: Int32Array }>();
  const listFor = (s: Slot) => {
    const key = `${s.pos}|${s.group}`;
    let l = lists.get(key);
    if (!l) {
      const a = eligibleList(primary, s), b = primary === req.pool.cards ? EMPTY_LIST : eligibleList(req.pool.cards, s);
      l = { inFilter: a.cards, all: b.cards, winIn: a.wins, winAll: b.wins, workIn: a.work, workAll: b.work, idxIn: a.idx, idxAll: b.idx };
      lists.set(key, l);
    }
    return l;
  };
  const winsOf = (l: ReturnType<typeof listFor>, outside: boolean) => (outside ? l.winAll : l.winIn);

  // Leans by pool index, shared by every list of a group (nine lineup spots).
  const byPool = new Map<Card[], Map<SlotGroup, Float64Array>>();
  const poolLeans = (from: Card[], g: SlotGroup) => {
    let m = byPool.get(from);
    if (!m) { m = new Map(); byPool.set(from, m); }
    let a = m.get(g);
    if (!a) { a = new Float64Array(from.length).fill(NaN); m.set(g, a); }
    return a;
  };
  // Each list card's lean for this fill, and the best wins-plus-lean in each
  // block of LEAN_BLOCK cards, so choose() can skip blocks that can't make
  // its top K. Exact: a block is skipped only when no card in it could be kept.
  const leanCache = new Map<Card[], { lean: Float64Array; blockMax: Float64Array }>();
  const leansOf = (cards: Card[], wins: Float64Array, idx: Int32Array, from: Card[], g: SlotGroup) => {
    let hit = leanCache.get(cards);
    if (!hit) {
      const la = new Float64Array(cards.length);
      if (anyLean) {
        const pl = poolLeans(from, g), sh = usage ? shareCache(from, usage, g) : null;
        for (let k = 0; k < cards.length; k++) {
          const i = idx[k]!;
          let v = pl[i]!;
          if (v !== v) { v = leanOf(cards[k]!, g, sh ? shareAt(sh, from, i, g) : 1).wins; pl[i] = v; }
          la[k] = v;
        }
      }
      const bm = new Float64Array(Math.ceil(cards.length / LEAN_BLOCK)).fill(-Infinity);
      for (let k = 0; k < cards.length; k++) { const v = wins[k]! + la[k]!; const b = (k / LEAN_BLOCK) | 0; if (v > bm[b]!) bm[b] = v; }
      hit = { lean: la, blockMax: bm };
      leanCache.set(cards, hit);
    }
    return hit;
  };

  const leanList = (l: ReturnType<typeof listFor>, outside: boolean, g: SlotGroup) =>
    outside ? leansOf(l.all, l.winAll, l.idxAll, req.pool.cards, g).lean : leansOf(l.inFilter, l.winIn, l.idxIn, primary, g).lean;

  // What the cheapest available card for a slot costs (counting enough cheap
  // cards for every slot of the same kind, so none is stranded). In a Prime
  // pool almost nobody costs the league minimum: a Prime card is a best season.
  const floors = new Map<string, number>();
  const floorOf = (s: Slot) => {
    let f = floors.get(s.id);
    if (f === undefined) {
      const l = listFor(s);
      // Slots drawing on the same list (eight relievers) need that many cheap cards.
      const sharing = slots.filter((x) => !locked[x.id] && `${x.pos}|${x.group}` === `${s.pos}|${s.group}`).length;
      // Priced over the whole pool even under a filter: a club's Prime cards can
      // cost more than the cap allows, and then the filler goes outside the
      // filter for role players rather than leave the lineup thin.
      // The (sharing + 2)th cheapest unused card, or the dearest if there are
      // fewer: a merge walk of the two salary-sorted lists.
      const a = l.inFilter, b = l.all, want = sharing + 2;
      let i = 0, j = 0, seen = -1, last = NaN;
      while (seen < want && (i < a.length || j < b.length)) {
        const c = j >= b.length || (i < a.length && a[i]!.salary <= b[j]!.salary) ? a[i++]! : b[j++]!;
        if (usedPersons.has(c.person)) continue;
        seen++;
        last = c.salary;
      }
      f = Math.max(seen >= 0 ? last : rules.minSalary, rules.minSalary);
      floors.set(s.id, f);
    }
    return f;
  };

  const want = new Set(req.fill ?? slots.map((s) => s.id));
  const open = slots.filter((s) => !locked[s.id] && want.has(s.id));
  const unrequested = slots.filter((s) => !locked[s.id] && !want.has(s.id));
  const reserved = unrequested.reduce((t, s) => t + floorOf(s), 0);
  if (reserved > 0 && open.length) notes.push(`Kept $${reserved.toFixed(1)}M back so the ${unrequested.length} open slots you didn't ask to fill can still be filled.`);
  let budget = rules.cap - Object.values(locked).reduce((s, c) => s + c.salary, 0) - reserved;
  const floorSum = open.reduce((t, s) => t + floorOf(s), 0);
  if (rules.fillOverCap && budget < floorSum) budget = floorSum;
  if (budget < floorSum - 1e-9) notes.push("The money left can't cover the cheapest available player at every open slot; some slots may stay empty.");

  const ceilings = new Map<string, number>();
  for (const s of open) {
    const l = listFor(s);
    let best = 0;
    for (const w of l.inFilter.length ? l.winIn : l.winAll) if (w > best) best = w;
    ceilings.set(s.id, best);
  }

  const result: Pick[] = Object.entries(locked).map(([id, card]) => {
    const slot = slots.find((s) => s.id === id)!;
    const w = winsAt(card, slot);
    return { slot, card, locked: true, wins: w?.wins ?? card.war, why: w ? ["Locked"] : ["Locked (not eligible here)"] };
  });

  const order = [...open].sort((a, b) => imp.get(b.id)! - imp.get(a.id)! || SCARCITY.indexOf(a.pos) - SCARCITY.indexOf(b.pos));
  const empty: Slot[] = slots.filter((s) => !locked[s.id] && !want.has(s.id));
  let remaining = open.slice();

  // Randomness only among the K best values for the slot: a Gumbel draw over
  // thousands of minimum-salary cards would otherwise always find one lucky
  // enough to beat a real regular.
  const K = 3 + Math.round(15 * wild);
  const choose = (s: Slot, cands: Card[], wins: Float64Array, idx: Int32Array, from: Card[], lam: number, maxAfford: number) => {
    const m = imp.get(s.id)!;
    const top: { c: Card; u: number; w: number }[] = [];
    const { lean: la, blockMax } = leansOf(cands, wins, idx, from, s.group);
    const prune = m >= 0 && lam >= 0;
    for (let k = 0; k < cands.length; k++) {
      const c = cands[k]!;
      if (c.salary > maxAfford + 1e-9) break; // cheapest first
      // Every card from here on in this block costs at least c.salary.
      if (prune && top.length >= K && m * blockMax[(k / LEAN_BLOCK) | 0]! - lam * c.salary <= top[top.length - 1]!.u) {
        k = (((k / LEAN_BLOCK) | 0) + 1) * LEAN_BLOCK - 1;
        continue;
      }
      if (usedPersons.has(c.person)) continue;
      const w = wins[k]!;
      const u = m * (w + la[k]!) - lam * c.salary;
      if (top.length < K || u > top[top.length - 1]!.u) {
        let i = top.length;
        while (i > 0 && top[i - 1]!.u < u) i--;
        top.splice(i, 0, { c, u, w });
        if (top.length > K) top.pop();
      }
    }
    let best: (typeof top)[number] | null = null, bestU = -Infinity;
    for (const x of top) {
      const u = x.u + noise(s, x.c);
      if (u > bestU) { bestU = u; best = x; }
    }
    return best ? { card: best.c, wins: best.w } : null;
  };

  for (const s of order) {
    const lam = solveLambda(remaining.map((x) => ({ m: imp.get(x.id)!, ceil: ceilings.get(x.id)!, min: floorOf(x) })), budget, rules.salaryCurve ?? SAL_V0);
    const maxAfford = budget - remaining.reduce((t, x) => t + (x === s ? 0 : floorOf(x)), 0);
      const l = listFor(s);
    let got = choose(s, l.inFilter, l.winIn, l.idxIn, primary, lam, maxAfford);
    let outside = false;
    if (!got && l.all.length) {
      let afford = maxAfford;
      if (near?.length) {
        const ln = eligibleList(near, s), c = ln.cards.find((x) => !usedPersons.has(x.person));
        if (c) got = choose(s, ln.cards, ln.wins, ln.idx, near, lam, Math.min(maxAfford, c.salary));
      }
      if (!got && req.replacementOutside) { const c = l.all.find((x) => !usedPersons.has(x.person)); afford = Math.min(maxAfford, c ? c.salary : -1); }
      if (!got) got = choose(s, l.all, l.winAll, l.idxAll, req.pool.cards, lam, afford);
      outside = !!got;
    }
    // A backup catcher is a wish, not a rule (D-104): with no catcher to be had, any bench bat will do (D-166).
    let slot = s;
    if (!got && s.group === "bench" && s.pos === "C") {
      slot = { ...s, pos: "BN" };
      const lb = listFor(slot);
      got = choose(slot, lb.inFilter, lb.winIn, lb.idxIn, primary, lam, maxAfford);
    }
    remaining = remaining.filter((x) => x !== s);
    if (!got) { empty.push(s); notes.push(`No affordable, available player for ${s.label}.`); continue; }
    usedPersons.add(got.card.person);
    budget -= got.card.salary;
    result.push({ slot, card: got.card, locked: false, wins: got.wins, why: [], outsideFilter: outside || filterEmpty || undefined });
  }

  // Workload minimums (D-094): swap the cards that add the most real playing
  // time for the least value until the club is legal.
  const MIN_GROUPS: [string[], number, (c: Card) => number, string][] = [
    [["lineup", "bench"], rules.minPa ?? 0, pacePa, "plate appearances"],
    [["rotation", "closer", "bullpen"], rules.minOuts ?? 0, paceOuts, "outs"],
  ];
  for (const [groups, need, work, unit] of MIN_GROUPS) {
    if (need <= 0) continue;
    let have = result.reduce((t, p) => t + (groups.includes(p.slot.group) ? work(p.card) : 0), 0);
    for (let iter = 0; iter < 40 && have < need - 1e-9; iter++) {
      let best: { i: number; card: Card; wins: number; score: number; gain: number } | null = null;
      for (let i = 0; i < result.length; i++) {
        const p = result[i]!;
        if (p.locked || !groups.includes(p.slot.group) || (req.replacementOutside && p.outsideFilter)) continue;
        const m = imp.get(p.slot.id)!;
        const cur = m * (p.wins + lean(p.card, p.slot.group).wins);
        const was = work(p.card);
        const l = listFor(p.slot);
        const cs = p.outsideFilter ? l.all : l.inFilter, ws = winsOf(l, !!p.outsideFilter), wk = p.outsideFilter ? l.workAll : l.workIn;
        const la = leanList(l, !!p.outsideFilter, p.slot.group);
        const cap = p.card.salary + budget + 1e-9;
        for (let k = 0; k < cs.length; k++) {
          const c = cs[k]!;
          if (c.salary > cap) break;
          const now = wk[k]!;
          if (now <= was + 1 || usedPersons.has(c.person)) continue;
          const w = ws[k]!;
          const gain = Math.min(now - was, need - have);
          // Value given up per 100 units of workload gained (negative = a free upgrade).
          const score = (cur - m * (w + la[k]!)) / gain * 100;
          if (!best || score < best.score) best = { i, card: c, wins: w, score, gain: now - was };
        }
      }
      if (!best) break;
      const p = result[best.i]!;
      usedPersons.delete(p.card.person);
      usedPersons.add(best.card.person);
      budget -= best.card.salary - p.card.salary;
      result[best.i] = { ...p, card: best.card, wins: best.wins };
      have += best.gain;
    }
    if (have < need - 1e-9) notes.push(`Couldn't reach the league's minimum of ${Math.round(need).toLocaleString("en-US")} real ${unit} (${Math.round(have).toLocaleString("en-US")}) with the money and players left.`);
  }

  // An upgrade may not take a club below a workload minimum it meets.
  const workloads = () => MIN_GROUPS.map(([groups, , work]) => result.reduce((t, q) => t + (groups.includes(q.slot.group) ? work(q.card) : 0), 0));
  let haveNow = workloads();
  const keepsMinimum = (p: Pick, c: Card) => {
    for (let g = 0; g < MIN_GROUPS.length; g++) {
      const [groups, need, work] = MIN_GROUPS[g]!;
      if (need <= 0 || !groups.includes(p.slot.group)) continue;
      const have = haveNow[g]!;
      if (have - work(p.card) + work(c) < Math.min(need, have) - 1e-9) return false;
    }
    return true;
  };

  // Upgrade pass: spend what's left where it buys the most.
  for (let iter = 0; iter < 60 && budget > 0.25; iter++) {
    let best: { i: number; card: Card; wins: number; gain: number } | null = null;
    for (let i = 0; i < result.length; i++) {
      const p = result[i]!;
      if (p.locked || (req.replacementOutside && p.outsideFilter)) continue;
      const m = imp.get(p.slot.id)!;
      const cur = m * (p.wins + lean(p.card, p.slot.group).wins);
      const l = listFor(p.slot);
      const cs = p.outsideFilter ? l.all : l.inFilter, ws = winsOf(l, !!p.outsideFilter);
      const la = leanList(l, !!p.outsideFilter, p.slot.group);
      const cap = p.card.salary + budget + 1e-9;
      for (let k = firstAbove(cs, p.card.salary); k < cs.length; k++) {
        const c = cs[k]!;
        if (c.salary > cap) break;
        if (c.salary <= p.card.salary || usedPersons.has(c.person)) continue;
        if (!keepsMinimum(p, c)) continue;
        const w = ws[k]!;
        const gain = (m * (w + la[k]!) - cur) / (c.salary - p.card.salary);
        if (gain > MIN_UPGRADE && (!best || gain > best.gain)) best = { i, card: c, wins: w, gain };
      }
    }
    if (!best) break;
    const p = result[best.i]!;
    usedPersons.delete(p.card.person);
    usedPersons.add(best.card.person);
    budget -= best.card.salary - p.card.salary;
    result[best.i] = { ...p, card: best.card, wins: best.wins };
    haveNow = workloads();
  }

  // Re-seat: the upgrade pass buys where the money is, which can leave the best
  // bat on the bench. Solve the slot assignment exactly within hitters and
  // within pitchers (unlocked picks only).
  const value = (c: Card, s: Slot) => {
    const w = winsAt(c, s);
    return w ? { v: imp.get(s.id)! * (w.wins + lean(c, s.group).wins), wins: w.wins } : null;
  };
  for (const groups of [["lineup", "bench"], ["rotation", "closer", "bullpen"]]) {
    const idx = result.map((p, i) => i).filter((i) => !result[i]!.locked && groups.includes(result[i]!.slot.group));
    const seated = reassign(idx.map((i) => result[i]!.slot), idx.map((i) => result[i]!.card), value);
    if (!seated) continue;
    idx.forEach((i, k) => {
      const { card, wins } = seated[k]!;
      result[i] = { ...result[i]!, card, wins, outsideFilter: filtered?.length ? !filtered.includes(card) || undefined : result[i]!.outsideFilter };
    });
  }

  for (const p of result) if (!p.locked) p.why = explain(p, lean(p.card, p.slot.group).why);
  const outside = result.filter((p) => p.outsideFilter);
  if (outside.length && !filterEmpty)
    notes.push(`Went outside the filter for ${outside.map((p) => p.slot.label).join(", ")}: no one in it was eligible and affordable with the money left.`);

  const bySlot = new Map(slots.map((s, i) => [s.id, i]));
  result.sort((a, b) => bySlot.get(a.slot.id)! - bySlot.get(b.slot.id)!);
  empty.sort((a, b) => bySlot.get(a.id)! - bySlot.get(b.id)!);
  const payroll = result.reduce((s, p) => s + p.card.salary, 0);
  return {
    picks: result, empty, payroll: round2(payroll), left: round2(rules.cap - payroll), notes,
    styles: active.map((a) => ({ style: a.style, weight: a.weight, params: a.env.params })), seed,
  };
}

function explain(p: Pick, styleWhy: string[]): string[] {
  const out: string[] = [...new Set(styleWhy)];
  const w = winsAt(p.card, p.slot);
  if (w?.note) out.push(w.note);
  out.push(`${p.wins >= 0 ? "+" : ""}${p.wins.toFixed(1)} wins for $${p.card.salary.toFixed(1)}M`);
  return out;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

function hasTheme(style: Style, p: StyleParams): boolean {
  return (style.id === "time" && p.decade !== undefined) || (style.id === "hometown" && !!p.franch) || (style.id === "wild" && !!p.wild);
}

function rollContext(pool: Pool, teams?: TeamIndex) {
  const counts = new Map<number, number>();
  for (const c of pool.cards) { const d = Math.floor(c.year / 10) * 10; counts.set(d, (counts.get(d) ?? 0) + 1); }
  // A decade needs enough players to fill a club with real choices.
  const need = Math.min(400, pool.cards.length / 40);
  const decades = [...counts].filter(([, n]) => n >= need).map(([d]) => d).sort((a, b) => a - b);
  const fr = new Map<string, { id: string; name: string; seasons: number }>();
  for (const t of teams?.teams ?? []) {
    const f = fr.get(t.franch) ?? { id: t.franch, name: t.franchName ?? t.name, seasons: 0 };
    f.seasons++;
    fr.set(t.franch, f);
  }
  // Franchises with a long history only, so the theme can field a club.
  const franchises = [...fr.values()].filter((f) => f.seasons >= 25).sort((a, b) => a.id.localeCompare(b.id));
  return { decades, franchises };
}

function hometownCards(pool: Pool, teams: TeamIndex | undefined, franch: string): Set<string> {
  const keys = new Set((teams?.teams ?? []).filter((t) => t.franch === franch).map((t) => teamKey(t.year, t.id)));
  const out = new Set<string>();
  for (const c of pool.cards) if (clubSeasons(c).some(([y, t]) => keys.has(teamKey(y, t)))) out.add(c.id);
  return out;
}

/**
 * Best assignment of cards to slots (dynamic programming over the set of cards
 * used; at most 16 of each). Returns null when no full eligible assignment exists.
 */
function reassign(
  slots: Slot[], cards: Card[], value: (c: Card, s: Slot) => { v: number; wins: number } | null,
): { card: Card; wins: number }[] | null {
  const n = cards.length;
  if (n !== slots.length || n === 0 || n > 16) return null;
  const val = slots.map((s) => cards.map((c) => value(c, s)));
  const size = 1 << n;
  const best = new Float64Array(size).fill(-Infinity);
  const from = new Int8Array(size).fill(-1);
  best[0] = 0;
  for (let mask = 0; mask < size; mask++) {
    const b = best[mask]!;
    if (b === -Infinity) continue;
    let i = 0;
    for (let m = mask; m; m &= m - 1) i++;
    if (i >= n) continue;
    for (let j = 0; j < n; j++) {
      if (mask & (1 << j)) continue;
      const x = val[i]![j];
      if (!x) continue;
      const next = mask | (1 << j);
      if (b + x.v > best[next]!) { best[next] = b + x.v; from[next] = j; }
    }
  }
  if (best[size - 1] === -Infinity) return null;
  const out: { card: Card; wins: number }[] = new Array(n);
  let mask = size - 1;
  for (let i = n - 1; i >= 0; i--) {
    const j = from[mask]!;
    out[i] = { card: cards[j]!, wins: val[i]![j]!.wins };
    mask &= ~(1 << j);
  }
  return out;
}
