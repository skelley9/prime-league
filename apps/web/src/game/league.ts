/**
 * The league's life cycle on one device: create, let the CPU build its clubs,
 * build yours in the open draft, play the season a day or a week at a time,
 * then the playoffs. Pure functions over a LeagueSave (copy in, copy out), so
 * the same code can later run on the league server.
 */
import { featsOf } from "./almanac.js";
import { starDay } from "./allstar.js";
import { firstsOfDay } from "./rookies.js";
import { dayNews, postNews } from "./wire.js";
import { divOf, seasonDivisions, theDiv } from "./rivals.js";
import { autoFill, clubShare, eligible, FIELD_POSITIONS, isHitter, isPitcher, isStarter, leagueFamily, pacePa, paceOuts, regulars, STYLES, styleById, type Card, type Filters, type Pool, type RosterRules, type StylePick, type TeamIndex, type TeamSeason } from "@prime/draft";
import { Rng, type GameResult } from "@prime/engine";
import { leagueName, suggestClubNames, type LeagueSettings } from "@prime/league";
import type { RealPark } from "@prime/parks";
import { between, calibrate, cardIdOf, clubCards as scope, cpuDepth, createSeason, injuryWords, isComplete, simDays, table, type DepthChart, type GameSummary, type ManagerPlan, type SeasonClub, type SeasonState, type TableRow } from "@prime/season";
import { PENNANTS, SAVE_VERSION, whose, type ClubSave, type LeagueSave, type NewsItem, type ParkChoice, type Place, type Postseason, type SeriesState } from "./model.js";
import { enginePark, parkOfClub } from "./parks.js";
import { clubCards, defaultShape, environment, legality, personOf, rosterRules, rosterShape, shapeRange, slotsFor, takenElsewhere, cardLabel, inRookieDraft, isLegal, REAL_CAP } from "./rules.js";
import { books } from "./money.js";
import type { GameData } from "../data/load.js";
import { deadlineDay, fillOpenSpots, settle } from "./moves.js";
import { growInSeason } from "./dynasty.js";
import { formCard } from "./form.js";
import { applyReal, findLeague, mainClubs, realFilter, realMode, realTargets, seatReal } from "./real.js";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function abbr(name: string): string {
  const words = name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean);
  if (words.length >= 3) return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
  if (words.length === 2) return (words[0]!.slice(0, 2) + words[1]![0]).toUpperCase();
  return (words[0] ?? "CLB").slice(0, 3).toUpperCase();
}

/** Real parks a club can be handed: major-league parks with a few hundred games, in a seeded order. */
export function parkDeck(catalog: RealPark[], seed: string): RealPark[] {
  const good = catalog.filter((p) => p.league === "mlb" && p.games >= 400 && p.to >= 1950);
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return good.map((p, i) => ({ p, k: ((i + 1) * 2654435761 + h) >>> 0 })).sort((a, b) => a.k - b.k).map((x) => x.p);
}

export interface NewLeagueArgs {
  settings: LeagueSettings;
  presetId: string;
  /** People on this device, each with a club. */
  people: { manager: string; club: string; home?: Place; park?: ParkChoice; color?: number }[];
  data: GameData;
  seed?: string;
}

/** CPU styles in a seeded order, so every league gets a mix. */
export const CPU_STYLES = ["balanced", "stars", "depth", "power", "obp", "speed", "ace", "pen", "contact", "control", "lefty", "gas"];

export function newLeague(a: NewLeagueArgs): LeagueSave {
  if (realMode(a.settings) !== "off") return newRealLeague(a);
  const seed = a.seed ?? uid();
  const s = a.settings;
  const n = s.basics.teams;
  const humans = a.people.slice(0, n);
  const names = suggestClubNames(seed, n + 4, humans.map((h) => h.club)).filter((x) => !humans.some((h) => h.club === x));
  const deck = parkDeck(a.data.parks, seed);
  const park = (i: number): ParkChoice => {
    if (s.parks.home === "neutral") return { kind: "neutral" };
    const p = deck[i % Math.max(1, deck.length)];
    return p ? { kind: "real", key: p.key, name: p.name } : { kind: "neutral" };
  };
  const styles = STYLES.map((x) => x.id);
  // A person's chosen pennant color is theirs; the other clubs take the rest in order.
  const chosen = new Set(humans.map((h) => h.color).filter((c): c is number => c !== undefined));
  const free = PENNANTS.map((_, i) => i).filter((i) => !chosen.has(i));
  const clubs: ClubSave[] = Array.from({ length: n }, (_, i) => {
    const h = humans[i];
    const color = h?.color ?? free[i % Math.max(1, free.length)] ?? i % PENNANTS.length;
    const style = CPU_STYLES.filter((x) => styles.includes(x))[i % CPU_STYLES.length] ?? "balanced";
    const name = h?.club ?? names[i - humans.length] ?? `Club ${i + 1}`;
    return {
      id: `c${i}`, name, abbr: abbr(name), human: !!h, manager: h?.manager ?? `CPU · ${styleById(style).name}`, style, color,
      park: h?.park ?? park(i), ...(h?.home ? { home: h.home } : {}), slots: {}, orderStyle: "modern", tactics: { hook: 1, steal: 1, bunt: 0.02 },
    };
  });
  const now = Date.now();
  return {
    v: SAVE_VERSION, id: uid(), name: s.basics.name || "My League", presetId: a.presetId, settings: s, dataset: a.data.meta.dataset, seed,
    created: now, updated: now, clubs, phase: "build", seasonNo: 1, history: [], active: Math.max(0, clubs.findIndex((c) => c.human)), news: [
      { day: 0, kind: "league", clubs: [], text: `${s.basics.name || "The league"} is founded: ${n} clubs, ${s.season.games} games, a $${s.economy.cap}M cap.` },
    ],
  };
}

/**
 * A real league (D-161): the clubs of one real league-season, in the order
 * they finished. The person's club takes one club's place (Real Season), its
 * park included until they pick another, or is that club (Manager). Real
 * club-seasons play in their real parks.
 */
function newRealLeague(a: NewLeagueArgs): LeagueSave {
  const seed = a.seed ?? uid();
  // Sized to its season when it was picked (a blank club means it never was); what the person changed since stays.
  const s = a.settings.real?.team ? seatReal(a.settings, a.data.teams) : applyReal(a.settings, a.data.teams);
  const mode = realMode(s);
  const l = findLeague(a.data.teams, s.real!.year, s.real!.lg);
  if (!l) throw new Error(`No playable ${s.real!.year} ${s.real!.lg} in the record book.`);
  // One club per person (D-171): the first person's, then each next person's; the rest are CPU clubs (or none).
  const targets = realTargets(l, mode, s.real!);
  const target = targets[0]!;
  const parkOf = (t: TeamSeason): ParkChoice => (s.parks.home === "neutral" ? { kind: "neutral" } : parkOfClub(t, a.data.parks));
  const clubs: ClubSave[] = l.teams.map((t, i) => {
    const who = targets.findIndex((x) => x.id === t.id);
    const mine = who >= 0;
    const h = mine ? a.people[who] : undefined;
    const real = { year: t.year, id: t.id, lg: t.lg, w: t.w, l: t.l, ...(t.mgr ? { mgr: t.mgr } : {}) };
    const base = { id: `c${i}`, color: (h?.color !== undefined && mine) ? h.color : i % PENNANTS.length, slots: {}, orderStyle: "modern" as const, tactics: { hook: 1, steal: 1, bunt: 0.02 } };
    const manager = h?.manager || `Manager ${who + 1}`;
    if (mine && mode === "join") {
      const name = h?.club || (who ? `Club ${who + 1}` : "My Club");
      return { ...base, name, abbr: abbr(name), human: true, manager, style: "balanced", park: h?.park ?? parkOf(t), ...(h?.home ? { home: h.home } : {}) };
    }
    return { ...base, name: t.name, abbr: (t.br ?? t.id).slice(0, 4), human: mine, manager: mine ? manager : `CPU · the ${t.year} roster`, style: "balanced", park: parkOf(t), real, orderStyle: "real" as const };
  });
  const now = Date.now();
  const what = targets.length > 1
    ? (mode === "join" ? `${targets.length} drafted clubs take the places of the ${targets.map((t) => t.name).join(", the ")}` : `${targets.length} people run the ${targets.map((t) => t.name).join(", the ")}`)
    : mode === "join" ? `${clubs.find((c) => c.human)?.name ?? "Your club"} takes the place of the ${target.name} (${target.w ?? "?"}-${target.l ?? "?"} that year)` : `you run the ${target.name}, who went ${target.w ?? "?"}-${target.l ?? "?"}`;
  return {
    v: SAVE_VERSION, id: uid(), name: s.basics.name || `${l.year} ${leagueName(l.lg)}`, presetId: a.presetId, settings: s, dataset: a.data.meta.dataset, seed,
    created: now, updated: now, clubs, phase: "build", seasonNo: 1, history: [], active: Math.max(0, clubs.findIndex((c) => c.human)), news: [
      { day: 0, kind: "league", clubs: [], text: `The ${l.year} ${leagueName(l.lg)}, replayed: ${l.teams.length} clubs, ${s.season.games} games, and ${what}.` },
    ],
  };
}

/** Auto-fill options for a real club: its own players only, best first, each player on the club he played most for. */
function realFill(save: LeagueSave, idx: number, pool: Pool): { filters: Filters; exclude: Set<string>; wildness: number; styles: StylePick[]; replacement: true; replacementFilters: Filters; /** The players are the club's own. */ own?: true } | null {
  const r = save.clubs[idx]?.real;
  if (!r) return null;
  // A spot its own players can't fill goes to a minimum-salary replacement from its own era (D-168).
  const replacementFilters: Filters = { family: [leagueFamily(r.lg)], yearMin: r.year - 5, yearMax: r.year + 5 };
  // A dynasty's real club (D-165) signs from the whole league after the first season: its own players are aging or gone.
  if (save.settings.dynasty?.on && (save.seasonNo ?? 1) > 1) return { filters: { leagues: [r.lg], yearMin: r.year, yearMax: r.year, gen: true }, exclude: new Set(), wildness: 0, styles: [{ id: "balanced" }], replacement: true, replacementFilters };
  const ids = new Set(save.clubs.map((c) => c.real?.id).filter((x): x is string => !!x));
  const main = mainClubs(pool.cards, r.year, ids);
  const exclude = new Set<string>();
  for (const [person, team] of main) if (team !== r.id) exclude.add(person);
  return { filters: realFilter(r.year, r.id), exclude, wildness: 0, styles: [{ id: "balanced" }], replacement: true, replacementFilters, own: true };
}

/** A real club's own players: one card each, and nobody who played more for another of the league's clubs. */
const ownCards = (club: ClubSave, pool: Pool, exclude: Set<string>): Card[] =>
  pool.cards.filter((c) => c.year === club.real!.year && c.stints.some(([t]) => t === club.real!.id) && !exclude.has(c.person));

/**
 * A real club's roster split (D-161): as many pitchers as it really carried,
 * within the league's limits, so the fewest spots go to replacements.
 */
function realShape(s: LeagueSettings, club: ClubSave, pool: Pool, exclude: Set<string>): { pitchers: number; rotation: number } {
  const r = club.real!, own = ownCards(club, pool, exclude);
  const P = own.filter((c) => isPitcher(c) && (c.pos === "P" || c.twoWay)).length, H = own.filter(isHitter).length;
  const range = shapeRange(s), d = defaultShape(s), total = s.roster.active;
  let best = d.pitchers, miss = Infinity;
  for (let p = range.pitchers[0]; p <= range.pitchers[1]; p++) {
    const m = Math.max(0, p - P) + Math.max(0, total - p - H);
    if (m < miss || (m === miss && Math.abs(p - d.pitchers) < Math.abs(best - d.pitchers))) { best = p; miss = m; }
  }
  // Before the mound moved back in 1893 two or three men did all the pitching (D-208). Later clubs' starts come out nearest to the
  // real ones with the league's usual rotation, whatever their own was: measured on thirteen leagues.
  const starts = own.map((c) => (c.pline?.gs ?? 0) * clubShare(c, r.id)), all = starts.reduce((a, b) => a + b, 0);
  const turns = r.year < 1893 ? Math.max(range.rotation[0], starts.filter((x) => x > all / 9).length) : d.rotation;
  return { pitchers: best, rotation: Math.min(turns, d.rotation, best - 1, range.rotation[1]) };
}

/** Every person on another club's roster or reserve. */
function personsElsewhere(save: LeagueSave, idx: number): Set<string> {
  const out = new Set<string>();
  save.clubs.forEach((c, i) => { if (i !== idx) for (const id of [...Object.values(c.slots), ...(c.farm ?? [])]) out.add(personOf(id)); });
  // A dynasty's retired players (D-165) are gone for good.
  for (const p of save.dyn?.gone ?? []) out.add(p);
  for (const p of inRookieDraft(save)) out.add(p);
  // A club's own reserves aren't drafted again onto its roster.
  for (const id of save.clubs[idx]?.farm ?? []) out.add(personOf(id));
  return out;
}

/** Fill a club's open slots (all of them, or `fill`) in a style. Returns the new club and auto-fill's notes. */
export function fillClub(save: LeagueSave, idx: number, pool: Pool, teams: TeamIndex, opts: { styles?: StylePick[]; wildness?: number; fill?: string[]; filters?: Filters; seed?: string; holdBack?: number; exclude?: Set<string>; replacement?: boolean; replacementFilters?: Filters; share?: boolean; overCap?: boolean } = {}): { club: ClubSave; notes: string[] } {
  let club = save.clubs[idx]!;
  // A real club (D-161) only ever fills from its own real roster, in its real shape.
  const rf = realFill(save, idx, pool);
  if (rf) {
    opts = { ...opts, ...rf, exclude: new Set([...rf.exclude, ...(opts.exclude ?? [])]) };
    if (!club.shape) {
      club = { ...club, shape: realShape(save.settings, club, pool, rf.exclude) };
      // So few pitch on short rest, as they did.
      if (rf.own && club.shape!.rotation < 5 && club.real!.year < 1893 && !club.plan?.starterRest) club = { ...club, plan: { ...club.plan, starterRest: 3 } };
      save = { ...save, clubs: save.clubs.map((c, i) => (i === idx ? club : c)) };
      opts = { ...opts, fill: undefined }; // the spots asked for were the old shape's
    }
    // An empty one takes the field as it did that year (D-208); auto-fill finds somebody for what is left.
    if (rf.own && !Object.keys(club.slots).length) {
      const men = regulars(ownCards(club, pool, opts.exclude!), club.real!.id, { dh: save.settings.rules.dh, ...rosterShape(save.settings, club) });
      club = { ...club, slots: Object.fromEntries(Object.entries(men).map(([slot, c]) => [slot, c.id])) };
      save = { ...save, clubs: save.clubs.map((c, i) => (i === idx ? club : c)) };
    }
  }
  const locked: Record<string, Card> = {};
  for (const [slot, id] of Object.entries(club.slots)) { const c = pool.byId.get(id); if (c) locked[slot] = c; }
  // A CPU club never carries a player another club already has, even where rivals may share
  // (D-122): otherwise every CPU club takes the same best values and the award races are five Pedro '99s. `share` lets it.
  const taken = club.human || opts.share ? takenElsewhere(save, idx) : personsElsewhere(save, idx);
  for (const p of opts.exclude ?? []) taken.add(p);
  // Nor a player from its own reserve (D-166): he is called up, not signed twice.
  for (const id of club.farm ?? []) taken.add(personOf(id));
  // Auto-fill suggests a backup catcher only when the bench has none (D-104).
  const benchC = Object.entries(club.slots).some(([k, id]) => k.startsWith("BN") && pool.byId.get(id)?.posG.C);
  const base = fillable(held(rosterRules(save.settings, club, { backupC: !benchC }), opts.holdBack ?? 0), save.settings), rules = opts.overCap ? { ...base, fillOverCap: true } : base;
  const r = autoFill({
    pool, teams, rules, locked, fill: opts.fill, taken, styles: opts.styles ?? [{ id: club.style }],
    wildness: opts.wildness ?? 0.35, seed: opts.seed ?? `${save.seed}:${club.id}:${Object.keys(club.slots).length}`, filters: opts.filters, replacementOutside: opts.replacement, replacementFilters: opts.replacementFilters,
  });
  const slots = { ...club.slots };
  for (const p of r.picks) slots[p.slot.id] = p.card.id;
  return { club: { ...club, slots }, notes: r.notes };
}

const held = (r: RosterRules, by: number): RosterRules => (by > 0 ? { ...r, cap: Math.max(0, r.cap - by) } : r);

/**
 * Auto-fill never goes over a cap on purpose (D-138), but under a soft cap a
 * club already at or over it can still fill its open spots with the cheapest
 * players available, the least tax it can owe (D-166, D-168): players grow and
 * are priced again each dynasty season, and a carried roster can land a few
 * million over. In a made-up league nobody may be left at the minimum salary.
 */
function fillable(r: RosterRules, s: LeagueSettings): RosterRules {
  return s.economy.capType === "soft" && r.cap < REAL_CAP ? { ...r, fillOverCap: true } : r;
}

/**
 * Auto-fill with one style for the hitters and another for the pitchers
 * (D-151). With both sides open, `batShare` of the money left goes to the
 * hitters' pass (the pitchers get the rest, plus anything the hitters leave
 * unspent); otherwise each side gets all of it.
 */
export function fillSplit(save: LeagueSave, idx: number, pool: Pool, teams: TeamIndex, o: { fill: string[]; bat: string; pit: string; batShare?: number; wildness?: number; filters?: Filters; seed: string }): { club: ClubSave; notes: string[] } {
  const club = save.clubs[idx]!;
  const slots = slotsFor(save.settings, club);
  const group = new Map(slots.map((x) => [x.id, x.group]));
  const bat = o.fill.filter((id) => group.get(id) === "lineup" || group.get(id) === "bench");
  const pit = o.fill.filter((id) => !bat.includes(id));
  const notes: string[] = [];
  let cur = save;
  if (bat.length) {
    let holdBack = 0;
    if (pit.length && o.batShare !== undefined) {
      const rules = rosterRules(save.settings, club);
      const spent = Object.values(club.slots).reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0);
      const left = Math.max(0, rules.cap - spent);
      holdBack = Math.max(0, (1 - o.batShare) * left - pit.length * rules.minSalary);
    }
    const r = fillClub(cur, idx, pool, teams, { styles: [{ id: o.bat }], wildness: o.wildness, fill: bat, filters: o.filters, seed: `${o.seed}:bat`, holdBack });
    cur = updateClub(cur, idx, { slots: r.club.slots });
    // A pass only answers for its own side: the hitters can't add real outs.
    notes.push(...r.notes.filter((n) => !n.startsWith("Kept $") && !n.includes("real outs")));
  }
  if (pit.length) {
    const r = fillClub(cur, idx, pool, teams, { styles: [{ id: o.pit }], wildness: o.wildness, fill: pit, filters: o.filters, seed: `${o.seed}:pit` });
    cur = updateClub(cur, idx, { slots: r.club.slots });
    notes.push(...r.notes.filter((n) => !n.startsWith("Kept $") && !n.includes("real PA")));
  }
  return { club: cur.clubs[idx]!, notes: [...new Set(notes)] };
}

/**
 * What a CPU club leaves unspent in a made-up league (D-166). Its pool's money
 * is finite, unlike a league drawn from history: CPU clubs that spend to the
 * cap would take every star and leave the last club unable to reach the
 * payroll floor. So a CPU club spends no more than its share of what the
 * league's best players (one roster per club) cost, never so little that it
 * can't fill its open spots.
 */
function cpuHoldBack(save: LeagueSave, i: number, pool: Pool, open: number): number {
  const s = save.settings;
  if (!s.dynasty?.on || s.dynasty.world !== "created") return 0;
  const clubs = Math.max(1, s.basics.teams);
  const share = pool.cards.map((c) => c.salary).sort((a, b) => b - a).slice(0, clubs * s.roster.active).reduce((t, x) => t + x, 0) / clubs;
  const pay = Object.values(save.clubs[i]!.slots).reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0);
  return Math.max(0, Math.min(s.economy.cap - share, s.economy.cap - pay - 2 * open * s.economy.minSalary));
}

/**
 * A CPU club gets under the cap before it fills (D-168): it lets go of the
 * least value per dollar until it has room to fill every open spot at about
 * twice the minimum salary. Players are priced again each dynasty season, and
 * cash in a trade counts for that season only, so a carried roster can start
 * a season over the cap. A real club has no cap.
 */
export function cpuTrim(save: LeagueSave, i: number, pool: Pool): LeagueSave {
  const club = save.clubs[i];
  if (!club || (club.human && !club.real) || club.real) return save;
  const slots = slotsFor(save.settings, club);
  let c = club;
  const open = () => slots.length - Object.values(c.slots).filter((id) => pool.byId.has(id)).length;
  for (let k = 0; k < 30 && books(save.settings, c, clubCards(c, pool)).room < 2 * open() * save.settings.economy.minSalary; k++) {
    const cut = Object.entries(c.slots).map(([sl, id]) => ({ sl, p: pool.byId.get(id) })).filter((x) => x.p)
      .sort((x, y) => x.p!.war / Math.max(0.5, x.p!.salary) - y.p!.war / Math.max(0.5, y.p!.salary))[0];
    if (!cut) break;
    const { [cut.sl]: _x, ...rest } = c.slots;
    c = { ...c, slots: rest, ready: undefined };
  }
  return c === club ? save : { ...save, clubs: save.clubs.map((x, j) => (j === i ? c : x)) };
}

/**
 * One CPU club, ready to play. It signs nobody another club has (D-122); when a narrow pool runs dry before the roster
 * is full it signs again, sharing players, where the league lets clubs do that. If the rules refuse the roster all the
 * same, a few real innings short say, it lets go of whoever it loses least by and signs others. The last club of a thin
 * pool, with nobody left it can pay, takes the cheapest there are and goes over the cap: it can't be mended by hand,
 * and a season with a full club beats no season (D-199).
 */
function cpuClub(save: LeagueSave, i: number, pool: Pool, teams: TeamIndex): LeagueSave {
  const had = cpuTrim(save, i, pool), fill = openSpots(had, i);
  let out = had;
  for (const share of had.settings.pool.duplicates === "perLeague" ? [false] : [false, true]) {
    if (!openSpots(out, i).length) break;
    const { club } = fillClub(had, i, pool, teams, { fill, share, wildness: cpuWildness(had), holdBack: cpuHoldBack(had, i, pool, fill.length) });
    out = { ...had, clubs: had.clubs.map((c, j) => (j === i ? club : c)) };
  }
  if (out.clubs[i]!.real || isLegal(out, i, pool)) return out;
  const mended = finishClub(out, i, pool, teams, 6).save;
  if (isLegal(mended, i, pool)) return mended;
  const left = openSpots(out, i);
  if (!left.length) return out;
  const { club } = fillClub(out, i, pool, teams, { fill: left, share: true, overCap: true });
  return { ...out, clubs: out.clubs.map((c, j) => (j === i ? club : c)) };
}

const openSpots = (s: LeagueSave, i: number) => slotsFor(s.settings, s.clubs[i]!).filter((x) => !s.clubs[i]!.slots[x.id]).map((x) => x.id);

/** The clubs the CPU has work to do on: its own, and a person's real club before it has a roster (D-161). */
const cpuWork = (s: LeagueSave, pool: Pool) => s.clubs.flatMap((c, i) => ((c.human ? !!c.real : true) && (openSpots(s, i).length || (!c.real && !isLegal(s, i, pool))) ? [i] : []));

/** CPU clubs build their rosters. In a one-club-per-player league they draft in turn, so nobody gets everyone. */
export function cpuBuild(save: LeagueSave, pool: Pool, teams: TeamIndex): LeagueSave {
  return touch(cpuWork(save, pool).reduce((out, i) => cpuClub(out, i, pool, teams), save));
}

/** cpuBuild a club at a time, yielding to the screen between clubs. */
export async function cpuBuildAsync(save: LeagueSave, pool: Pool, teams: TeamIndex, onClub?: (done: number, total: number) => void): Promise<LeagueSave> {
  let out = save;
  const work = cpuWork(save, pool);
  for (const [k, i] of work.entries()) {
    onClub?.(k, work.length);
    await new Promise((r) => setTimeout(r, 0));
    out = cpuClub(out, i, pool, teams);
  }
  return touch(out);
}

/**
 * Where a player can be on one club only, people pick first and the CPU clubs draft on Opening Day (D-199): built when
 * the league is made, they'd have the best bargains before anyone had a look. Real clubs have their own players.
 */
export const cpuDraftsLast = (s: LeagueSettings) => s.pool.duplicates === "perLeague" && realMode(s) === "off";

const cpuWildness = (s: LeagueSave) => (s.settings.basics.cpuDifficulty === "rookie" ? 0.8 : s.settings.basics.cpuDifficulty === "hof" ? 0.15 : 0.35);

/**
 * A club whose manager isn't there to finish it when the season starts (D-193).
 * Open spots are filled in the club's own style. If the rules still refuse the
 * roster (priced again over the cap after a winter, trade cash that counted
 * for one season, too few real innings), it lets go of as few of the manager's
 * players as it takes, the ones it loses least by, and signs others.
 * One absent friend never holds up the league, and keeps every pick that fits.
 */
export function finishClub(save: LeagueSave, i: number, pool: Pool, teams: TeamIndex, tries = Infinity): { save: LeagueSave; added: string[]; gone: string[] } {
  const club = save.clubs[i]!, s = save.settings;
  const card = (id: string) => pool.byId.get(id)!;
  let shape = club.shape;
  const withSlots = (slots: Record<string, string>): LeagueSave => ({ ...save, clubs: save.clubs.map((c, j) => (j === i ? { ...club, shape, slots } : c)) });
  const problems = (x: LeagueSave) => legality(x, i, pool).filter((c) => !c.ok && c.hard).map((c) => c.key);
  const spots = new Set(slotsFor(s, club).map((x) => x.id));
  const had = Object.fromEntries(Object.entries(club.slots).filter(([slot, id]) => spots.has(slot) && pool.byId.has(id)));
  const elsewhere = takenElsewhere(save, i);
  let keep = had, out = withSlots(keep), bad = problems(out);
  for (let k = Object.keys(had).length + 1; bad.length && k > 0 && tries > 0; k--) {
    const open = slotsFor(s, { shape }).filter((x) => !keep[x.id]).map((x) => x.id);
    const b = books(s, club, Object.values(keep).map(card));
    // Trying a fill is slow, so first make sure the money left could pay for the open spots at all.
    const afford = !!club.real || b.payroll + open.length * s.economy.minSalary <= b.ceiling + 1e-9;
    if (afford && open.length) {
      tries--;
      const filled = fillClub(withSlots(keep), i, pool, teams, { fill: open }).club;
      shape = filled.shape;
      out = withSlots(filled.slots);
      bad = problems(out);
      if (!bad.length) break;
    }
    const kept = Object.entries(keep).map(([slot, id]) => ({ slot, c: card(id) }));
    const least = (l: typeof kept, by: (x: Card) => number) => [...l].sort((x, y) => by(x.c) - by(y.c))[0];
    // Over the cap: of the players whose leaving makes enough room by itself, the one it loses least by. If nobody's is enough, the dearest.
    const short = b.payroll + (open.length + 1) * s.economy.minSalary - b.ceiling;
    const roomy = () => least(kept.filter((x) => x.c.salary >= short - 1e-9), (x) => x.war) ?? least(kept, (x) => -x.salary);
    const people = kept.map((x) => x.c.person);
    const cut = bad.includes("clash") ? kept.find((x) => elsewhere.has(x.c.person))
      : bad.includes("twice") ? least(kept.filter((x) => people.indexOf(x.c.person) !== people.lastIndexOf(x.c.person)), (x) => x.war)
      : !afford || bad.includes("payroll") ? roomy()
      : bad.includes("roster") ? least(kept.filter((x) => x.c.salary > 2 * s.economy.minSalary), (x) => x.war)
      : bad.includes("pa") ? least(kept.filter((x) => isHitter(x.c)), pacePa)
      : bad.includes("ip") ? least(kept.filter((x) => isPitcher(x.c)), paceOuts)
      : bad.includes("floor") ? least(kept, (x) => x.salary)
      : least(kept, (x) => x.war);
    if (!cut) { if (!kept.length) break; keep = {}; continue; }
    const { [cut.slot]: _gone, ...rest } = keep;
    keep = rest;
  }
  // Its own style can't do it (a staff of closers hasn't the innings): by the book, from nothing (D-199).
  if (bad.length && !club.real) {
    const book = fillClub(withSlots({}), i, pool, teams, { styles: [{ id: "balanced" }] }).club;
    const plain = { ...save, clubs: save.clubs.map((c, j) => (j === i ? { ...club, shape: book.shape, slots: book.slots } : c)) };
    if (!problems(plain).length) out = plain;
  }
  const before = new Set(Object.values(club.slots).filter(Boolean)), after = new Set(Object.values(out.clubs[i]!.slots));
  return { save: out, added: [...after].filter((id) => !before.has(id)), gone: [...before].filter((id) => !after.has(id)) };
}

/**
 * The clubs of friends who aren't done on Opening Day (D-193), finished for
 * them, each with a line of news saying what the scouts did. `mine` are the
 * clubs of the person starting the season, who fixes those by hand first.
 */
export function readyPeople(save: LeagueSave, pool: Pool, teams: TeamIndex, mine: (c: ClubSave) => boolean): LeagueSave {
  let out = save;
  const list = (ids: string[]) => { const n = ids.map((id) => pool.byId.get(id)?.name ?? "a player"); return n.length > 6 ? `${n.slice(0, 5).join(", ")} and ${n.length - 5} more` : n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0]!; };
  for (const p of canStart(save, pool).problems) {
    const i = save.clubs.findIndex((c) => c.id === p.id), c = save.clubs[i];
    if (!c?.human || mine(c)) continue;
    const r = finishClub(out, i, pool, teams);
    if (!r.added.length && !r.gone.length) continue;
    const signs = r.added.length ? `${list(r.added)} ${r.added.length === 1 ? "signs" : "sign"}.` : "";
    const text = r.gone.length
      ? `The scouts finish the ${whose(c.name)} roster for Opening Day. To fit the rules, ${list(r.gone)} ${r.gone.length === 1 ? "is" : "are"} let go. ${signs}`.trim()
      : `The scouts fill ${r.added.length === 1 ? "an open spot" : `${r.added.length} open spots`} on the ${whose(c.name)} roster for Opening Day: ${list(r.added)}.`;
    out = { ...r.save, news: [{ day: 0, kind: "league", clubs: [c.id], text }, ...r.save.news] };
  }
  return out;
}

/** The league as it stands on Opening Day: people's clubs finished, then the CPU clubs. */
export const readyClubs = (save: LeagueSave, pool: Pool, teams: TeamIndex, mine: (c: ClubSave) => boolean): LeagueSave => cpuBuild(readyPeople(save, pool, teams, mine), pool, teams);

export const touch = (s: LeagueSave): LeagueSave => ({ ...s, updated: Date.now() });

export function setSlot(save: LeagueSave, idx: number, slot: string, cardId: string | null): LeagueSave {
  const clubs = [...save.clubs];
  const c = { ...clubs[idx]!, slots: { ...clubs[idx]!.slots } };
  if (cardId) c.slots[slot] = cardId; else delete c.slots[slot];
  delete c.ready;
  clubs[idx] = c;
  return touch({ ...save, clubs });
}

/** Swap two slots' cards (move a player from the bench to the lineup, etc.). */
export function swapSlots(save: LeagueSave, idx: number, a: string, b: string): LeagueSave {
  const clubs = [...save.clubs];
  const c = { ...clubs[idx]!, slots: { ...clubs[idx]!.slots } };
  const x = c.slots[a], y = c.slots[b];
  if (y) c.slots[a] = y; else delete c.slots[a];
  if (x) c.slots[b] = x; else delete c.slots[b];
  clubs[idx] = c;
  return touch({ ...save, clubs });
}

export function updateClub(save: LeagueSave, idx: number, patch: Partial<ClubSave>): LeagueSave {
  const clubs = [...save.clubs];
  clubs[idx] = { ...clubs[idx]!, ...patch };
  // A new roster reopens the club's draft (D-148): "done" means done with this roster.
  if (patch.slots && !("ready" in patch)) delete clubs[idx]!.ready;
  return touch({ ...save, clubs });
}

// --- The season ------------------------------------------------------------

function depthOf(club: ClubSave, s: LeagueSettings): Partial<DepthChart> {
  const slots = slotsFor(s, club);
  const id = (slot: string) => (club.slots[slot] ? `${club.slots[slot]}@${club.id}` : null);
  const lineup = slots.filter((x) => x.group === "lineup").map((x) => ({ id: id(x.id), pos: x.pos as DepthChart["lineup"][number]["pos"] })).filter((x) => x.id) as DepthChart["lineup"];
  const bench = slots.filter((x) => x.group === "bench").map((x) => id(x.id)).filter((x): x is string => !!x);
  const rotation = slots.filter((x) => x.group === "rotation").map((x) => id(x.id)).filter((x): x is string => !!x);
  const pen = slots.filter((x) => x.group === "closer" || x.group === "bullpen").map((x) => id(x.id)).filter((x): x is string => !!x);
  // Roles a person set (D-105) win; otherwise the closer spot closes, the next two set up, the last pitches long.
  const roles = club.plan?.roles ?? {};
  const bullpen = pen.map((p, i) => ({ id: p, role: roles[cardIdOf(p)] ?? (i === 0 ? "CL" : i <= 2 ? "SU" : i === pen.length - 1 ? "LR" : "MR") })) as DepthChart["bullpen"];
  // A real club that had one or two starters plays with those (D-208); any other rotation with a hole in it is the manager's to make.
  const full = lineup.length === (s.rules.dh ? 9 : 8) && (club.real ? rotation.length > 0 : rotation.length === rosterShape(s, club).rotation);
  return full ? { lineup, bench, rotation, bullpen } : {};
}

/** A club's own copy of its cards, as the season plays them. A dynasty player plays as he is today (D-172): his priced card moved by his development so far this season. */
export const clubRoster = (save: LeagueSave, c: ClubSave, pool: Pool): Card[] =>
  scope(c.id, Object.values(c.slots).map((id) => pool.byId.get(id)).filter((x): x is Card => !!x).map((x) => formCard(save, x)));

/** The clubs as the season package plays them: each club's own copy of its cards, its depth chart, park and tactics. */
export function seasonClubs(save: LeagueSave, pool: Pool, data: GameData): SeasonClub[] {
  return save.clubs.map((c) => ({
    id: c.id, name: c.name, roster: clubRoster(save, c, pool), depth: depthOf(c, save.settings), orderStyle: c.orderStyle,
    manager: { ...c.tactics }, plan: scopePlan(c), park: enginePark(c.park, save.settings, data.parks),
  }));
}

/** A club's plan with each card id made the club's own copy ("id@club"), as the season keeps them. */
export function scopePlan(c: ClubSave): ManagerPlan | undefined {
  const p = c.plan;
  if (!p) return undefined;
  const sc = (id: string) => (id.includes("@") ? id : `${id}@${c.id}`);
  const list = (xs?: string[]) => xs?.map(sc);
  return {
    ...p,
    platoons: p.platoons?.map((x) => ({ pos: x.pos, vsR: sc(x.vsR), vsL: sc(x.vsL) })),
    orderR: list(p.orderR), orderL: list(p.orderL),
    backups: p.backups ? Object.fromEntries(Object.entries(p.backups).map(([k, v]) => [k, list(v)])) : undefined,
    restAfter: p.restAfter ? Object.fromEntries(Object.entries(p.restAfter).map(([k, v]) => [sc(k), v])) : undefined,
    subs: p.subs ? { ph: list(p.subs.ph), pr: list(p.subs.pr), def: list(p.subs.def) } : undefined,
  };
}

/** After a person changes a club's lineup, rotation or bullpen in season: the season plays the new depth chart from the next game. */
export function applyDepth(save: LeagueSave, idx: number, pool: Pool): LeagueSave {
  const club = save.clubs[idx]!;
  const cards = scope(club.id, Object.values(club.slots).map((id) => pool.byId.get(id)).filter((x): x is Card => !!x));
  const rules = { dh: save.settings.rules.dh, rotation: rosterShape(save.settings, club).rotation };
  const out = { ...save };
  for (const key of ["season", "post"] as const) {
    const st = key === "season" ? out.season : out.post?.state;
    if (!st) continue;
    const ci = st.clubs.indexOf(club.id);
    if (ci < 0) continue;
    const next = structuredClone(st);
    next.depth[ci] = cpuDepth(cards, rules, depthOf(club, save.settings));
    if (key === "season") out.season = next; else out.post = { ...out.post!, state: next };
  }
  return touch(out);
}

export function seasonSettings(s: LeagueSettings) {
  return { games: s.season.games, seriesLength: s.season.seriesLength, dh: s.rules.dh, usageCap: s.season.usageCap, fatigue: s.rules.fatigue, platoon: s.rules.platoon, rotation: s.roster.rotation, offDayEvery: 6, extraInningsRunner: s.rules.extraInningsRunner, threeBatterMin: !!s.rules.threeBatterMin, injuries: !!s.rules.injuries, ties: s.playoffs.tiebreak };
}

/**
 * Too few players for the clubs, by a count of the league's real pool (D-199); the wizard's own warning goes by
 * estimates. Where a player can be on one club only, every club needs its own. Null when there are enough.
 */
export function poolShort(s: LeagueSettings, pool: Pool): string | null {
  if (realMode(s) !== "off") return null;
  const own = s.pool.duplicates === "perLeague", clubs = own ? s.basics.teams : 1, sh = rosterShape(s);
  const needs: [string, number, (c: Card) => boolean][] = [
    ["players", s.roster.active, (c) => isHitter(c) || isPitcher(c)],
    ["position players", s.roster.active - sh.rotation - sh.bullpen, isHitter],
    ["pitchers", sh.rotation + sh.bullpen, isPitcher],
    ["starting pitchers", sh.rotation, isStarter],
    ...FIELD_POSITIONS.map((p): [string, number, (c: Card) => boolean] => [`players who can play ${p}`, 1, (c) => eligible(c, p)]),
  ];
  for (const [who, n, can] of needs) {
    const have = new Set(pool.cards.filter(can).map((c) => c.person)).size, need = n * clubs;
    // The last clubs to draft need some to choose from: the same 15% to spare as the wizard's estimate asks for.
    const spare = own && who === "players" ? 0.85 : 1;
    if (have * spare < need) return `The player pool is too small: ${own ? `${clubs} clubs need` : "a club needs"} ${need} ${who}${spare < 1 ? " and some to choose from" : ""}, and it has ${have}. Take in more years or leagues${own ? ", or play with fewer clubs" : ""}.`;
  }
  return null;
}

/** Whether the rules can be met at all (D-199): one club is built from the league's pool, and what's still wrong with it is said. Null when it's a legal club. */
export function cantBuild(save: LeagueSave, pool: Pool, teams: TeamIndex): string | null {
  const i = save.clubs.findIndex((c) => c.human && !c.real);
  if (i < 0) return null;
  const bad = legality(finishClub(save, i, pool, teams, 12).save, i, pool).find((x) => !x.ok && x.hard);
  return bad ? `No club can meet these rules with this player pool. The best try: ${bad.label}. ${bad.detail} Ease that rule, or take in more years or leagues.` : null;
}

/** What keeps the season from starting. A rule holds up a person's club; nobody can mend a CPU club's roster by hand, so only one too short to take the field does (D-199). */
export function canStart(save: LeagueSave, pool: Pool): { ok: boolean; problems: { club: string; id?: string; issues: string[] }[] } {
  const issues = (c: ClubSave, i: number): string[] => {
    if (c.human) return legality(save, i, pool).filter((x) => !x.ok && x.hard).map((x) => `${x.label}: ${x.detail}`);
    const cards = clubCards(c, pool), bats = cards.filter(isHitter).length, arms = cards.filter(isPitcher).length;
    return bats >= shapeRange(save.settings).lineup && arms >= 3 ? [] : [`${bats} hitter${bats === 1 ? "" : "s"} and ${arms} pitcher${arms === 1 ? "" : "s"} is too few to play. The league's player pool is too small for this many clubs: widen it in the league settings, or play with fewer clubs.`];
  };
  const problems: { club: string; id?: string; issues: string[] }[] = save.clubs.map((c, i) => ({ club: c.name, id: c.id, issues: issues(c, i) })).filter((p) => p.issues.length);
  // A dynasty's rookie draft (D-163) finishes before Opening Day.
  const dr = save.dyn?.draft;
  if (dr && dr.picks.length < dr.order.length) problems.unshift({ club: "Rookie draft", issues: [`Pick ${dr.picks.length + 1} of ${dr.order.length} is on the clock: finish the rookie draft first.`] });
  return { ok: !problems.length, problems };
}

/** `day`: the hour the league set for it (D-209), which a scheduled calendar counts from. Without one, it's now. */
export function startSeason(save: LeagueSave, pool: Pool, data: GameData, day?: LeagueSave["opening"]): LeagueSave {
  const clubs = seasonClubs(save, pool, data);
  const season = createSeason({ clubs, settings: seasonSettings(save.settings), seed: save.seed });
  // Score like the environment (D-158): measured on a preseason of these rosters, kept in the season so every device plays the same.
  if (save.settings.rules.calibrate !== false && save.settings.season.games > 0) season.calib = calibrate(season, { clubs, context: environment(save.settings, data.envs).ctx });
  const clock = save.settings.season.advance === "scheduled" ? { start: day?.at ?? Date.now(), done: 0, tz: day?.tz ?? new Date().getTimezoneOffset() } : undefined;
  // Divisions are set for the season at Opening Day (D-183): by home towns when the league says so.
  const divs = seasonDivisions(save);
  const { opening: _set, ...rest } = save;
  const started: LeagueSave = { ...rest, phase: "season", season, clock, tx: [], done: [], divs, clubs: save.clubs.map((c) => ({ ...c, capAdj: undefined, dead: undefined })) };
  // No regular season (a series, D-112): straight to the playoffs.
  if (save.settings.season.games === 0) {
    const two = save.clubs.length === 2;
    return touch(startPostseason({ ...started, news: [{ day: 0, kind: "league", clubs: [], text: two ? `Play ball! The ${save.clubs[0]!.name} and the ${save.clubs[1]!.name} meet in a best-of-${save.settings.playoffs.rounds[0] ?? 7}.` : `Play ball! ${save.name} goes straight to the playoffs.` }, ...save.news] }, pool, data));
  }
  const moves = save.settings.moves;
  const note = moves.trades || moves.freeAgency ? " Trades and signings are open." : " Rosters are locked.";
  return touch({ ...started, news: [{ day: 0, kind: "league", clubs: [], text: `Play ball! Opening Day for ${save.name}.${note}` }, ...save.news] });
}

export interface StoredGame {
  key: string;
  summary: GameSummary;
  box: Pick<GameResult, "away" | "home" | "innings" | "winner" | "winningPitcher" | "losingPitcher" | "savePitcher">;
  pbp?: GameResult["pbp"];
}

export const nameOf = (pool: Pool) => (id: string) => {
  const c = pool.byId.get(cardIdOf(id));
  return c ? `${cardLabel(c)}` : id;
};

export interface SimResult { save: LeagueSave; games: StoredGame[] }

/** Play `days` days (Infinity: to the end of the regular season). Box scores come back for storing; play-by-play only for people's games. */
export function simulate(save: LeagueSave, pool: Pool, data: GameData, days: number): SimResult {
  if (save.phase !== "season" || !save.season) return { save, games: [] };
  const env = environment(save.settings, data.envs);
  const games: StoredGame[] = [];
  const humanIds = new Set(save.clubs.filter((c) => c.human).map((c) => c.id));
  const name = nameOf(pool);
  let cur = save;
  // A game day at a time: moves made in the log (trades, signings, waiver claims, D-114) settle before each day's games.
  for (let d = 0; d < days && cur.season && !isComplete(cur.season); d++) {
    cur = growInSeason(fillOpenSpots(settle(cur, pool), pool, data.teams), pool, data);
    const st: SeasonState = structuredClone(cur.season!);
    const clubs = seasonClubs(cur, pool, data);
    const news: NewsItem[] = [];
    const dayGames: { g: GameSummary; r: GameResult }[] = [];
    const hurtBefore = st.injuries?.length ?? 0;
    simDays(st, {
      clubs, context: env.ctx, days: 1, recordPlayByPlay: true,
      onGame: (g, r) => {
        const keep = humanIds.has(g.away) || humanIds.has(g.home);
        games.push({ key: `${save.id}:r:${st.games.length - 1}`, summary: g, box: { away: r.away, home: r.home, innings: r.innings, winner: r.winner, winningPitcher: r.winningPitcher, losingPitcher: r.losingPitcher, savePitcher: r.savePitcher }, pbp: keep ? r.pbp : undefined });
        dayGames.push({ g, r });
      },
    });
    const told = dayNews(cur, cur.season!, st, dayGames, name);
    news.push(...told.news);
    // Rookie moments (D-185): firsts for people's rookies.
    const firsts = firstsOfDay(cur, pool, cur.season!, st, dayGames);
    news.push(...firsts.news);
    if (firsts.moments.length) cur = { ...cur, moments: [...(cur.moments ?? []), ...firsts.moments] };
    // The trade deadline is news the day it passes (D-205): it used to go by without a word.
    const from = cur.season!.schedule[cur.season!.next]?.day ?? 0, to = st.schedule[st.next]?.day, dl = deadlineDay(cur);
    if (cur.settings.moves.trades && to !== undefined && from <= dl && to > dl) news.push({ day: from, kind: "league", clubs: [], text: `The trade deadline passes.${cur.settings.moves.freeAgency ? " Clubs can still sign free agents." : ""}` });
    // The almanac (D-186) keeps the day's feats for the archive.
    const feats = featsOf([...told.feats, ...firsts.news]);
    if (feats.length) cur = { ...cur, notes: [...(cur.notes ?? []), ...feats] };
    for (const x of (st.injuries ?? []).slice(hurtBefore)) {
      const c = cur.clubs.find((k) => k.id === x.club);
      if (!c || (!c.human && x.until - x.day < 11)) continue;
      news.push({ day: x.day, kind: "league", clubs: [c.id], text: `${name(x.id)} of the ${c.name}: ${x.what}, ${injuryWords(x, st.schedule.at(-1)?.day)}.` });
    }
    cur = { ...cur, season: st };
    // The All-Star Game (D-206): the sides are named a week ahead, and it's played the night of the halfway day.
    const stars = starDay(cur, from, pool, clubs, env.ctx);
    if (stars) { cur = { ...cur, star: stars.star }; news.push(...stars.news); if (stars.game) games.push(stars.game); }
    cur = { ...cur, news: [...news.reverse(), ...cur.news].slice(0, 300) };
  }
  let next: LeagueSave = cur;
  const st = cur.season!;
  // The last checkpoint of in-season development (D-172) falls on the last day: the playoffs are played as players finished.
  if (isComplete(st)) next = startPostseason(growInSeason(next, pool, data), pool, data);
  return { save: touch(next), games };
}

// --- The playoffs -----------------------------------------------------------

/** Seeds: division winners first, best record on top, when there are divisions; then the best records. Ties go by the league's rule (D-200). */
export function seeds(save: LeagueSave): number[] {
  const st = save.season!;
  const idx = (club: string) => save.clubs.findIndex((c) => c.id === club);
  let order = table(st).map((r) => idx(r.club));
  const series = save.settings.season.games === 0;
  // No regular season: seeds are drawn (seeded, so every copy draws the same).
  if (series) {
    const rng = new Rng(`${save.seed}|seeds`);
    order = save.clubs.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  }
  const n = save.settings.playoffs.teams;
  const d = save.settings.basics.divisions;
  if (d > 0) {
    const won = new Set<number>();
    for (let k = 0; k < d; k++) {
      const w = series ? order.find((ci) => divOf(save, ci) === k) : idx(table(st, (id) => divOf(save, idx(id)) === k)[0]?.club ?? "");
      if (w !== undefined && w >= 0) won.add(w);
    }
    return [...order.filter((ci) => won.has(ci)), ...order.filter((ci) => !won.has(ci))].slice(0, n);
  }
  return order.slice(0, n);
}

/** What the tiebreaker decided (D-200): a division, or the last playoff spot, between clubs with the same record. */
export function tieNews(save: LeagueSave, sd: number[]): { clubs: string[]; text: string }[] {
  const st = save.season!, idx = (club: string) => save.clubs.findIndex((c) => c.id === club);
  const name = (r: { club: string }) => `the ${save.clubs[idx(r.club)]!.name}`;
  const list = (xs: string[]) => (xs.length > 2 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs.join(" and "));
  const cap = (x: string) => x[0]!.toUpperCase() + x.slice(1);
  const say = (won: TableRow, over: TableRow[], what: string) => {
    const all = [won, ...over], own = between(st, all.map((r) => r.club)), a = own.get(won.club)!;
    const pct = (x: { w: number; l: number }) => (x.w + x.l ? x.w / (x.w + x.l) : 0.5);
    const byGames = st.settings.ties === "headToHead" && over.every((r) => pct(own.get(r.club)!) < pct(a));
    const how = byGames ? `${a.w}-${a.l} in the games between them` : `on run difference, ${won.rs - won.ra >= 0 ? "+" : ""}${won.rs - won.ra}`;
    return { clubs: all.map((r) => r.club), text: `${cap(list(all.map(name)))} ${all.length > 2 ? "all" : "both"} finished ${won.w}-${won.l}. ${cap(name(won))} take ${what}, ${how}.` };
  };
  const out: { clubs: string[]; text: string }[] = [];
  for (let k = 0; k < save.settings.basics.divisions; k++) {
    const t = table(st, (id) => divOf(save, idx(id)) === k), level = t.filter((r) => r.pct === t[0]!.pct);
    if (level.length > 1) out.push(say(level[0]!, level.slice(1), `first place in ${theDiv(save, k)}`));
  }
  // The last club in, against the first ones out. A division winner's spot isn't theirs to take.
  const rows = table(st), last = rows.find((r) => idx(r.club) === sd.at(-1)), inn = new Set(sd);
  const outs = last ? rows.filter((r) => r.pct === last.pct && !inn.has(idx(r.club))) : [];
  const champ = last && table(st, (id) => divOf(save, idx(id)) === divOf(save, idx(last.club)))[0]?.club === last.club && save.settings.basics.divisions > 0;
  if (last && outs.length && !champ) out.push(say(last, outs, "the last playoff spot"));
  return out;
}

/** Bracket slots for a round: higher seeds meet lower ones; the top `byes` sit out the first round. */
function pairings(alive: { club: number; seed: number }[], byes: number, round: number, reseed: boolean): [typeof alive[number], typeof alive[number]][] {
  const list = [...alive].sort((a, b) => a.seed - b.seed);
  const playing = round === 0 ? list.slice(byes) : reseed ? list : alive;
  const out: [typeof alive[number], typeof alive[number]][] = [];
  if (round === 0 || reseed) for (let i = 0; i < playing.length / 2; i++) out.push([playing[i]!, playing[playing.length - 1 - i]!]);
  else for (let i = 0; i < playing.length; i += 2) {
    const [x, y] = [playing[i]!, playing[i + 1]!];
    out.push(x.seed < y.seed ? [x, y] : [y, x]);
  }
  return out;
}

function startPostseason(save: LeagueSave, pool: Pool, data: GameData): LeagueSave {
  const p = save.settings.playoffs;
  const sd = seeds(save);
  if (p.teams < 2) {
    // No playoffs: the best record wins (seeds() is empty when no club gets in).
    const top = table(save.season!)[0]!;
    const lead = save.clubs.find((c) => c.id === top.club)!;
    return { ...save, phase: "done", news: [{ day: lastDay(save), kind: "league", clubs: [lead.id], text: `The ${lead.name} win the pennant with the best record.` }, ...save.news] };
  }
  const reg = save.season!;
  const state = createSeason({ clubs: seasonClubs(save, pool, data), settings: seasonSettings(save.settings), seed: `${save.seed}:post` });
  // Fatigue carries over from the regular season; the playoff stats start fresh.
  state.use = structuredClone(reg.use);
  state.depth = structuredClone(reg.depth);
  state.schedule = [];
  state.injured = structuredClone(reg.injured);
  // The playoffs score like the regular season (D-158).
  if (reg.calib) state.calib = [...reg.calib];
  // A playoff is short: playing-time budgets don't apply, and the best rested arm starts (D-200).
  state.settings = { ...state.settings, usageCap: 0, playoffs: true };
  const alive = sd.map((club, i) => ({ club, seed: i + 1 }));
  const series: SeriesState[] = pairings(alive, p.byes, 0, p.reseed).map(([a, b]) => ({ round: 0, a: a.club, b: b.club, seedA: a.seed, seedB: b.seed, bestOf: p.rounds[0] ?? 7, winsA: 0, winsB: 0, games: [] }));
  const post: Postseason = { state, seeds: sd, series, round: 0 };
  const names = sd.map((ci, i) => `${i + 1}. ${save.clubs[ci]!.name}`).join(", ");
  if (save.settings.season.games === 0) return { ...save, phase: "post", post };
  return { ...save, phase: "post", post, news: [{ day: lastDay(save), kind: "league", clubs: sd.map((i) => save.clubs[i]!.id), text: `The regular season is over. Playoff seeds: ${names}.` }, ...tieNews(save, sd).map((x) => ({ day: lastDay(save), kind: "league" as const, ...x })), ...save.news] };
}

const lastDay = (save: LeagueSave) => save.season?.games[save.season.games.length - 1]?.day ?? 0;

/** Higher seed's home games in a best-of-n: 2-3-2, 2-2-1, 1-1-1. */
const higherHome = (n: number, g: number) => (n >= 7 ? [0, 1, 5, 6] : n >= 5 ? [0, 1, 4] : n >= 3 ? [0, 2] : [0]).includes(g) || g >= n;

/**
 * The game day the playoffs play next (D-200). They open after five days off, so every club can start its ace; there
 * is a day off between rounds, and one to travel when a best-of-five or longer changes parks. Playoffs begun before
 * this rule play every day.
 */
export function nextPostDay(save: LeagueSave): number {
  const post = save.post!, last = post.state.games.at(-1)?.day;
  if (!post.state.settings.playoffs) return (last ?? lastDay(save) + 1) + 1;
  if (last === undefined) return save.season?.games.length ? lastDay(save) + 6 : 0;
  const off = post.series.some((x) => {
    const g = x.winsA + x.winsB;
    return x.round === post.round && x.winner === undefined && (g === 0 || (x.bestOf >= 5 && higherHome(x.bestOf, g) !== higherHome(x.bestOf, g - 1)));
  });
  return last + (off ? 2 : 1);
}

/** Play one day of every live series. */
export function simPostDay(save: LeagueSave, pool: Pool, data: GameData): SimResult {
  if (save.phase !== "post" || !save.post) return { save, games: [] };
  const post: Postseason = structuredClone(save.post);
  const st = post.state;
  const clubs = seasonClubs(save, pool, data);
  const env = environment(save.settings, data.envs);
  const live = post.series.filter((x) => x.round === post.round && x.winner === undefined);
  const day = nextPostDay(save);
  const start = st.games.length;
  for (const x of live) {
    const g = x.winsA + x.winsB;
    const home = higherHome(x.bestOf, g) ? x.a : x.b;
    st.schedule.push({ day, away: home === x.a ? x.b : x.a, home });
  }
  const games: StoredGame[] = [], played: GameResult[] = [];
  const news: NewsItem[] = [];
  const name = nameOf(pool);
  const roundName = roundLabel(save.settings.playoffs.rounds.length, post.round).toLowerCase();
  simDays(st, {
    clubs, context: env.ctx, days: 1, recordPlayByPlay: true,
    onGame: (g, r) => {
      games.push({ key: `${save.id}:p:${st.games.length - 1}`, summary: g, box: { away: r.away, home: r.home, innings: r.innings, winner: r.winner, winningPitcher: r.winningPitcher, losingPitcher: r.losingPitcher, savePitcher: r.savePitcher }, pbp: r.pbp });
      played.push(r);
    },
  });
  for (let k = start; k < st.games.length; k++) {
    const g = st.games[k]!;
    const ai = save.clubs.findIndex((c) => c.id === g.away), hi = save.clubs.findIndex((c) => c.id === g.home);
    const x = live.find((s) => (s.a === ai && s.b === hi) || (s.a === hi && s.b === ai))!;
    // A tie can't stand in October: replay it tomorrow.
    if (g.homeRuns === g.awayRuns) continue;
    const w = g.homeRuns > g.awayRuns ? hi : ai;
    if (w === x.a) x.winsA++; else x.winsB++;
    x.games.push(k);
    const need = Math.ceil(x.bestOf / 2);
    const A = save.clubs[x.a]!, B = save.clubs[x.b]!;
    // Every playoff game is told, with where its series stands; the line after a last game says who won it (D-205).
    const over = x.winsA >= need || x.winsB >= need, ahead = x.winsA > x.winsB ? A : B;
    const state = over || x.bestOf === 1 ? "" : x.winsA === x.winsB ? `The ${roundName} is tied at ${x.winsA}.` : `The ${ahead.name} lead the ${roundName} ${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}.`;
    news.push(...postNews(g, played[k - start]!, save, name, state));
    if (over) {
      x.winner = x.winsA >= need ? x.a : x.b;
      const W = save.clubs[x.winner]!, L = x.winner === x.a ? B : A;
      news.push({ day, kind: "league", clubs: [A.id, B.id], text: `The ${W.name} win the ${roundName} over the ${L.name}, ${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}.` });
    }
  }
  let phase: LeagueSave["phase"] = "post";
  if (post.series.filter((x) => x.round === post.round).every((x) => x.winner !== undefined)) {
    const winners = post.series.filter((x) => x.round === post.round).map((x) => ({ club: x.winner!, seed: x.winner === x.a ? x.seedA : x.seedB }));
    const byes = post.round === 0 ? post.seeds.slice(0, save.settings.playoffs.byes).map((club, i) => ({ club, seed: i + 1 })) : [];
    const alive = [...byes, ...winners];
    if (alive.length === 1) {
      post.champion = alive[0]!.club;
      phase = "done";
      news.push({ day, kind: "league", clubs: [save.clubs[post.champion]!.id], text: `CHAMPIONS! The ${save.clubs[post.champion]!.name} win the ${save.name} title.` });
    } else {
      post.round++;
      for (const [a, b] of pairings(alive, 0, post.round, save.settings.playoffs.reseed)) post.series.push({ round: post.round, a: a.club, b: b.club, seedA: a.seed, seedB: b.seed, bestOf: save.settings.playoffs.rounds[post.round] ?? 7, winsA: 0, winsB: 0, games: [] });
    }
  }
  return { save: touch({ ...save, post, phase, news: [...news.reverse(), ...save.news].slice(0, 300) }), games };
}

export function roundLabel(rounds: number, r: number): string {
  const left = rounds - r;
  return left === 1 ? "Championship Series" : left === 2 ? "Semifinal" : left === 3 ? "Quarterfinal" : `Round ${r + 1}`;
}

/** Play the current playoff round to its end (every series in it decided). */
export function simPostRound(save: LeagueSave, pool: Pool, data: GameData): SimResult {
  let cur = save;
  const games: StoredGame[] = [];
  const round = save.post?.round ?? 0;
  for (let i = 0; i < 20 && cur.phase === "post" && cur.post?.round === round; i++) {
    const r = simPostDay(cur, pool, data);
    cur = r.save;
    games.push(...r.games);
  }
  return { save: cur, games };
}

/** The next game of each live series: who's home and the game number. */
export function nextPostGames(save: LeagueSave): { series: SeriesState; game: number; away: number; home: number }[] {
  if (save.phase !== "post" || !save.post) return [];
  return save.post.series.filter((x) => x.round === save.post!.round && x.winner === undefined).map((x) => {
    const g = x.winsA + x.winsB;
    const home = higherHome(x.bestOf, g) ? x.a : x.b;
    return { series: x, game: x.games.length + 1, home, away: home === x.a ? x.b : x.a };
  });
}

/** Sim the whole postseason. */
export function simPostAll(save: LeagueSave, pool: Pool, data: GameData): SimResult {
  let cur = save;
  const games: StoredGame[] = [];
  for (let i = 0; i < 60 && cur.phase === "post"; i++) {
    const r = simPostDay(cur, pool, data);
    cur = r.save;
    games.push(...r.games);
  }
  return { save: cur, games };
}

export const humanClubs = (save: LeagueSave) => save.clubs.map((c, i) => ({ c, i })).filter((x) => x.c.human);
export { personOf };
