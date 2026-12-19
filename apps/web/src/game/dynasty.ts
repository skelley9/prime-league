/**
 * Dynasty leagues (D-163): the offseason between two seasons.
 *
 * When a season ends, every club keeps its roster and its reserve (or its best
 * `keepers`), each player a year older: grown or aged by the development
 * model (D-162), half his real career's next season, half history. Some
 * retire, by history's odds for their age and quality. Then a rookie draft:
 * a class of made-up prospects, worst record first, one per club a round,
 * into each club's reserve. CPU clubs draft by the scouts' potential grade,
 * call up reserves who are ready, trim to the cap and fill holes.
 *
 * Grown and generated cards live in the save (`LeagueSave.dyn.cards`): the
 * data can't make them. Real cards nobody owns stay in the pool as they are.
 */
import { Rng } from "@prime/engine";
import {
  buildAging, develop, draftClass, eligible, fitRatings, goOnChance, jitterTraits, overallOf, prospectSource, ratesOf, realTraits, runEnv, simValue, translateCards,
  type AgingModel, type Card, type DevTraits, type Frame, type Pool, type ProspectSource, type RatingFit, type TeamIndex,
} from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import type { GameData } from "../data/load.js";
import { nextSeason } from "./history.js";
import { cpuBuild, touch } from "./league.js";
import type { ClubSave, DynastyState, LeagueSave } from "./model.js";
import { books } from "./money.js";
import { clubCards, environment, slotsFor } from "./rules.js";
export { personOf } from "./rules.js";


export const isDynasty = (s: LeagueSettings) => !!s.dynasty?.on;

/** The dynasty's own cards, to add to the data's when the league's pool is priced. */
export const dynCards = (save: Pick<LeagueSave, "dyn">): Card[] => save.dyn?.cards ?? [];

export interface DynastyKit {
  model: AgingModel;
  fit: RatingFit;
  src: ProspectSource;
  frame: Frame;
  byId: Map<string, Card>;
  /** Real cards by "person|year". */
  byPY: Map<string, Card>;
  careers: Map<string, Card[]>;
}

let KIT: { from: readonly Card[]; kit: DynastyKit } | null = null;

/** The development model, the rating scales and the prospect generator, built once per data load (about 2 s). */
export function dynastyKit(data: Pick<GameData, "season" | "envs" | "spread">): DynastyKit {
  if (KIT && KIT.from === data.season) return KIT.kit;
  const cards = data.season as Card[];
  const byId = new Map<string, Card>(), byPY = new Map<string, Card>(), careers = new Map<string, Card[]>();
  for (const c of cards) {
    byId.set(c.id, c);
    byPY.set(`${c.person}|${c.year}`, c);
    (careers.get(c.person) ?? careers.set(c.person, []).get(c.person)!).push(c);
  }
  // Generated players are measured against a modern league (their talent is drawn in modern units); the pool translates them from there.
  const years = Object.keys(data.envs).map(Number);
  const year = years.reduce((b, y) => (Math.abs(y - 2019) < Math.abs(b - 2019) ? y : b), years[0]!);
  const lgs = data.envs[year]!;
  const lg = lgs.AL ? "AL" : Object.keys(lgs)[0]!;
  const frame: Frame = { lg, year, bat: lgs[lg]!.rates, pit: lgs[lg]!.pitRates };
  const kit = { model: buildAging(cards), fit: fitRatings(cards), src: prospectSource(cards, data.spread), frame, byId, byPY, careers };
  KIT = { from: data.season, kit };
  return kit;
}

/** The age from which players can retire (D-163). */
export const RETIRE_FROM = 30;

const baseSeed = (save: LeagueSave) => save.seed.split("#")[0]!;
const MIXES = { blend: { real: 1, random: 1, mix: 1 }, real: { real: 1, random: 0, mix: 0 }, random: { real: 0, random: 1, mix: 0 }, mix: { real: 0, random: 0, mix: 1 } } as const;

/** A player's traits in this league: a real player's from his own career, jittered by the league; a generated player's from his making. */
function traitsOf(raw: Card, ds: DynastyState, kit: DynastyKit, save: LeagueSave): DevTraits {
  const have = ds.traits[raw.person];
  if (have) return have;
  const t = jitterTraits(realTraits(kit.careers.get(raw.person) ?? [raw], kit.model), new Rng(`${baseSeed(save)}|traits|${raw.person}`), save.settings.dynasty.devRandom);
  ds.traits[raw.person] = t;
  return t;
}

/** His real now and next seasons, while his real career lasts: the real half of his development. */
function realArc(raw: Card, kit: DynastyKit): { now: Card; next: Card } | undefined {
  if (raw.dyn?.gen) return undefined;
  const orig = kit.byId.get(raw.dyn?.from ?? raw.id);
  if (!orig || orig.age === undefined || raw.age === undefined) return undefined;
  const y = orig.year + (raw.age - orig.age);
  const now = kit.byPY.get(`${raw.person}|${y}`), next = kit.byPY.get(`${raw.person}|${y + 1}`);
  return now && next ? { now, next } : undefined;
}

/**
 * Close the season and open the next one in a dynasty: archive it (as every
 * league does), carry each club's players over a year older, retire some, and
 * set up the rookie draft. Pass the pool the season was played with; price a
 * new one from the result (dyn cards changed) before the CPU drafts or builds.
 */
export function openDynastySeason(save: LeagueSave, pool: Pool, data: GameData): LeagueSave {
  const s = save.settings, d = s.dynasty;
  const kit = dynastyKit(data);
  const next = nextSeason(save, pool, { rebuildCpu: false });
  const n = next.seasonNo;
  const prev: DynastyState = save.dyn ?? { cards: [], traits: {} };
  const ds: DynastyState = { cards: [], traits: { ...prev.traits }, potential: { ...(prev.potential ?? {}) }, comps: { ...(prev.comps ?? {}) } };
  const rawOf = new Map(prev.cards.map((c) => [c.id, c]));
  const raw = (id: string) => rawOf.get(id) ?? kit.byId.get(id);
  const rng = new Rng(`${baseSeed(save)}|offseason|${n}`);
  const retired: string[] = [], letGo: string[] = [], news: string[] = [];
  const gone = new Set(prev.gone ?? []);
  const out: ClubSave[] = next.clubs.map((club) => {
    let entries = Object.entries(club.slots);
    if (d.carry === "keepers") {
      const keep = new Set(entries.map(([, id]) => id).sort((a, b) => (pool.byId.get(b)?.war ?? 0) - (pool.byId.get(a)?.war ?? 0)).slice(0, d.keepers));
      for (const [, id] of entries) if (!keep.has(id)) letGo.push(`${pool.byId.get(id)?.name ?? id} (${club.abbr})`);
      entries = entries.filter(([, id]) => keep.has(id));
    }
    const age = (id: string): string | null => {
      const r = raw(id);
      // A card outside the season data (a Peak card) carries over as it is: it never ages.
      if (!r) return pool.byId.has(id) ? id : null;
      const grown = d.agingCards ? develop(r, traitsOf(r, ds, kit, save), kit.model, kit.fit, rng.fork(id), { random: d.devRandom, real: realArc(r, kit) }, n) : r;
      if (grown.dyn) ds.cards.push(grown);
      if (ds.potential![id] !== undefined && grown.id !== id) { ds.potential![grown.id] = ds.potential![id]!; delete ds.potential![id]; }
      return grown.id;
    };
    const slots: Record<string, string> = {};
    for (const [slot, id] of entries) {
      const priced = pool.byId.get(id);
      // History's odds that a player his age and quality comes back. Before 30, "not back" in the record
      // books is mostly a trip to the minors, not a retirement: a club keeps him and decides. Reserves stay.
      if (priced && (priced.age ?? 0) >= RETIRE_FROM && !rng.chance(goOnChance(priced, kit.model))) {
        retired.push(`${priced.name} (${club.abbr}, ${(priced.age ?? 0) + 1})`);
        gone.add(priced.person);
        continue;
      }
      const g = age(id);
      if (g) slots[slot] = g;
    }
    const farm = (club.farm ?? []).map(age).filter((x): x is string => !!x);
    // A real club's real record (D-165) was one season's: from the second season on there is none to measure against.
    const real = club.real ? { year: club.real.year, id: club.real.id, lg: club.real.lg } : undefined;
    return { ...club, slots, ...(farm.length ? { farm } : { farm: undefined }), ...(real ? { real } : {}), ready: undefined };
  });
  if (retired.length) news.push(`RETIRED: ${retired.slice(0, 12).join(", ")}${retired.length > 12 ? ` and ${retired.length - 12} more` : ""}.`);
  if (letGo.length) news.push(`Let go at the keeper deadline: ${letGo.length} players return to the pool.`);
  if (d.agingCards) news.push(`A year older: every player in the league has grown or aged into season ${n}. Salaries are set again for what each player is now.`);
  let result: LeagueSave = { ...next, clubs: out, dyn: { ...ds, retired, gone: [...gone] } };
  // The rookie draft: worst record first, one pick per club a round.
  if (d.rookieRounds > 0) {
    const rec = next.history[next.history.length - 1];
    const worstFirst = rec ? [...rec.standings].reverse().map((x) => x.club) : next.clubs.map((c) => c.id);
    const taken = new Set(prev.cards.filter((c) => c.dyn?.gen).map((c) => c.name.toLowerCase()));
    const size = (d.rookieRounds + 1) * next.clubs.length;
    const cls = draftClass(kit.src, kit.frame, kit.model, kit.fit, baseSeed(save), { size, season: n, mix: MIXES[d.prospects] ?? MIXES.blend, prefix: "gen", taken });
    const env = environment(s, data.envs);
    const scoreable = translateCards(pool.cards.filter((c) => c.year >= 2000 && !c.dyn).slice(0, 4000), data.spread, env.target);
    const re = runEnv(scoreable, env.ctx, { runsPerGame: env.rPerG, teams: s.basics.teams });
    const scout = new Rng(`${baseSeed(save)}|scouts|${n}`);
    for (const p of cls) {
      const side = p.card.bat ? "bat" : "pit";
      const ceil = p.traits.ceiling?.[side];
      const top: Card = ceil ? { ...p.card, [side]: { ...p.card[side]!, rates: ratesOf(ceil, p.card[side]!.base) } } : p.card;
      const w = simValue(translateCards([top], data.spread, env.target)[0]!, env.ctx, { runsPerGame: env.rPerG, teams: s.basics.teams }, re).war;
      // One league scouting report: the truth, a little off (about half a win either way).
      ds.potential![p.card.id] = overallOf(w + 0.6 * (scout.next() + scout.next() + scout.next() - 1.5) * 2);
      ds.traits[p.card.person] = p.traits;
      if (p.comp) ds.comps![p.card.person] = p.comp;
      ds.cards.push(p.card);
    }
    const order = Array.from({ length: d.rookieRounds }, () => worstFirst).flat();
    result = { ...result, dyn: { ...result.dyn!, draft: { season: n, class: cls.map((p) => p.card.id), order, picks: [] } } };
    news.push(`ROOKIE DRAFT: ${cls.length} prospects, ${d.rookieRounds} round${d.rookieRounds === 1 ? "" : "s"}. The ${next.clubs.find((c) => c.id === worstFirst[0])?.name ?? "worst club"} pick first.`);
  }
  return touch({ ...result, news: [...news.map((text) => ({ day: 0, kind: "league" as const, clubs: [], text })), ...result.news].slice(0, 300) });
}

// --- The rookie draft -----------------------------------------------------------

export interface DraftView {
  /** Pick number (0-based) on the clock, or null when the draft is over. */
  at: number | null;
  /** Club index on the clock. */
  club: number | null;
  available: string[];
  round: (k: number) => number;
}

export function draftView(save: LeagueSave): DraftView | null {
  const dr = save.dyn?.draft;
  if (!dr) return null;
  const used = new Set(dr.picks.filter((x): x is string => !!x));
  const available = dr.class.filter((id) => !used.has(id) && !save.clubs.some((c) => Object.values(c.slots).includes(id) || c.farm?.includes(id)));
  const at = dr.picks.length < dr.order.length && available.length ? dr.picks.length : null;
  const per = Math.max(1, save.clubs.length);
  return { at, club: at === null ? null : save.clubs.findIndex((c) => c.id === dr.order[at]), available, round: (k) => Math.floor(k / per) + 1 };
}

export const potentialOf = (save: LeagueSave, id: string) => save.dyn?.potential?.[id];
export const reserveSize = (s: LeagueSettings) => Math.max(0, s.roster.reserve);

/** The club takes a prospect with the pick on the clock. Its reserve must have room (drop someone first). */
export function pickRookie(save: LeagueSave, clubIdx: number, cardId: string | null): LeagueSave {
  const v = draftView(save);
  if (!v || v.at === null || v.club !== clubIdx) throw new Error("It isn't this club's pick.");
  const club = save.clubs[clubIdx]!;
  if (cardId) {
    if (!v.available.includes(cardId)) throw new Error("That prospect is gone.");
    if ((club.farm?.length ?? 0) >= reserveSize(save.settings)) throw new Error(`The reserve is full (${reserveSize(save.settings)}). Release someone from it first.`);
  }
  const dr = save.dyn!.draft!;
  const clubs = save.clubs.map((c, i) => (i === clubIdx && cardId ? { ...c, farm: [...(c.farm ?? []), cardId] } : c));
  return touch({ ...save, clubs, dyn: { ...save.dyn!, draft: { ...dr, picks: [...dr.picks, cardId] } } });
}

/** What a scout would take: the best potential left, the younger the better on a tie. */
export function bestAvailable(save: LeagueSave, pool: Pool): string | null {
  const v = draftView(save);
  if (!v || !v.available.length) return null;
  const score = (id: string) => (potentialOf(save, id) ?? 40) - 0.3 * (pool.byId.get(id)?.age ?? 21);
  return v.available.reduce((b, id) => (score(id) > score(b) ? id : b), v.available[0]!);
}

/**
 * CPU clubs pick until a person's club is on the clock (or the draft ends).
 * A CPU club with a full reserve lets its weakest prospect go when the pick
 * is better, and passes otherwise. With `forHumans`, people's picks are made
 * the same way (the "let my scout pick" button).
 */
export function runCpuPicks(save: LeagueSave, pool: Pool, forHumans = false): LeagueSave {
  let cur = save;
  for (let guard = 0; guard < 2000; guard++) {
    const v = draftView(cur);
    if (!v || v.at === null || v.club === null || v.club < 0) break;
    const club = cur.clubs[v.club]!;
    if (club.human && !forHumans) break;
    const best = bestAvailable(cur, pool);
    if (best && (club.farm?.length ?? 0) >= reserveSize(cur.settings)) {
      const pot = (id: string) => potentialOf(cur, id) ?? 40;
      const worst = club.farm!.reduce((w, id) => (pot(id) < pot(w) ? id : w), club.farm![0]!);
      if (pot(worst) < pot(best)) cur = releaseReserve(cur, v.club, worst);
      else { cur = pickRookie(cur, v.club, null); continue; }
    }
    cur = pickRookie(cur, v.club, best);
  }
  return cur;
}

/** The rookie draft is done (or there isn't one): the season can start. */
export const draftDone = (save: LeagueSave) => { const v = draftView(save); return !v || v.at === null; };

// --- The reserve ------------------------------------------------------------------

export function releaseReserve(save: LeagueSave, clubIdx: number, cardId: string): LeagueSave {
  const clubs = save.clubs.map((c, i) => (i === clubIdx ? { ...c, farm: (c.farm ?? []).filter((x) => x !== cardId) } : c));
  return touch({ ...save, clubs });
}

/** Call a reserve up to a roster spot; whoever held the spot goes down to the reserve (or is let go when it's full). */
export function callUp(save: LeagueSave, clubIdx: number, cardId: string, slotId: string): LeagueSave {
  const club = save.clubs[clubIdx]!;
  if (!club.farm?.includes(cardId)) throw new Error("He isn't in this club's reserve.");
  const down = club.slots[slotId];
  let farm = club.farm.filter((x) => x !== cardId);
  if (down && farm.length < reserveSize(save.settings)) farm = [...farm, down];
  const slots = { ...club.slots, [slotId]: cardId };
  return touch({ ...save, clubs: save.clubs.map((c, i) => (i === clubIdx ? { ...c, slots, farm, ready: undefined } : c)) });
}

/** Send a rostered player down to the reserve (only the dynasty's own players: a real card is just released). */
export function sendDown(save: LeagueSave, clubIdx: number, slotId: string): LeagueSave {
  const club = save.clubs[clubIdx]!;
  const id = club.slots[slotId];
  if (!id) return save;
  if ((club.farm?.length ?? 0) >= reserveSize(save.settings)) throw new Error("The reserve is full.");
  const { [slotId]: _gone, ...slots } = club.slots;
  return touch({ ...save, clubs: save.clubs.map((c, i) => (i === clubIdx ? { ...c, slots, farm: [...(c.farm ?? []), id], ready: undefined } : c)) });
}

// --- CPU clubs between seasons -------------------------------------------------------

/**
 * A CPU club's offseason: call up any reserve who would start (better than the
 * weakest player he could replace, by a margin), get under the cap by letting
 * the least value per dollar go, then fill every open spot.
 */
export function cpuOffseason(save: LeagueSave, pool: Pool, teams: TeamIndex): LeagueSave {
  let cur = save;
  cur.clubs.forEach((club, i) => {
    if (club.human && !club.real) return;
    let c = cur.clubs[i]!;
    const slots = slotsFor(cur.settings, c);
    for (const id of [...(c.farm ?? [])]) {
      const p = pool.byId.get(id);
      if (!p) continue;
      const options = slots.filter((sl) => eligible(p, sl.pos)).map((sl) => ({ sl, w: pool.byId.get(c.slots[sl.id] ?? "")?.war ?? -Infinity }));
      const worst = options.sort((a, b) => a.w - b.w)[0];
      if (worst && p.war > worst.w + 0.5) { cur = callUp(cur, i, id, worst.sl.id); c = cur.clubs[i]!; }
    }
    // Leave room to fill every open spot at about twice the minimum salary (players are priced again each season, so a club can find itself over).
    const b = () => books(cur.settings, cur.clubs[i]!, clubCards(cur.clubs[i]!, pool));
    const open = () => slots.length - Object.keys(cur.clubs[i]!.slots).filter((k) => pool.byId.has(cur.clubs[i]!.slots[k]!)).length;
    for (let k = 0; k < 30 && b().room < 2 * open() * cur.settings.economy.minSalary; k++) {
      c = cur.clubs[i]!;
      const entries = Object.entries(c.slots).map(([sl, id]) => ({ sl, c: pool.byId.get(id) })).filter((x) => x.c);
      const cut = entries.sort((x, y) => x.c!.war / Math.max(0.5, x.c!.salary) - y.c!.war / Math.max(0.5, y.c!.salary))[0];
      if (!cut) break;
      const { [cut.sl]: _x, ...rest } = c.slots;
      cur = { ...cur, clubs: cur.clubs.map((x, j) => (j === i ? { ...x, slots: rest } : x)) };
    }
  });
  return cpuBuild(cur, pool, teams);
}
