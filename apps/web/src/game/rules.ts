/**
 * From league settings to the things the draft room and the season need: the
 * league's run environment, its card pool and prices, the roster slots, the
 * auto-fill rules, and whether a club is legal (with what to fix).
 */
import {
  AVERAGE_SEASON, eligible, fieldPositions, isHitter, isPitcher, isStarter, leagueFamily, pacePa, paceOuts, Pool, repriceForSim, rosterSlots, translateCards, winsAt,
  type Card, type RosterRules, type Slot, type SpreadTable, type TeamIndex, type TranslateTarget,
} from "@prime/draft";
import type { LeagueContext } from "@prime/engine";
import { leagueName, type LeagueSettings } from "@prime/league";
import type { Env, GameData } from "../data/load.js";
import type { ClubSave, LeagueSave } from "./model.js";
import { books } from "./money.js";

export interface Environment {
  ctx: LeagueContext;
  rPerG: number;
  label: string;
  year: number;
  /** Whose talent spread cards are translated into (D-098). */
  target: TranslateTarget;
}

/**
 * The world a league plays in. "All-time average" is the average AL and NL
 * season since 1947 (D-197); "neutral" is the 2019 American League, where every
 * league made before that plays; a real season is that league's own that year
 * (D-201).
 */
export function environment(s: LeagueSettings, envs: GameData["envs"]): Environment {
  const r = s.rules;
  if (r.environment === "average") return { ctx: AVERAGE_SEASON.context, rPerG: AVERAGE_SEASON.runsPerGame, label: `the average season since ${AVERAGE_SEASON.from}`, year: AVERAGE_SEASON.to, target: "ref" };
  const neutral = r.environment === "neutral";
  const { year, lg, e } = season(envs, neutral ? 2019 : r.environmentYear, neutral ? (r.dh ? "AL" : "NL") : r.environmentLeague);
  const ctx: LeagueContext = {
    rates: e.rates, pitRates: e.pitRates, pitcherBatRates: e.pitcherBatRates, roePerBipOut: e.roePerBipOut, wpPbBkPerPA: e.wpPbBkPerPA,
    sbPerPA: e.sbPerPA, gidpPerPA: e.gidpPerPA, startOuts: e.startOuts, reliefOutsPerApp: e.reliefOutsPerApp, bfPerOut: e.bfPerOut,
  };
  return { ctx, rPerG: e.rPerG, label: neutral ? "the 2019 American League" : `the ${year} ${leagueName(lg)}`, year, target: neutral ? "ref" : { lg, year } };
}

/** The scoring of a league-season (D-201). A year or league nobody has data for (a hand-edited save) gets the nearest there is. */
function season(envs: GameData["envs"], want: number, lg: string): { year: number; lg: string; e: Env } {
  const years = Object.keys(envs).map(Number);
  const off = (y: number) => Math.abs(y - want) + (envs[y]![lg] ? 0 : 0.5);
  const year = years.reduce((b, y) => (off(y) < off(b) ? y : b), years[0]!);
  const code = envs[year]![lg] ? lg : Object.keys(envs[year]!)[0]!;
  return { year, lg: code, e: envs[year]![code]! };
}

const NINETEENTH = new Set(["NA", "AA", "UA", "PL"]);

/** Does a card belong in this league's pool? */
export function inPool(c: Card, s: LeagueSettings): boolean {
  // A dynasty's own players (D-163) are in by being in the save.
  if (c.dyn) return true;
  // A made-up league (D-166) has no real players at all.
  if (s.dynasty?.on && s.dynasty.world === "created") return false;
  // A real league (D-161) keeps everyone who played in it that season, whatever the pool's years, leagues and minimums, so its clubs are whole.
  if (s.real && s.real.mode !== "off" && c.year === s.real.year && c.stints.some(([, lg]) => lg === s.real.lg)) return true;
  const p = s.pool;
  if (c.year < p.yearFrom || c.year > p.yearTo) return false;
  const fam = leagueFamily(c.lg);
  const ok = fam === "negro" ? p.includeNegroLeagues : c.lg === "FL" ? p.includeFederal : NINETEENTH.has(c.lg) ? p.include19th : p.includeMlb;
  if (!ok) return false;
  if ((c.careerG162 ?? 0) < p.minCareerGames) return false;
  if (p.mode === "season" && (c.line?.ab ?? 0) < p.minSeasonAb && (c.ip ?? 0) < p.minSeasonIp) return false;
  if (p.excluded.includes(c.person)) return false;
  return true;
}

export const usageOf = (s: LeagueSettings, club?: Pick<ClubSave, "shape">) => (s.season.usageCap > 0 && s.season.games > 0 ? { cap: s.season.usageCap, games: s.season.games, rotation: club?.shape?.rotation ?? s.roster.rotation } : undefined);
export const curveOf = (s: LeagueSettings): [number, number, number] => [s.economy.curveA, s.economy.curveB, s.economy.curveC];

/**
 * The league's pool, priced by what each card is worth in this league's sim
 * (D-085/D-088/D-094): its environment, schedule, playing-time cap and size.
 */
export function leaguePool(cards: Card[], s: LeagueSettings, env: Environment, teams: TeamIndex, spread: SpreadTable): Pool {
  // Every card moves into this league's talent spread first (D-098): a 1920s or Negro Leagues edge in modern units.
  const moved = translateCards(cards.filter((c) => inPool(c, s)), spread, env.target);
  // "Babe Ruth 1927" tells you something in a league of every season. In the 1927 American League he is Babe Ruth (D-208).
  const own = s.real && s.real.mode !== "off" ? s.real.year : 0;
  const keep = own ? moved.map((c) => (c.year === own ? { ...c, native: true as const } : c)) : moved;
  if (s.economy.scale === "card") return new Pool(keep, teams);
  // A head-to-head series (fewer than 4 clubs) prices like a full league: the pool's depth doesn't shrink because only two clubs draft from it.
  const clubs = s.basics.teams < 4 ? 12 : s.basics.teams;
  const priced = repriceForSim(keep, env.ctx, { runsPerGame: env.rPerG, teams: clubs, curve: curveOf(s), usage: usageOf(s), priceList: s.economy.scale === "value" ? 2 : 1 });
  // The league's minimum salary is a floor on every price.
  for (const c of priced) if (c.salary < s.economy.minSalary) c.salary = s.economy.minSalary;
  return new Pool(priced, teams);
}

/**
 * How a club may split its roster (D-104). The lineup is fixed (9, or 8 with no
 * DH); the rest is the club's call within the league's rules: how many pitchers
 * (MLB: at most 13 of 26) and how many of them start. Every spot left over is
 * a bench spot for any hitter; no spot is reserved for a backup catcher.
 */
export interface ShapeRange { lineup: number; pitchers: [number, number]; rotation: [number, number] }

export function shapeRange(s: LeagueSettings): ShapeRange {
  const lineup = s.rules.dh ? 9 : 8;
  const hitters = Math.max(lineup, s.roster.minPositionPlayers);
  const most = Math.max(2, Math.min(s.roster.maxPitchers > 0 ? s.roster.maxPitchers : Infinity, s.roster.active - hitters));
  const least = Math.min(most, Math.max(s.roster.minPitchers, 4));
  return { lineup, pitchers: [least, most], rotation: [Math.min(3, most - 1), Math.min(6, most - 1)] };
}

/** The league's default split: as many pitchers as it allows, the rest on the bench. */
export function defaultShape(s: LeagueSettings): { pitchers: number; rotation: number } {
  const r = shapeRange(s);
  const pitchers = Math.min(r.pitchers[1], Math.max(r.pitchers[0], s.roster.active - Math.max(s.roster.minPositionPlayers, r.lineup + 4)));
  return { pitchers, rotation: Math.min(r.rotation[1], Math.max(r.rotation[0], s.roster.rotation)) };
}

const clamp = (x: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, Math.round(x)));

/** Roster shape: the bench, the rotation and the bullpen, for a club's chosen split (or the league default). */
export function rosterShape(s: LeagueSettings, club?: Pick<ClubSave, "shape">): { bench: number; rotation: number; bullpen: number } {
  const r = shapeRange(s), d = defaultShape(s);
  const pitchers = clamp(club?.shape?.pitchers ?? d.pitchers, r.pitchers);
  const rotation = Math.min(pitchers - 1, clamp(club?.shape?.rotation ?? d.rotation, r.rotation));
  return { bench: Math.max(0, s.roster.active - pitchers - r.lineup), rotation, bullpen: pitchers - rotation };
}

export function rosterRules(s: LeagueSettings, club?: Pick<ClubSave, "shape" | "capAdj" | "dead" | "capBonus" | "real">, opts: { backupC?: boolean } = {}): RosterRules {
  const shape = rosterShape(s, club);
  // What auto-fill may spend on salaries: the club's own cap (carry included) less trade cash and
  // dead money. It never goes over on purpose, soft cap or hard (D-138): the tax is a person's call.
  // A real club (D-161) has no cap: it plays the roster it had.
  const b = books(s, club ?? {}, []);
  return {
    dh: s.rules.dh, ...shape, backupC: opts.backupC ?? false, cap: club?.real ? REAL_CAP : Math.max(0, b.cap - b.cash - b.dead), minSalary: s.economy.minSalary,
    salaryCurve: curveOf(s), minPa: club?.real ? 0 : s.roster.minRealPa, minOuts: club?.real ? 0 : s.roster.minRealIp * 3, usage: usageOf(s, club),
  };
}

/** What a real club may "spend" (D-161): no cap in practice. */
export const REAL_CAP = 100000;

/** A club's roster spots. Without a club, the league's default split. */
export const slotsFor = (s: LeagueSettings, club?: Pick<ClubSave, "shape">): Slot[] => rosterSlots(rosterRules(s, club));

/** Can this card fill this slot? Bench spots take any hitter. */
export const fits = (c: Card, slot: Slot) => (slot.group === "bench" ? isHitter(c) : eligible(c, slot.pos) && winsAt(c, slot) !== null);

/**
 * Change a club's split. Pitchers stay pitchers and hitters stay hitters: the
 * rotation keeps its order (a starter cut from it leads the bullpen), and a
 * change that leaves no spot for someone already signed is refused with who
 * to release.
 */
export function reshape(club: ClubSave, s: LeagueSettings, pool: Pool, shape: { pitchers: number; rotation: number }): { club: ClubSave } | { error: string } {
  const next = { ...club, shape };
  const before = slotsFor(s, club), after = slotsFor(s, next);
  const ids = (grp: string[]) => before.filter((x) => grp.includes(x.group)).map((x) => club.slots[x.id]).filter((id): id is string => !!id && pool.byId.has(id));
  const rot = before.filter((x) => x.group === "rotation").map((x) => club.slots[x.id]);
  const pen = ids(["closer", "bullpen"]), bench = ids(["bench"]);
  const rotSlots = after.filter((x) => x.group === "rotation"), penSlots = after.filter((x) => x.group === "closer" || x.group === "bullpen"), benchSlots = after.filter((x) => x.group === "bench");
  const name = (id: string) => pool.byId.get(id)!.name;
  const rotKeep = rot.slice(0, rotSlots.length);
  const penAll = [...rot.slice(rotSlots.length).filter((id): id is string => !!id && pool.byId.has(id)), ...pen];
  if (penAll.length > penSlots.length) {
    const over = penAll.length - penSlots.length;
    return { error: `That leaves ${penSlots.length} bullpen spot${penSlots.length === 1 ? "" : "s"} for ${penAll.length} relievers. Release ${over} first (${penAll.slice(-over).map(name).join(", ")}).` };
  }
  if (bench.length > benchSlots.length) {
    const over = bench.length - benchSlots.length;
    return { error: `That leaves ${benchSlots.length} bench spot${benchSlots.length === 1 ? "" : "s"} for ${bench.length} bench players. Release ${over} first (${bench.slice(-over).map(name).join(", ")}).` };
  }
  const slots: Record<string, string> = {};
  for (const x of after.filter((x) => x.group === "lineup")) if (club.slots[x.id]) slots[x.id] = club.slots[x.id]!;
  rotSlots.forEach((x, i) => { const id = rotKeep[i]; if (id) slots[x.id] = id; });
  penSlots.forEach((x, i) => { const id = penAll[i]; if (id) slots[x.id] = id; });
  benchSlots.forEach((x, i) => { const id = bench[i]; if (id) slots[x.id] = id; });
  return { club: { ...next, slots } };
}

export interface Check {
  ok: boolean;
  label: string;
  detail: string;
  /** Blocks the season from starting. */
  hard: boolean;
  /** What kind of check it is, and how far short (for a hard one that fails): a move may not make a club worse off on any of them (D-191). */
  key?: "roster" | "payroll" | "floor" | "pa" | "ip" | "hitters" | "pitchers" | "cover" | "twice" | "clash";
  by?: number;
}

/** Once the season is on, the real playing-time minimums ease to this share (D-191): they are there to build a whole club, not to stop trades. */
export const IN_SEASON_VOLUME = 0.9;

export function clubCards(club: ClubSave, pool: Pool): Card[] {
  return Object.values(club.slots).map((id) => pool.byId.get(id)).filter((c): c is Card => !!c);
}

export const payroll = (cards: Card[]) => Math.round(cards.reduce((t, c) => t + c.salary, 0) * 100) / 100;

/** A card's year: "1927" for a real season (in full: '90 is two different years in this game, D-207); "age 30" for a dynasty's own player (D-163), who has none; nothing where everybody is from the league's own season (D-208). */
export const yearTag = (c: Pick<Card, "year" | "age" | "dyn" | "native">) => (c.dyn ? `age ${c.age ?? "?"}` : c.native ? "" : String(c.year));
/** "Babe Ruth 1927", "Babe Ruth (30)" in a dynasty, "Babe Ruth" in the 1927 American League. */
export const cardLabel = (c: Pick<Card, "name" | "year" | "age" | "dyn" | "native">) => (c.dyn ? `${c.name} (${c.age ?? "?"})` : c.native ? c.name : `${c.name} ${c.year}`);
/** "1927", or "season 3, age 30" in a dynasty. */
export const yearLong = (c: Pick<Card, "year" | "age" | "dyn">) => (c.dyn ? `season ${c.dyn.season}, age ${c.age ?? "?"}` : String(c.year));

/** The person a card id belongs to: "ruthba01-1927", a dynasty's grown "ruthba01~3", a generated "gen3-7~3" (D-163). */
export const personOf = (cardId: string) => { const t = cardId.indexOf("~"); return t >= 0 ? cardId.slice(0, t) : cardId.slice(0, cardId.lastIndexOf("-")); };

/** People on other clubs, rosters and reserves (for one-club-per-player leagues). */
export function takenElsewhere(save: LeagueSave, clubIdx: number): Set<string> {
  const out = new Set<string>();
  if (save.settings.pool.duplicates !== "perLeague") return out;
  save.clubs.forEach((c, i) => {
    if (i === clubIdx) return;
    for (const id of [...Object.values(c.slots), ...(c.farm ?? [])]) out.add(personOf(id));
  });
  // A dynasty's retired players (D-165) are gone for good.
  for (const p of save.dyn?.gone ?? []) out.add(p);
  for (const p of inRookieDraft(save)) out.add(p);
  return out;
}

/** The prospects still to be picked while a rookie draft is open (D-166): nobody signs them before the draft. */
export function inRookieDraft(save: Pick<LeagueSave, "dyn">): string[] {
  const dr = save.dyn?.draft;
  if (!dr || dr.picks.length >= dr.order.length) return [];
  const picked = new Set(dr.picks.filter((x): x is string => !!x));
  return dr.class.filter((id) => !picked.has(id)).map(personOf);
}

/**
 * Who a real club may sign (D-161, D-165): its own players that season; in a
 * dynasty from the second season on, anyone who played in its league that
 * season, and the league's undrafted prospects.
 */
export function realPool(save: Pick<LeagueSave, "settings" | "seasonNo">, real: { year: number; id: string; lg: string }): (c: Card) => boolean {
  if (save.settings.dynasty?.on && (save.seasonNo ?? 1) > 1) return (c) => !!c.dyn?.gen || (c.year === real.year && c.stints.some(([, lg]) => lg === real.lg));
  return (c) => c.year === real.year && c.stints.some(([t]) => t === real.id);
}

/** Everything a legal club needs, each with a pass/fail and a plain fix. */
export function legality(save: LeagueSave, clubIdx: number, pool: Pool): Check[] {
  const s = save.settings;
  const club = save.clubs[clubIdx]!;
  const slots = slotsFor(s, club);
  const cards = clubCards(club, pool);
  const out: Check[] = [];
  const filled = slots.filter((sl) => club.slots[sl.id] && pool.byId.has(club.slots[sl.id]!)).length;
  out.push({ key: "roster", by: slots.length - filled, ok: filled === slots.length, hard: true, label: `Roster ${filled}/${slots.length}`, detail: filled === slots.length ? "Every spot is filled." : `${slots.length - filled} open spot${slots.length - filled === 1 ? "" : "s"}. Fill them yourself or let auto-fill finish the club.` });
  // Cash sent or received in trades and dead money count against the cap (D-114, D-138).
  const b = books(s, club, cards);
  // A real club (D-161) is the roster it had: no cap, and its shape is history's, so only an open spot stops Opening Day.
  if (club.real) {
    out.push({ ok: true, hard: false, label: `Real ${club.real.year} roster`, detail: `The ${club.real.year} club's own players: no cap, and no playing-time minimums.` });
    if (!club.human) return out;
  }
  const capOk = b.payroll <= b.ceiling + 1e-9;
  const m = (x: number) => `$${x.toFixed(1)}M`;
  const capDetail = !capOk
    ? (s.economy.capType === "soft" ? `${m(b.payroll - b.ceiling)} past the ${m(b.ceiling)} apron, the most any payroll may be. Swap a star for a bargain.` : `${m(b.payroll - b.cap)} over the cap. Swap a star for a bargain.`)
    : b.room >= 0 ? `${m(b.room)} left.` : `${m(-b.room)} over the cap: ${m(b.tax)} of luxury tax comes off next season's cap, and you can sign only minimum-salary players while over.`;
  if (!club.real) out.push({ key: "payroll", by: b.payroll - b.ceiling, ok: capOk, hard: true, label: `Payroll ${m(b.payroll)} of ${m(b.cap)}`, detail: capDetail });
  if (b.floor > 0 && !club.real) {
    const ok = b.payroll >= b.floor - 1e-9;
    // Binding on people's clubs; CPU clubs spend to the cap anyway and never hold up Opening Day.
    out.push({ key: "floor", by: b.floor - b.payroll, ok, hard: club.human, label: `Floor ${m(b.floor)}`, detail: ok ? "Spending clears the payroll floor." : `${m(b.floor - b.payroll)} under the payroll floor. Upgrade a spot: a better player costs more.` });
  }
  const ease = save.phase === "build" ? 1 : IN_SEASON_VOLUME;
  if (s.roster.minRealPa > 0 && !club.real) {
    const pa = Math.round(cards.filter(isHitter).reduce((t, c) => t + pacePa(c), 0)), need = Math.round(s.roster.minRealPa * ease);
    out.push({ key: "pa", by: need - pa, ok: pa >= need, hard: true, label: `Real PA ${pa.toLocaleString("en-US")} / ${need.toLocaleString("en-US")}`, detail: pa >= need ? "Enough real playing time to cover the season." : "Add everyday players: the hitters' real seasons don't add up to a full season yet." });
  }
  if (s.roster.minRealIp > 0 && !club.real) {
    const ip = Math.round(cards.filter(isPitcher).reduce((t, c) => t + paceOuts(c), 0) / 3), need = Math.round(s.roster.minRealIp * ease);
    out.push({ key: "ip", by: need - ip, ok: ip >= need, hard: true, label: `Real IP ${ip.toLocaleString("en-US")} / ${need.toLocaleString("en-US")}`, detail: ip >= need ? "Enough real innings to cover the season." : "Add workhorses: the staff's real innings don't cover a season yet." });
  }
  // Whoever can fill a pitcher's spot is a pitcher (D-199); a two-way season counts as both.
  const hitters = cards.filter(isHitter).length, pitchers = cards.filter(isPitcher).length;
  out.push({ key: "hitters", by: s.roster.minPositionPlayers - hitters, ok: hitters >= s.roster.minPositionPlayers, hard: true, label: `Hitters ${hitters} / ${s.roster.minPositionPlayers}+`, detail: hitters >= s.roster.minPositionPlayers ? "Enough position players." : "Carry more position players." });
  out.push({ key: "pitchers", by: s.roster.minPitchers - pitchers, ok: pitchers >= s.roster.minPitchers, hard: true, label: `Pitchers ${pitchers} / ${s.roster.minPitchers}+`, detail: pitchers >= s.roster.minPitchers ? "Enough pitchers." : "Carry more pitchers." });
  if (s.roster.coverPositions) {
    // Who can play a position is what the sim plays by: real games there, or a move down the defensive spectrum (a shortstop at second or third, a center fielder in a corner).
    const missing = (["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"] as const).filter((p) => !cards.some((c) => isHitter(c) && fieldPositions(c).includes(p)));
    out.push({ key: "cover", by: missing.length, ok: !missing.length, hard: true, label: "Every position covered", detail: missing.length ? `Nobody can play ${missing.join(", ")}.` : "Someone can play each of the eight positions." });
  }
  if (s.rules.fatigue) {
    const catchers = cards.filter((c) => isHitter(c) && fieldPositions(c).includes("C"));
    if (catchers.length === 1) out.push({ ok: false, hard: false, label: "No backup catcher", detail: `${catchers[0]!.name} rests about one game in seven, and someone else catches out of position that day. Your call.` });
  }
  const people = new Map<string, number>();
  for (const c of cards) people.set(c.person, (people.get(c.person) ?? 0) + 1);
  const twice = [...people].filter(([, n]) => n > 1).map(([p]) => cards.find((c) => c.person === p)!.name);
  if (s.pool.duplicates !== "allowed") out.push({ key: "twice", by: twice.length, ok: !twice.length, hard: true, label: "One season per player", detail: twice.length ? `${twice.join(", ")} appear${twice.length === 1 ? "s" : ""} twice. Keep one season.` : "No player twice." });
  const taken = takenElsewhere(save, clubIdx);
  const clash = cards.filter((c) => taken.has(c.person));
  if (clash.length) out.push({ key: "clash", by: clash.length, ok: false, hard: true, label: "Players on other clubs", detail: `${clash.map((c) => c.name).join(", ")} already play for another club in this one-club-per-player league.` });
  const rot = slots.filter((sl) => sl.group === "rotation").map((sl) => club.slots[sl.id]).map((id) => (id ? pool.byId.get(id) : undefined));
  const notStarters = rot.filter((c) => c && !isStarter(c)).map((c) => c!.name);
  if (notStarters.length) out.push({ ok: false, hard: false, label: "Relievers in the rotation", detail: `${notStarters.join(", ")} ${notStarters.length === 1 ? "was a reliever" : "were relievers"}: expect short starts.` });
  return out;
}

export const isLegal = (save: LeagueSave, clubIdx: number, pool: Pool) => legality(save, clubIdx, pool).every((c) => c.ok || !c.hard);
