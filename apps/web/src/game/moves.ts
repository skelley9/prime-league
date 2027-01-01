/**
 * In-season moves (D-114): trades, releases, signings and waiver claims.
 *
 * Every move is an entry in `save.tx`, a log that every copy of an online
 * league shares; `save.done` lists the entries this copy has carried out.
 * When two copies meet (mergeLeague) the logs are joined and `settle` carries
 * out whatever the surviving copy hasn't, in order, checking each move again:
 * two friends acting at the same moment never lose a move, and a move that no
 * longer works (the player was traded away meanwhile) fails with a reason.
 *
 * The rules, from the league settings:
 * - trades (moves.trades) while the season is on and before the deadline
 *   (moves.tradeDeadline, a share of the schedule); a trade can't open a hard
 *   problem for either club or make one worse (cap, roster, positions, and
 *   the real-volume minimums, eased to 90% once the season is on, D-191);
 * - review (moves.tradeReview): none, the commissioner, or a league vote
 *   (a third of the other managers objecting within a game day vetoes it);
 * - trades between two clubs one person runs only with moves.selfTrades;
 * - cash (economy.cashInTrades) moves cap room: the club that sends $3M
 *   counts $3M more against the cap this season, the other $3M less;
 * - releases and signings (moves.freeAgency), at most moves.movesPerWeek
 *   a club in any 7 game days (one player for another is one move); in a
 *   one-club-per-player league with
 *   moves.waivers on, a released player is on waivers for two game days and
 *   the club with the worst record that claims him gets him;
 * - a signing or a claim can name who it drops: both happen or neither does,
 *   and who is taken is one rule (`takenProblem`) for the list, the button and
 *   the carrying out, so two friends can't both sign one player (D-194).
 */
import { isPitcher, isStarter, winsAt, type Card, type Pool, type Slot, type TeamIndex } from "@prime/draft";
import { table } from "@prime/season";
import { sameManager, whose, type ClubSave, type LeagueSave, type Tx } from "./model.js";
import { applyDepth, fillClub, touch, uid } from "./league.js";
import { clubCards, fits, legality, personOf, slotsFor, takenElsewhere, cardLabel, type Check } from "./rules.js";
import { books, deadFor, signingProblem } from "./money.js";
import { analyze } from "./analytics.js";

type Trade = Extract<Tx, { kind: "trade" }>;
const money = (x: number) => `$${x.toFixed(1)}M`;

// --- The calendar -------------------------------------------------------------

/** The next game day of the regular season (the day a move made now takes effect). */
export function gameDay(save: LeagueSave): number {
  const st = save.season;
  if (!st) return 0;
  return st.schedule[st.next]?.day ?? (st.schedule.at(-1)?.day ?? 0) + 1;
}
const lastDay = (save: LeagueSave) => save.season?.schedule.at(-1)?.day ?? 0;

/** The last game day trades may be made: the last one with games on it, or "play to the deadline" stopped a day after trades had closed (D-205). */
export function deadlineDay(save: LeagueSave): number {
  const day = Math.floor(save.settings.moves.tradeDeadline * lastDay(save)), sched = save.season?.schedule ?? [];
  for (let i = sched.length - 1; i >= 0; i--) if (sched[i]!.day <= day) return sched[i]!.day;
  return day;
}

/** Game days left on which trades can be made, the next one included; 0 once they are closed. */
export function tradeDays(save: LeagueSave): number {
  const st = save.season;
  if (!st || save.phase !== "season" || !save.settings.moves.trades) return 0;
  const dl = deadlineDay(save);
  return new Set(st.schedule.slice(st.next).filter((x) => x.day <= dl).map((x) => x.day)).size;
}

/** Whether trades are open now, and if not, why. */
export function tradeWindow(save: LeagueSave): { open: boolean; why: string } {
  const m = save.settings.moves;
  if (!m.trades) return { open: false, why: "This league doesn't allow trades." };
  if (save.phase === "build") return { open: false, why: "Trades open on Opening Day. Until then you can sign anyone you like in the draft room." };
  if (save.phase !== "season") return { open: false, why: "The regular season is over: trades are closed until next season." };
  const d = gameDay(save), dl = deadlineDay(save);
  if (d > dl) return { open: false, why: `The trade deadline passed on game day ${dl + 1}.` };
  return { open: true, why: `Trades are open until game day ${dl + 1} (it's game day ${d + 1}).` };
}

/** Free agency is open in season (the draft room is the place before Opening Day). */
export function signingWindow(save: LeagueSave): { open: boolean; why: string } {
  if (!save.settings.moves.freeAgency) return { open: false, why: "This league doesn't allow in-season signings." };
  if (save.phase !== "season") return { open: false, why: save.phase === "build" ? "Before Opening Day, build your club in the draft room." : "The regular season is over." };
  return { open: true, why: "" };
}

// --- Who runs what ---------------------------------------------------------------

const clubIdx = (save: LeagueSave, id: string) => save.clubs.findIndex((c) => c.id === id);
const cardsOf = (club: ClubSave) => new Set(Object.values(club.slots));

// --- Putting players in spots ----------------------------------------------------

/** What a spot is worth to a club when players shuffle: the everyday lineup and the rotation count in full, the bench hardly. */
const SPOT_WEIGHT: Record<Slot["group"], number> = { lineup: 1, rotation: 1, closer: 1, bullpen: 0.8, bench: 0.2 };
/** Wins a shuffle has to gain for each other player it moves: nobody's lineup is turned over for nothing. */
const SHUFFLE_COST = 0.4;
const spotName = (x: Slot) => (x.group === "rotation" ? "start" : x.group === "lineup" ? (x.pos === "DH" ? "hit as the DH" : `play ${x.pos}`) : "relieve");

/**
 * Take `out` off a club and put `incoming` on it, moving as few of the others
 * as possible (D-191). A newcomer goes straight into an open spot he can
 * play, or takes the spot of someone who can move to it: a bench bat who
 * covers the hole in center, a long man who can start. Of the ways that work,
 * the one that leaves the better lineup and staff wins, less a charge for
 * every player it moves, so a star starts and a manager's lineup otherwise
 * stands. Returns the new slots, or why it can't be done.
 */
export function reslot(save: LeagueSave, club: ClubSave, pool: Pool, out: string[], incoming: Card[]): { slots: Record<string, string> } | { error: string } {
  const slots = { ...club.slots };
  for (const [k, v] of Object.entries(slots)) if (out.includes(v)) delete slots[k];
  const spots = slotsFor(save.settings, club);
  const holder = (x: Slot) => (slots[x.id] ? pool.byId.get(slots[x.id]!) : undefined);
  const worth = (c: Card, x: Slot) => (winsAt(c, x)?.wins ?? 0) * SPOT_WEIGHT[x.group];
  /** Move each player of a chain one spot along: chain[0] takes the first spot, its holder the next, and so on to the open one. */
  const walk = (first: Card, chain: Slot[]) => {
    let c: Card | undefined = first;
    for (const x of chain) { const was = holder(x); if (c) slots[x.id] = c.id; c = was; }
  };
  const place = (c: Card): boolean => {
    let level = spots.filter((x) => fits(c, x)).map((x) => ({ chain: [x], gain: worth(c, x) }));
    const seen = new Set<string>();
    let best: { chain: Slot[]; gain: number } | null = null;
    for (let depth = 0; level.length && depth < spots.length; depth++) {
      for (const l of level) if (!slots[l.chain.at(-1)!.id] && (!best || l.gain > best.gain)) best = l;
      // Straight in, or one move: past that, only when nothing shorter works.
      if (best && depth >= 1) break;
      const next: typeof level = [];
      for (const l of level) {
        const at = l.chain.at(-1)!, h = holder(at);
        if (!h || seen.has(at.id)) continue;
        seen.add(at.id);
        for (const x of spots) if (!l.chain.includes(x) && fits(h, x)) next.push({ chain: [...l.chain, x], gain: l.gain + worth(h, x) - worth(h, at) - SHUFFLE_COST });
      }
      level = next;
    }
    if (!best) return false;
    walk(c, best.chain);
    return true;
  };
  for (const c of [...incoming].sort((a, b) => b.salary - a.salary)) {
    if (place(c)) continue;
    const open = spots.filter((x) => !slots[x.id]);
    const kind = (x: Slot) => (x.group === "lineup" || x.group === "bench" ? "hitter" : "pitcher");
    const his = isPitcher(c) && c.pos === "P" ? "pitcher" : "hitter";
    const hole = open.find((x) => kind(x) === his);
    // Someone has to play the spot the traded player leaves, or there's simply no room.
    if (hole) return { error: `The ${club.name} would have nobody to ${spotName(hole)}: ${c.name} can't, and nor can anyone who could make room for him.` };
    return { error: `The ${club.name} have no room for ${c.name}. Put a ${his} in the deal going the other way, or release one first.` };
  }
  // More left than came: the best man on the bench or in the pen who can play an open everyday spot moves up.
  for (const hole of spots.filter((x) => (x.group === "lineup" || x.group === "rotation" || x.group === "closer") && !slots[x.id])) {
    const from = spots.filter((x) => { const h = holder(x); return (x.group === "bench" || x.group === "bullpen") && !!h && fits(h, hole); })
      .sort((a, b) => worth(holder(b)!, hole) - worth(holder(a)!, hole))[0];
    if (from) { slots[hole.id] = slots[from.id]!; delete slots[from.id]; }
  }
  return { slots };
}

/** Hard problems a club has, to compare before and after a move (an open spot isn't one: it fills before the next game day). */
const problems = (save: LeagueSave, i: number, pool: Pool) => legality(save, i, pool).filter((x) => !x.ok && x.hard && x.key !== "roster");
/** The problem a move opens or makes worse, if any. One a club already had, no worse than before, doesn't stop a trade. */
const worse = (was: Check[], now: Check[]) => now.find((x) => (x.by ?? 1) > (was.find((y) => y.key === x.key)?.by ?? 0) + 0.005);

/** A player's plan entries (platoons, orders, backups, roles) for cards that left are dropped. */
function prunePlan(club: ClubSave): ClubSave {
  const p = club.plan;
  if (!p) return club;
  const have = cardsOf(club);
  const ok = (id: string) => have.has(id.split("@")[0]!);
  const list = (xs?: string[]) => xs?.filter(ok);
  return {
    ...club,
    plan: {
      ...p,
      platoons: p.platoons?.filter((x) => ok(x.vsR) && ok(x.vsL)),
      orderR: list(p.orderR), orderL: list(p.orderL),
      backups: p.backups ? Object.fromEntries(Object.entries(p.backups).map(([k, v]) => [k, list(v) ?? []])) : undefined,
      restAfter: p.restAfter ? Object.fromEntries(Object.entries(p.restAfter).filter(([k]) => ok(k))) : undefined,
      subs: p.subs ? { ph: list(p.subs.ph), pr: list(p.subs.pr), def: list(p.subs.def) } : undefined,
      roles: p.roles ? Object.fromEntries(Object.entries(p.roles).filter(([k]) => ok(k))) : undefined,
    },
  };
}

/** After clubs' rosters change in season: plans pruned, the season plays the new depth charts, and a traded player's workload goes with him. */
function afterRosterChange(save: LeagueSave, pool: Pool, changed: string[], moved: { card: string; from: string; to: string }[] = []): LeagueSave {
  let out: LeagueSave = { ...save, clubs: save.clubs.map((c) => (changed.includes(c.id) ? prunePlan(c) : c)) };
  if (out.season && moved.length) {
    const st = structuredClone(out.season);
    for (const m of moved) {
      const a = `${m.card}@${m.from}`, b = `${m.card}@${m.to}`;
      // Playing time used and rest carry over; stats stay with the club he earned them for.
      if (st.use[a]) st.use[b] = st.use[a]!;
      if (st.injured?.[a]) st.injured[b] = st.injured[a]!;
    }
    out = { ...out, season: st };
  }
  for (const id of changed) out = applyDepth(out, clubIdx(out, id), pool);
  return out;
}

// --- Trades ----------------------------------------------------------------------

export interface TradeOffer { from: string; to: string; give: string[]; get: string[]; cash: number }

/** Carry out a trade on the rosters, or say why it can't be. Doesn't touch the log. */
export function applyTrade(save: LeagueSave, pool: Pool, t: TradeOffer): { save: LeagueSave } | { error: string } {
  const ai = clubIdx(save, t.from), bi = clubIdx(save, t.to);
  const A = save.clubs[ai], B = save.clubs[bi];
  if (!A || !B) return { error: "That club isn't in this league." };
  if (A.id === B.id) return { error: "A club can't trade with itself." };
  if (!t.give.length && !t.get.length) return { error: "Put at least one player in the trade." };
  const a = cardsOf(A), b = cardsOf(B);
  const gone = [...t.give.filter((id) => !a.has(id)), ...t.get.filter((id) => !b.has(id))];
  if (gone.length) return { error: `${gone.map((id) => pool.byId.get(id)?.name ?? id).join(", ")} ${gone.length === 1 ? "isn't" : "aren't"} on that roster any more.` };
  const s = save.settings;
  if (t.cash && !s.economy.cashInTrades) return { error: "This league doesn't allow cash in trades." };
  if (Math.abs(t.cash) > s.economy.cap * 0.1 + 1e-9) return { error: `Cash in a trade is limited to ${money(s.economy.cap * 0.1)} (a tenth of the cap).` };
  const ins = (ids: string[]) => ids.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c);
  const ra = reslot(save, A, pool, t.give, ins(t.get));
  if ("error" in ra) return ra;
  const rb = reslot(save, B, pool, t.get, ins(t.give));
  if ("error" in rb) return rb;
  const before = [problems(save, ai, pool), problems(save, bi, pool)];
  const clubs = [...save.clubs];
  clubs[ai] = { ...A, slots: ra.slots, capAdj: (A.capAdj ?? 0) + t.cash };
  clubs[bi] = { ...B, slots: rb.slots, capAdj: (B.capAdj ?? 0) - t.cash };
  const next: LeagueSave = { ...save, clubs };
  // Soft cap (D-138): a club over the cap after the trade can't have taken on salary in it.
  if (s.economy.capType === "soft") {
    for (const i of [ai, bi]) {
      const was = books(s, save.clubs[i]!, clubCards(save.clubs[i]!, pool)), now = books(s, clubs[i]!, clubCards(clubs[i]!, pool));
      if (now.room < -1e-9 && now.payroll > was.payroll + 1e-9) return { error: `The ${clubs[i]!.name} would be over the cap and taking on ${money(now.payroll - was.payroll)} of salary. Over the cap, a trade must not add payroll.` };
    }
  }
  for (const [k, i] of [[0, ai], [1, bi]] as const) {
    const bad = worse(before[k]!, problems(next, i, pool));
    if (bad) return { error: `It would leave the ${clubs[i]!.name} short of the rules. ${bad.label}: ${bad.detail}` };
  }
  const moved = [...t.give.map((card) => ({ card, from: A.id, to: B.id })), ...t.get.map((card) => ({ card, from: B.id, to: A.id }))];
  return { save: afterRosterChange(next, pool, [A.id, B.id], moved) };
}

/**
 * The cash that fits a trade under both caps (D-191), nearest to none: the
 * club sending the pricier players keeps paying part of their salary, the way
 * real clubs do. Positive when `from` sends it, 0 when none is needed or the
 * league doesn't allow it. Most clubs are built right up to the cap, so
 * without this hardly any trade between two of them would be legal.
 */
export function evenCash(save: LeagueSave, pool: Pool, t: Omit<TradeOffer, "cash">): number {
  const s = save.settings;
  const A = save.clubs.find((c) => c.id === t.from), B = save.clubs.find((c) => c.id === t.to);
  if (!s.economy.cashInTrades || !A || !B) return 0;
  const total = (ids: string[]) => ids.reduce((x, id) => x + (pool.byId.get(id)?.salary ?? 0), 0);
  const takesOn = total(t.get) - total(t.give);
  // A club may end at its cap, or where it already is when that is over.
  const room = (c: ClubSave) => { const b = books(s, c, clubCards(c, pool)); return Math.max(b.cap, b.payroll) - b.payroll; };
  const most = room(A) - takesOn, least = -(room(B) + takesOn);
  if (least <= 1e-9 && most >= -1e-9) return 0;
  const cash = least > 0 ? Math.ceil(least * 100 - 1e-6) / 100 : Math.floor(most * 100 + 1e-6) / 100;
  return Math.abs(cash) > s.economy.cap * 0.1 + 1e-9 ? 0 : cash;
}

/** Why this offer can't be made now, or null. */
export function tradeProblem(save: LeagueSave, pool: Pool, t: TradeOffer): string | null {
  const w = tradeWindow(save);
  if (!w.open) return w.why;
  const A = save.clubs.find((c) => c.id === t.from), B = save.clubs.find((c) => c.id === t.to);
  if (!A || !B) return "Pick a club to trade with.";
  if (sameManager(save, A, B) && !save.settings.moves.selfTrades) return "You run both of these clubs, and this league doesn't allow trades between your own clubs.";
  const r = applyTrade(save, pool, t);
  return "error" in r ? r.error : null;
}

/**
 * A player's form this season, as a CPU club reads it (D-156): his sim OPS+
 * (hitters) or ERA+ (pitchers) against 100, weighted by sample (full weight
 * at 250 PA or 60 IP), turned into a price multiplier of 0.79 to 1.21. Before
 * any games, or for a player who hasn't played, 1. Cached per season state.
 */
const formCache = new WeakMap<object, Map<string, number>>();
export function formOf(save: LeagueSave, pool: Pool): Map<string, number> {
  const st = save.season;
  if (!st || !st.games.length) return new Map();
  const hit = formCache.get(st);
  if (hit) return hit;
  const a = analyze(save, st, pool);
  const m = new Map<string, number>();
  const tilt = (plus: number, w: number) => 1 + 0.35 * Math.max(-0.6, Math.min(0.6, (plus - 100) / 100)) * Math.max(0, Math.min(1, w));
  for (const b of a.bat) m.set(b.id, tilt(b.opsPlus, b.t.PA / 250));
  for (const p of a.pit) {
    const w = p.ip / 60, prev = a.bat.find((b) => b.id === p.id);
    if (!prev || w > prev.t.PA / 250) m.set(p.id, tilt(p.eraPlus, w));
  }
  formCache.set(st, m);
  return m;
}

/**
 * How a CPU club values a deal (D-156, D-187), and why it says no. It can't
 * be fleeced:
 * - a player is worth his price over the league minimum, tilted by his form
 *   this season (D-156), and stars are worth more than the sum of filler
 *   (value grows a little faster than price: two $5M players don't buy a
 *   $10M one);
 * - bodies beyond the ones it sends count at half: they'd be depth;
 * - it won't open a hole at catcher, shortstop or center field, or in the
 *   rotation, without paying for the replacement;
 * - its best player takes an overpay; in a race it buys rather than sells,
 *   and out of it it listens; in a dynasty age and youth count;
 * - cash counts at 75 cents on the dollar (it's cap room for one season);
 * - two deals with the same club in 30 game days is enough for now.
 * It asks a premium by skill: none (Rookie), 4% (Pro), 8% (Hall of Fame).
 */
export interface CpuView { gets: number; gives: number; wants: number; reasons: string[]; hard?: string }
const PREMIUM = new Set(["C", "SS", "CF"]);
export function cpuView(save: LeagueSave, pool: Pool, t: TradeOffer): CpuView {
  const s = save.settings;
  const f = formOf(save, pool);
  const B = save.clubs.find((c) => c.id === t.to);
  const reasons: string[] = [];
  const k = s.basics.cpuDifficulty === "hof" ? 1.08 : s.basics.cpuDifficulty === "rookie" ? 1.0 : 1.04;
  const floor = s.economy.minSalary ?? 0.5;
  const dyn = !!s.dynasty?.on;
  const ageTilt = (c: Card) => {
    if (!dyn || c.age === undefined) return 1;
    return c.age <= 24 ? 1.15 : c.age <= 27 ? 1.07 : c.age <= 31 ? 1 : c.age <= 33 ? 0.9 : 0.78;
  };
  // Price over the minimum, by form and age, made convex: 20 * (x/20)^1.2 keeps a $20M player at 20.
  const worth = (id: string, club: string) => {
    const c = pool.byId.get(id);
    if (!c) return 0;
    const x = Math.max(0, c.salary - floor) * (f.get(`${id}@${club}`) ?? 1) * ageTilt(c);
    return x <= 0 ? 0 : 20 * Math.pow(x / 20, 1.2);
  };
  const ins = t.give.map((id) => ({ id, v: worth(id, t.from) })).sort((a, b) => b.v - a.v);
  const outs = t.get.map((id) => ({ id, v: worth(id, t.to) }));
  // Depth: what comes in past the number going out counts half.
  let gets = ins.reduce((x, p, i) => x + (i < Math.max(1, outs.length) ? p.v : 0.5 * p.v), 0);
  if (ins.length > Math.max(1, outs.length) && ins.slice(Math.max(1, outs.length)).some((p) => p.v > 0.5)) reasons.push(`${ins.length} for ${Math.max(1, outs.length)} doesn't add up for them: the extra players would be depth, and they count half.`);
  gets += 0.75 * t.cash;
  let gives = outs.reduce((x, p) => x + p.v, 0);
  let premium = k;
  if (B) {
    const spots = slotsFor(s, B);
    const incoming = t.give.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c);
    for (const o of outs) {
      const at = spots.find((x) => B.slots[x.id] === o.id);
      const c = pool.byId.get(o.id);
      if (!at || !c) continue;
      if (at.group === "lineup" && PREMIUM.has(at.pos) && !incoming.some((x) => fits(x, at))) {
        gives += 0.25 * o.v;
        reasons.push(`It would leave them without a regular ${at.pos === "C" ? "catcher" : at.pos === "SS" ? "shortstop" : "center fielder"}: send one back, or pay for the hole.`);
      }
      if (at.group === "rotation" && !incoming.some((x) => isPitcher(x) && isStarter(x))) {
        gives += 0.15 * o.v;
        reasons.push(`${c.name} is in their rotation and nothing coming back can start.`);
      }
    }
    // The face of the franchise.
    const best = Object.values(B.slots).map((id) => ({ id, v: worth(id, B.id) })).sort((a, b) => b.v - a.v)[0];
    if (best && t.get.includes(best.id)) {
      premium *= 1.12;
      reasons.push(`${pool.byId.get(best.id)?.name ?? "He"} is the face of their franchise: it takes an overpay.`);
    }
    // The race, once a third of the schedule is played: buyers in it, sellers out of it.
    const st = save.season;
    if (st && save.phase === "season" && st.next >= st.schedule.length / 3 && s.playoffs.teams > 0) {
      const tb = table(st);
      const line = tb[Math.min(tb.length, s.playoffs.teams) - 1];
      const me = tb.find((r) => r.club === B.id);
      if (line && me) {
        const gb = (line.w - me.w + (me.l - line.l)) / 2;
        if (gb <= 4 && outs.length) { premium *= 1.05; reasons.push(`They're in the race${gb <= 0 ? "" : `, ${gb} back`}: buyers, not sellers.`); }
        else if (gb >= 10) premium *= 0.95;
      }
    }
    if (dyn) {
      const old = incoming.filter((c) => (c.age ?? 0) >= 34);
      if (old.length && outs.length) reasons.push(`In a dynasty they discount age: ${old.map((c) => `${c.name} is ${c.age}`).join(", ")}.`);
    }
    // Enough for now: two deals with the same club in 30 game days.
    const day = gameDay(save);
    const recent = (save.tx ?? []).filter((x) => x.kind === "trade" && (x.status === "accepted" || x.status === "review") && day - x.day < 30 && ((x.from === t.from && x.to === t.to) || (x.from === t.to && x.to === t.from)));
    if (recent.length >= 2) {
      const A = save.clubs.find((c) => c.id === t.from);
      return { gets, gives, wants: gives * premium, reasons, hard: `The ${B.name} have made ${recent.length} deals with the ${A?.name ?? "you"} in the last 30 game days. They want to see how those play out first.` };
    }
  }
  if (t.cash > 0) reasons.push("Cash counts at 75 cents on the dollar: it's cap room for one season.");
  return { gets, gives, wants: gives * premium, reasons };
}

/** What a CPU club would say to an offer: yes, or no and why (D-187). */
export function cpuAnswer(v: CpuView, name: string): { yes: boolean; note: string } {
  if (v.hard) return { yes: false, note: v.hard };
  if (v.gets + 1e-9 >= v.wants) return { yes: true, note: `The ${name} accept.` };
  const why = v.reasons.length ? ` ${v.reasons.slice(0, 2).join(" ")}` : "";
  return { yes: false, note: `The ${name} pass: they want about ${money(v.wants - v.gets)} more in value back.${why}` };
}

/**
 * "Find a deal" with a CPU club (D-156). With only your side picked, the
 * most a CPU club would give back for it (one player, or two); with only
 * theirs picked, the least of yours that gets it done. Every package is
 * checked by the same rules as a real offer; null when nothing works.
 */
export function suggestDeal(save: LeagueSave, pool: Pool, offer: TradeOffer): TradeOffer | null {
  const A = save.clubs.find((c) => c.id === offer.from), B = save.clubs.find((c) => c.id === offer.to);
  if (!A || !B || B.human) return null;
  const sal = (id: string) => pool.byId.get(id)?.salary ?? 0;
  const s = save.settings;
  const roomA = books(s, A, clubCards(A, pool)).room, roomB = books(s, B, clubCards(B, pool)).room;
  // With cash allowed, the least cash that keeps both payrolls under the cap
  // (sent cash comes off the other club's payroll) and meets the CPU's price.
  const withCash = (t: TradeOffer): TradeOffer => {
    if (!s.economy.cashInTrades) return t;
    const inB = t.give.reduce((x, id) => x + sal(id), 0) - t.get.reduce((x, id) => x + sal(id), 0);
    const v = cpuView(save, pool, { ...t, cash: 0 });
    const most = s.economy.cap * 0.1;
    // The CPU counts cash at 75 cents on the dollar (D-187).
    const cash = Math.max(inB - roomB, (v.wants - v.gets) / 0.75, -most);
    const c = Math.ceil(cash * 100 - 1e-6) / 100;
    if (c > most + 1e-9 || c > roomA + inB + 1e-9) return t;
    return { ...t, cash: Math.abs(c) < 0.005 ? 0 : c };
  };
  const ok = (t: TradeOffer) => { const v = cpuView(save, pool, t); return !v.hard && v.gets + 1e-9 >= v.wants && !tradeProblem(save, pool, t); };
  const ids = (c: ClubSave) => Object.values(c.slots).filter((id) => pool.byId.has(id));
  const pairs = (xs: string[]) => xs.flatMap((a, i) => xs.slice(i + 1).map((b) => [a, b]));
  const total = (xs: string[]) => xs.reduce((t, x) => t + sal(x), 0);
  const best = (cands: TradeOffer[], score: (t: TradeOffer) => number) => {
    let top: TradeOffer | null = null, at = -Infinity;
    for (const c of cands) { const t = withCash(c); if (!ok(t)) continue; const v = score(t); if (v > at) { at = v; top = t; } }
    return top;
  };
  if (offer.give.length && !offer.get.length) {
    // Theirs: the package that nets you the most (price back, less any cash you add), one player or two.
    const theirs = ids(B).sort((a, b) => sal(b) - sal(a));
    const d = best([...theirs.map((x) => [x]), ...pairs(theirs.slice(0, 14))].map((get) => ({ ...offer, get, cash: 0 })), (t) => total(t.get) - t.cash);
    // Nothing close to fair (under 60% of what you send, by price): no suggestion.
    return d && total(d.get) - d.cash >= 0.6 * total(offer.give) ? d : null;
  }
  if (offer.get.length && !offer.give.length) {
    // Yours: the least you can send, counting cash, that gets it done.
    const mine = ids(A).sort((a, b) => sal(a) - sal(b));
    return best([...mine.map((x) => [x]), ...pairs(mine.slice(-14))].map((give) => ({ ...offer, give, cash: 0 })), (t) => -(total(t.give) + t.cash));
  }
  return null;
}

const vetoNeeded = (save: LeagueSave, t: TradeOffer) => {
  const others = save.clubs.filter((c) => c.human && c.id !== t.from && c.id !== t.to).length;
  return Math.max(1, Math.ceil(others / 3));
};

/** After both sides say yes: straight through, to the commissioner, or to a league vote. */
function afterYes(save: LeagueSave, pool: Pool, t: Trade): LeagueSave {
  const review = save.online ? save.settings.moves.tradeReview : "none";
  if (review === "none") return execute(save, pool, { ...t, status: "accepted", rev: t.rev + 1 });
  if (review === "commissioner") return put(save, { ...t, status: "review", rev: t.rev + 1, note: "Waiting for the commissioner's OK." });
  return put(save, { ...t, status: "review", rev: t.rev + 1, reviewUntil: gameDay(save) + 1, note: `Goes through after the next game day unless ${vetoNeeded(save, t) === 1 ? "another manager objects" : `${vetoNeeded(save, t)} other managers object`}.` });
}

const put = (save: LeagueSave, t: Tx): LeagueSave => {
  const tx = save.tx ?? [];
  const i = tx.findIndex((x) => x.id === t.id);
  return touch({ ...save, tx: i < 0 ? [...tx, t] : tx.map((x, k) => (k === i ? t : x)) });
};

const nameOfClub = (save: LeagueSave, id: string) => save.clubs.find((c) => c.id === id)?.name ?? id;
const names = (pool: Pool, ids: string[]) => ids.map((id) => { const c = pool.byId.get(id); return c ? `${cardLabel(c)}` : id; }).join(", ") || "nothing";

/** Carry out an accepted trade (once), or mark it failed with the reason. */
function execute(save: LeagueSave, pool: Pool, t: Trade): LeagueSave {
  if ((save.done ?? []).includes(t.id)) return put(save, t);
  const r = applyTrade(save, pool, t);
  if ("error" in r) return put(save, { ...t, status: "failed", rev: t.rev + 1, note: r.error });
  const A = nameOfClub(save, t.from), B = nameOfClub(save, t.to);
  const cash = t.cash ? ` and ${money(Math.abs(t.cash))} cash ${t.cash > 0 ? `from the ${A}` : `from the ${B}`}` : "";
  const news = { day: gameDay(save), kind: "league" as const, clubs: [t.from, t.to], text: `TRADE: the ${A} send ${names(pool, t.give)} to the ${B} for ${names(pool, t.get)}${cash}.` };
  return put({ ...r.save, done: [...(save.done ?? []), t.id], news: [news, ...save.news].slice(0, 300) }, { ...t, status: "accepted" });
}

/** Offer a trade. A CPU club answers on the spot. */
export function propose(save: LeagueSave, pool: Pool, offer: TradeOffer): { save: LeagueSave; tx: Trade } | { error: string } {
  const why = tradeProblem(save, pool, offer);
  if (why) return { error: why };
  let t: Trade = { id: uid(), kind: "trade", at: Date.now(), day: gameDay(save), ...offer, status: "offered", rev: 1, objections: [] };
  const B = save.clubs.find((c) => c.id === offer.to)!;
  if (!B.human) {
    const a = cpuAnswer(cpuView(save, pool, offer), B.name);
    if (!a.yes) {
      t = { ...t, status: "declined", rev: 2, note: a.note };
      return { save: put(save, t), tx: t };
    }
    t = { ...t, note: a.note };
    const next = afterYes(save, pool, t);
    return { save: next, tx: next.tx!.find((x) => x.id === t.id) as Trade };
  }
  // One person runs both: no one else to ask.
  const A = save.clubs.find((c) => c.id === offer.from)!;
  if (sameManager(save, A, B)) {
    const next = afterYes(save, pool, t);
    return { save: next, tx: next.tx!.find((x) => x.id === t.id) as Trade };
  }
  return { save: put(save, t), tx: t };
}

const trade = (save: LeagueSave, id: string) => (save.tx ?? []).find((x): x is Trade => x.id === id && x.kind === "trade");

/** The other club's manager answers. */
export function answer(save: LeagueSave, pool: Pool, id: string, yes: boolean): { save: LeagueSave } | { error: string } {
  const t = trade(save, id);
  if (!t || t.status !== "offered") return { error: "That offer is no longer open." };
  if (!yes) return { save: put(save, { ...t, status: "declined", rev: t.rev + 1, note: undefined }) };
  const why = tradeProblem(save, pool, t);
  if (why) return { save: put(save, { ...t, status: "failed", rev: t.rev + 1, note: why }) };
  return { save: afterYes(save, pool, { ...t, note: undefined }) };
}

export function withdraw(save: LeagueSave, id: string): LeagueSave {
  const t = trade(save, id);
  return t && (t.status === "offered" || t.status === "review") ? put(save, { ...t, status: "withdrawn", rev: t.rev + 1 }) : save;
}

/** The commissioner approves or vetoes a trade under review. */
export function review(save: LeagueSave, pool: Pool, id: string, ok: boolean): LeagueSave {
  const t = trade(save, id);
  if (!t || t.status !== "review") return save;
  return ok ? execute(save, pool, { ...t, status: "accepted", rev: t.rev + 1, note: undefined }) : put(save, { ...t, status: "vetoed", rev: t.rev + 1, note: "Vetoed by the commissioner." });
}

/** A manager not in the trade objects (league-vote review). */
export function object(save: LeagueSave, id: string, club: string): LeagueSave {
  const t = trade(save, id);
  if (!t || t.status !== "review" || t.from === club || t.to === club || t.objections.includes(club)) return save;
  return put(save, { ...t, objections: [...t.objections, club], rev: t.rev + 1 });
}

// --- Releases, signings, waivers --------------------------------------------------

/** One-club-per-player leagues with waivers on put released players on the wire. */
export const usesWaivers = (save: LeagueSave) => save.settings.moves.waivers && save.settings.pool.duplicates === "perLeague";
const WIRE_DAYS = 2;
/** The release half of a signing or a claim that names who it drops, under its own id in the log. */
const HALF = ":drop";
export const isHalf = (t: Tx) => t.id.endsWith(HALF);

/**
 * The league's weekly limit for a club: how many moves it may make in any 7
 * game days (0 is no limit), how many it has made, and once they are used up,
 * the game day the next one opens up. A signing or a winning claim is one
 * move, whoever it drops (D-194); so is a release on its own.
 */
export function weekLimit(save: LeagueSave, club: string): { most: number; used: number; next: number | null } {
  const most = save.settings.moves.movesPerWeek, day = gameDay(save), done = new Set(save.done ?? []);
  const counts = (x: Tx) => (x.kind === "release" ? !isHalf(x) : x.kind === "sign" ? x.status !== "failed" : x.kind === "claim" && x.status === "won");
  const days = (save.tx ?? []).filter((x) => x.kind !== "trade" && x.club === club && x.day > day - 7 && done.has(x.id) && counts(x)).map((x) => x.day).sort((x, y) => x - y);
  return { most, used: days.length, next: most > 0 && days.length >= most ? days[days.length - most]! + 7 : null };
}

function weekProblem(save: LeagueSave, club: string): string | null {
  const { most, next } = weekLimit(save, club);
  return next === null ? null : `That's ${most} move${most === 1 ? "" : "s"} this week, the league's limit. The next one opens up on game day ${next + 1}.`;
}

/** Players on waivers now: released in a waiver league less than two game days ago. */
export function onWaivers(save: LeagueSave): { card: string; from: string; until: number }[] {
  if (!usesWaivers(save)) return [];
  const day = gameDay(save);
  return (save.tx ?? []).filter((x): x is Extract<Tx, { kind: "release" }> => x.kind === "release" && (save.done ?? []).includes(x.id) && x.day + WIRE_DAYS > day)
    .map((x) => ({ card: x.card, from: x.club, until: x.day + WIRE_DAYS }));
}

/** Everyone a club can't sign: its own players, reserve included; with one club per player, everyone else's, the retired, the prospects still to be drafted and anyone on waivers. */
function offLimits(save: LeagueSave, i: number): Set<string> {
  const c = save.clubs[i], out = takenElsewhere(save, i);
  if (save.settings.pool.duplicates !== "allowed") for (const id of Object.values(c?.slots ?? {})) out.add(personOf(id));
  for (const id of c?.farm ?? []) out.add(personOf(id));
  for (const w of onWaivers(save)) out.add(personOf(w.card));
  return out;
}

/** The same rule for one player, in words (D-194). `but`: the club's own player who'd leave for him. `wire`: a waiver claim, for somebody on waivers. */
function takenProblem(save: LeagueSave, i: number, card: Card, o: { but?: string; wire?: boolean } = {}): string | null {
  const c = save.clubs[i]!, is = (id: string) => personOf(id) === card.person;
  if (save.settings.pool.duplicates !== "allowed" && Object.values(c.slots).some((id) => id !== o.but && is(id))) return `The ${c.name} already have a season of ${card.name}.`;
  if (c.farm?.some(is)) return `${card.name} is in the ${whose(c.name)} own reserve: call him up instead.`;
  if (save.settings.pool.duplicates !== "perLeague") return null;
  const at = save.clubs.find((x, k) => k !== i && [...Object.values(x.slots), ...(x.farm ?? [])].some(is));
  if (at) return `${card.name} plays for the ${at.name}.`;
  if (takenElsewhere(save, i).has(card.person)) return save.dyn?.gone?.includes(card.person) ? `${card.name} has retired.` : `${card.name} is still to be drafted.`;
  return !o.wire && onWaivers(save).some((w) => is(w.card)) ? `${card.name} is on waivers: put in a claim instead.` : null;
}

/** Can this club sign this card into this spot now, in place of `drop` if the spot is his? */
export function signProblem(save: LeagueSave, pool: Pool, club: string, cardId: string, slot: string, drop?: string): string | null {
  const w = signingWindow(save);
  if (!w.open) return w.why;
  const i = clubIdx(save, club);
  const c = save.clubs[i], card = pool.byId.get(cardId);
  if (!c || !card) return "That player isn't in this league's pool.";
  const sl = slotsFor(save.settings, c).find((x) => x.id === slot);
  if (!sl) return "Pick an open spot.";
  if (c.slots[slot] !== drop) return drop ? "He isn't in that spot any more." : "That spot isn't open: release someone first.";
  if (!fits(card, sl)) return `${card.name} can't play ${sl.label}.`;
  return takenProblem(save, i, card, { but: drop }) ?? weekProblem(save, club);
}

/** Release a player: his spot opens; in season, dead money may stay on the cap (D-138). */
export function release(save: LeagueSave, pool: Pool, club: string, cardId: string): { save: LeagueSave } | { error: string } {
  const w = signingWindow(save);
  if (!w.open) return { error: w.why };
  const i = clubIdx(save, club);
  const c = save.clubs[i];
  if (!c || !Object.values(c.slots).includes(cardId)) return { error: "He isn't on that roster." };
  const wk = weekProblem(save, club);
  if (wk) return { error: wk };
  const t: Tx = { id: uid(), kind: "release", at: Date.now(), day: gameDay(save), club, card: cardId };
  return { save: carryOut(put(save, t), pool, t as Move) };
}

/** Sign a free agent into an open spot, or into the spot of the player he replaces (`drop`). */
export function sign(save: LeagueSave, pool: Pool, club: string, cardId: string, slot: string, drop?: string): { save: LeagueSave } | { error: string } {
  const why = signProblem(save, pool, club, cardId, slot, drop);
  if (why) return { error: why };
  const t: Tx = { id: uid(), kind: "sign", at: Date.now(), day: gameDay(save), club, card: cardId, slot, ...(drop ? { drop } : {}) };
  const next = carryOut(put(save, t), pool, t as Move);
  const done = next.tx!.find((x) => x.id === t.id)!;
  if ("status" in done && done.status === "failed") return { error: done.note ?? "That signing didn't go through." };
  return { save: next };
}

/**
 * Add one, drop one, as a single move (D-156): release `dropId` and sign
 * `addId` into the spot he leaves. Both happen or neither does: if the
 * signing would fail (cap, the weekly limit, a position he can't play, or a
 * friend who signed him first, D-194) nobody is let go.
 */
export function addDrop(save: LeagueSave, pool: Pool, club: string, addId: string, dropId: string): { save: LeagueSave } | { error: string } {
  const c = save.clubs[clubIdx(save, club)];
  const slot = c && Object.entries(c.slots).find(([, id]) => id === dropId)?.[0];
  if (!c || !slot) return { error: "He isn't on that roster." };
  const add = pool.byId.get(addId);
  const sl = slotsFor(save.settings, c).find((x) => x.id === slot);
  if (!add || !sl || !fits(add, sl)) return { error: `${add?.name ?? "He"} can't take that spot (${sl?.label ?? slot}).` };
  return sign(save, pool, club, addId, slot, dropId);
}

/**
 * Put in a waiver claim (worst record wins when the player clears). He takes
 * an open spot, or the spot of the player the claim would `drop` (D-194).
 */
export function claim(save: LeagueSave, pool: Pool, club: string, cardId: string, slot: string, drop?: string): { save: LeagueSave } | { error: string } {
  const w = onWaivers(save).find((x) => x.card === cardId);
  if (!w) return { error: "He isn't on waivers." };
  if (w.from === club) return { error: "You just released him." };
  const i = clubIdx(save, club);
  const c = save.clubs[i]!;
  const sl = slotsFor(save.settings, c).find((x) => x.id === slot);
  const card = pool.byId.get(cardId);
  if (!sl || !card || !fits(card, sl) || c.slots[slot] !== drop) return { error: "Pick an open spot he can play, or somebody to drop for him." };
  if ((save.tx ?? []).some((x) => x.kind === "claim" && x.card === cardId && x.club === club && !x.status)) return { error: "You already have a claim in." };
  const taken = takenProblem(save, i, card, { but: drop, wire: true });
  if (taken) return { error: taken };
  const out = drop ? pool.byId.get(drop) : undefined, bk = books(save.settings, c, clubCards(c, pool));
  const over = signingProblem(save.settings, out ? { ...bk, payroll: bk.payroll - out.salary + deadFor(save, c.id, out.salary) } : bk, card);
  if (over) return { error: over };
  const wk = weekProblem(save, club);
  if (wk) return { error: wk };
  return { save: put(save, { id: uid(), kind: "claim", at: Date.now(), day: gameDay(save), club, card: cardId, slot, ...(drop ? { drop } : {}) }) };
}

/** The note on a claim its own manager withdrew. */
export const TAKEN_BACK = "Taken back.";
/** Take a claim back before the player clears. */
export function unclaim(save: LeagueSave, id: string): LeagueSave {
  const t = (save.tx ?? []).find((x) => x.id === id);
  return t?.kind === "claim" && !t.status ? fail(save, t, TAKEN_BACK) : save;
}

type Move = Exclude<Tx, { kind: "trade" }>;
/** A move that can't be carried out: marked done (so it isn't tried again) with the reason. */
const fail = (save: LeagueSave, t: Move, note: string): LeagueSave =>
  put({ ...save, done: [...(save.done ?? []), t.id] }, t.kind === "claim" ? { ...t, status: "lost", note } : t.kind === "sign" ? { ...t, status: "failed", note } : { ...t, note });

/** Carry out one release, signing or winning waiver claim (once). */
function carryOut(save: LeagueSave, pool: Pool, t: Move): LeagueSave {
  if ((save.done ?? []).includes(t.id)) return save;
  const i = clubIdx(save, t.club);
  const c = save.clubs[i];
  if (!c) return save;
  const card = pool.byId.get(t.card);
  const who = card ? `${cardLabel(card)}` : t.card;
  if (t.kind === "release") {
    const slots = Object.fromEntries(Object.entries(c.slots).filter(([, v]) => v !== t.card));
    if (Object.keys(slots).length === Object.keys(c.slots).length) return put(save, { ...t, note: "He had already left." });
    const clubs = [...save.clubs];
    const owed = card && !t.temp ? deadFor(save, c.id, card.salary) : 0;
    clubs[i] = { ...c, slots, ...(owed > 0 ? { dead: Math.round(((c.dead ?? 0) + owed) * 100) / 100 } : {}) };
    const wire = usesWaivers(save) ? " He goes on waivers for two game days." : "";
    const deadNote = owed > 0 ? ` ${money(owed)} of his salary stays on their cap.` : "";
    const next = afterRosterChange({ ...save, clubs, done: [...(save.done ?? []), t.id], news: [{ day: t.day, kind: "league" as const, clubs: [c.id], text: `The ${c.name} release ${who}.${deadNote}${wire}` }, ...save.news].slice(0, 300) }, pool, [c.id]);
    return touch(next);
  }
  if (t.drop) {
    // The player he replaces goes first, wherever he plays now. Both moves happen or neither does.
    const at = Object.keys(c.slots).find((k) => c.slots[k] === t.drop);
    if (at) {
      const rel: Move = { id: `${t.id}${HALF}`, kind: "release", at: t.at, day: gameDay(save), club: t.club, card: t.drop, ...(t.temp ? { temp: true } : {}) };
      const got = carryOut(carryOut(put(save, rel), pool, rel), pool, { ...t, slot: at, drop: undefined });
      const end = got.tx!.find((x) => x.id === t.id) as Exclude<Move, { kind: "release" }>;
      return (end.kind === "claim" ? end.status === "won" : !end.status) ? put(got, { ...end, drop: t.drop }) : fail(save, t, end.note ?? "That didn't go through.");
    }
  }
  // Check again: another copy may have signed him first, or filled the spot.
  const taken = card ? takenProblem(save, i, card, { wire: t.kind === "claim" }) : "Not in this league's pool.";
  if (!card || taken) return fail(save, t, taken!);
  const sl = slotsFor(save.settings, c).find((x) => x.id === t.slot);
  let slots = sl && !c.slots[t.slot] && fits(card, sl) ? { ...c.slots, [t.slot]: t.card } : undefined;
  // Two days have gone by since a claim was put in: any open spot he can play will do, with the fewest others moved for him (D-191).
  if (!slots && t.kind === "claim") { const r = reslot(save, c, pool, [], [card]); if ("slots" in r) slots = r.slots; }
  if (!slots) return fail(save, t, t.kind === "claim" ? "There was no spot left for him." : !sl ? "That spot no longer exists." : c.slots[t.slot] ? "That spot was filled meanwhile." : `${card.name} can't play ${sl.label}.`);
  const over = signingProblem(save.settings, books(save.settings, c, clubCards(c, pool)), card);
  if (over) return fail(save, t, over);
  const clubs = [...save.clubs];
  clubs[i] = { ...c, slots };
  const trial: LeagueSave = { ...save, clubs };
  const verb = t.kind === "claim" ? "claim" : "sign";
  const signed = touch(afterRosterChange({ ...trial, done: [...(save.done ?? []), t.id], news: [{ day: t.day, kind: "league" as const, clubs: [c.id], text: `The ${c.name} ${verb} ${who}${t.kind === "claim" ? " off waivers" : ""}.` }, ...save.news].slice(0, 300) }, pool, [c.id]));
  return t.kind === "claim" ? put(signed, { ...t, status: "won" }) : signed;
}

/** Waiver claims on players whose two days are up: worst record first. */
function settleWaivers(save: LeagueSave, pool: Pool): LeagueSave {
  if (!usesWaivers(save) || !save.season) return save;
  const day = gameDay(save);
  const open = (save.tx ?? []).filter((x): x is Extract<Tx, { kind: "claim" }> => x.kind === "claim" && !x.status);
  if (!open.length) return save;
  const releasedAt = new Map((save.tx ?? []).filter((x) => x.kind === "release").map((x) => [(x as Extract<Tx, { kind: "release" }>).card, x.day]));
  const t = table(save.season);
  const rank = (club: string) => { const r = t.findIndex((x) => x.club === club); return r < 0 ? 99 : -r; };
  let out = save;
  for (const card of [...new Set(open.map((x) => x.card))]) {
    const at = releasedAt.get(card) ?? -99;
    if (at + WIRE_DAYS > day) continue;
    const claims = open.filter((x) => x.card === card).sort((a, b) => rank(a.club) - rank(b.club) || a.at - b.at);
    let won = false;
    for (const c of claims) {
      if (won) { out = fail(out, c, "A club with a worse record claimed him first."); continue; }
      out = carryOut(out, pool, c);
      won = (out.tx ?? []).some((x) => x.id === c.id && x.kind === "claim" && x.status === "won");
    }
  }
  return out;
}

// --- Settling the log ----------------------------------------------------------

/**
 * Carry out everything in the log this copy hasn't: accepted trades, trades
 * whose vote is over, releases and signings, and waiver claims that are due.
 * Safe to run any time; runs before every game day and after copies merge.
 */
export function settle(save: LeagueSave, pool: Pool): LeagueSave {
  if (!save.tx?.length) return save;
  let out = save;
  const day = gameDay(save);
  for (const t of [...save.tx].sort((a, b) => a.at - b.at)) {
    if ((out.done ?? []).includes(t.id)) continue;
    if (t.kind === "trade") {
      const cur = (out.tx ?? []).find((x) => x.id === t.id) as Trade;
      if (cur.status === "accepted") out = execute(out, pool, cur);
      else if (cur.status === "review" && out.settings.moves.tradeReview === "vote" && cur.reviewUntil !== undefined && day >= cur.reviewUntil) {
        out = cur.objections.length >= vetoNeeded(out, cur) ? put(out, { ...cur, status: "vetoed", rev: cur.rev + 1, note: `Vetoed: ${cur.objections.length} manager${cur.objections.length === 1 ? "" : "s"} objected.` }) : execute(out, pool, { ...cur, status: "accepted", rev: cur.rev + 1, note: undefined });
      } else if (cur.status === "offered" && out.phase === "season" && day > deadlineDay(out)) out = put(out, { ...cur, status: "failed", rev: cur.rev + 1, note: "Nobody answered before the trade deadline." });
      else if ((cur.status === "offered" || cur.status === "review") && out.phase !== "season") out = put(out, { ...cur, status: "failed", rev: cur.rev + 1, note: "The trade window closed." });
    } else if (t.kind !== "claim") out = carryOut(out, pool, t);
  }
  return settleWaivers(out, pool);
}

/** Join two copies' logs (mergeLeague): every move from either; a trade's latest status wins; `done` stays the base copy's. */
export function mergeTx(base: LeagueSave, other: LeagueSave): Tx[] | undefined {
  if (!base.tx && !other.tx) return undefined;
  const byId = new Map<string, Tx>();
  for (const t of [...(base.tx ?? []), ...(other.tx ?? [])]) {
    const have = byId.get(t.id);
    if (!have) { byId.set(t.id, t); continue; }
    if (t.kind === "trade" && have.kind === "trade") {
      const win = t.rev > have.rev ? t : have;
      byId.set(t.id, { ...win, objections: [...new Set([...have.objections, ...t.objections])] });
    } else if (t.kind === "claim" && t.note === TAKEN_BACK && have.kind === "claim" && !have.status) byId.set(t.id, t);
  }
  // How a signing or a claim turned out is for the copy that goes on to say: it carries out what it hasn't, both halves of it or neither (D-194).
  const done = new Set(base.done ?? []);
  for (const [id, t] of byId) {
    if (done.has(id)) continue;
    if (isHalf(t)) byId.delete(id);
    else if ((t.kind === "sign" || t.kind === "claim") && t.status && t.note !== TAKEN_BACK) byId.set(id, { ...t, status: undefined, note: undefined });
  }
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

// --- Open spots before a game day --------------------------------------------------

/**
 * A club can't take the field short-handed: before each game day any open spot
 * is filled the way the CPU would (best value that fits the cap). A person who
 * releases someone and forgets to sign a replacement gets a sensible one.
 */
export function fillOpenSpots(save: LeagueSave, pool: Pool, teams: TeamIndex): LeagueSave {
  let out = save;
  out.clubs.forEach((c, i) => {
    const open = slotsFor(out.settings, c).filter((x) => !c.slots[x.id]).map((x) => x.id);
    if (!open.length) return;
    const { club } = fillClub(out, i, pool, teams, { fill: open, seed: `${out.seed}|fill|${gameDay(out)}|${c.id}`, exclude: new Set(onWaivers(out).map((w) => personOf(w.card))) });
    const added = Object.entries(club.slots).filter(([k]) => open.includes(k)).map(([, v]) => v);
    if (!added.length) return;
    const clubs = [...out.clubs];
    clubs[i] = club;
    out = afterRosterChange({ ...out, clubs, news: [{ day: gameDay(out), kind: "league" as const, clubs: [c.id], text: `The ${c.name} fill ${added.length === 1 ? "an open spot" : `${added.length} open spots`}: ${names(pool, added)}.` }, ...out.news].slice(0, 300) }, pool, [c.id]);
    // A waiver claim into one of those spots still stands (D-194): the stopgap makes way if it wins.
    const here = new Set(Object.values(c.slots));
    for (const t of out.tx ?? []) if (t.kind === "claim" && !t.status && t.club === c.id && !(t.drop && here.has(t.drop)) && open.includes(t.slot) && club.slots[t.slot]) out = put(out, { ...t, drop: club.slots[t.slot]!, temp: true });
  });
  return out;
}

/** Free agents for a club: in the pool, not on its roster (and, one-club-per-player, on nobody's). */
export function freeAgents(save: LeagueSave, pool: Pool, club: string): Card[] {
  const off = offLimits(save, clubIdx(save, club));
  return pool.cards.filter((c) => !off.has(c.person));
}
