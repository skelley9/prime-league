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
  buildAging, develop, draftClass, eligible, fitRatings, goOnChance, isHitter, isPitcher, jitterTraits, makeProspect, paceOuts, pacePa, overallOf, prospectSource, ratesOf, realTraits, runEnv, simValue, talentOf, translateCards,
  type AgingModel, type Card, type DevTraits, type Frame, type Pool, type Pos, type ProspectKind, type ProspectSource, type RatingFit, type TeamIndex,
} from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import type { GameData } from "../data/load.js";
import { nextSeason } from "./history.js";
import { cpuBuild, cpuDraftsLast, touch } from "./league.js";
import type { ClubSave, DynastyState, LeagueSave, NewsItem } from "./model.js";
import { clubCards, defaultShape, environment, personOf, slotsFor } from "./rules.js";
import { applyForm, type FormEntry, type FormState } from "./form.js";
export { personOf };


export const isDynasty = (s: LeagueSettings) => !!s.dynasty?.on;
/** A made-up league (D-166): every player is generated. */
export const isCreatedWorld = (s: LeagueSettings) => !!s.dynasty?.on && s.dynasty.world === "created";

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
 * A player one season on (D-162), into season `n`. The draw is seeded by the
 * player and the season alone, so the change shown during the season (D-172)
 * and the card he becomes in the offseason are the same.
 */
function yearOn(save: LeagueSave, ds: DynastyState, kit: DynastyKit, r: Card, n: number): Card {
  const d = save.settings.dynasty;
  return develop(r, traitsOf(r, ds, kit, save), kit.model, kit.fit, new Rng(`${baseSeed(save)}|grow|${n}|${r.id}`), { random: d.devRandom, real: realArc(r, kit) }, n);
}

// --- In-season development (D-172) -------------------------------------------------

/** Share of a year's change that shows before the season ends; the winter brings the rest. */
export const IN_SEASON = 0.5;
/** Checkpoints, as shares of the regular season's game days: about every six weeks of a full season. */
export const GROW_AT = [0.25, 0.5, 0.75, 1] as const;
const GROW_WORDS = ["First-quarter", "Midseason", "Third-quarter", "Season's-end"] as const;

export const inSeasonOn = (s: LeagueSettings) => !!s.dynasty?.on && !!s.dynasty.agingCards && s.dynasty.inSeason !== false;

/** How many checkpoints a season has passed, by the last day played. */
export function growStep(st: { schedule: { day: number }[]; games: { day: number }[] }): number {
  const first = st.schedule[0]?.day, last = st.schedule.at(-1)?.day, done = st.games.at(-1)?.day;
  if (first === undefined || last === undefined || done === undefined) return 0;
  const share = (done - first + 1) / Math.max(1, last - first + 1);
  return GROW_AT.filter((f) => share >= f - 1e-9).length;
}

/**
 * Move every player on a club a step along this year's development when the
 * season passes a checkpoint (D-172). Each player's whole-year change is the
 * offseason's own (`yearOn`), worked out the first time he is on a club at a
 * checkpoint; `IN_SEASON` of it shows by the last day, in even steps. The
 * season plays the moved cards (`form.ts` `formCard`); ids, salaries and
 * stats stay as they are. Call before each day's games.
 */
export function growInSeason(save: LeagueSave, pool: Pool, data: GameData): LeagueSave {
  if (!inSeasonOn(save.settings) || save.phase !== "season" || !save.season) return save;
  const step = growStep(save.season);
  const n = save.seasonNo ?? 1;
  const prev = save.dyn?.form?.season === n ? save.dyn.form : undefined;
  if (step === 0 || (prev && prev.step >= step)) return save;
  const kit = dynastyKit(data);
  // Traits are worked out the same way here and in the offseason; this copy keeps the save's own untouched.
  const ds: DynastyState = { ...(save.dyn ?? { cards: [] }), traits: { ...(save.dyn?.traits ?? {}) } };
  const rawOf = new Map((save.dyn?.cards ?? []).map((c) => [c.id, c]));
  const held = [...new Set(save.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])]))];
  const env = environment(save.settings, data.envs);
  const opts = { runsPerGame: env.rPerG, teams: save.settings.basics.teams };
  const priced = held.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c);
  const re = runEnv(priced, env.ctx, opts);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const by: Record<string, FormEntry> = {};
  for (const c of priced) {
    const have = prev?.by[c.id];
    if (have) { by[c.id] = have; continue; }
    const raw = rawOf.get(c.id) ?? kit.byId.get(c.id);
    if (!raw) continue;
    const t = yearOn(save, ds, kit, raw, n + 1);
    const e: FormEntry = { war: 0 };
    if (raw.bat && t.bat) {
      const a = talentOf(raw.bat), b = talentOf(t.bat);
      e.bat = b.map((x, i) => r3(x - a[i]!));
      e.speed = r3(t.bat.speed - raw.bat.speed);
    }
    if (raw.pit && t.pit) {
      const a = talentOf(raw.pit), b = talentOf(t.pit);
      e.pit = b.map((x, i) => r3(x - a[i]!));
    }
    e.war = r3(simValue(applyForm(c, e, 1), env.ctx, opts, re).war - simValue(c, env.ctx, opts, re).war);
    by[c.id] = e;
  }
  const w = IN_SEASON * GROW_AT[step - 1]!;
  const form: FormState = { season: n, step, w, by };
  // The report: who has moved most so far, league-wide and on each person's club.
  const day = save.season.games.at(-1)?.day ?? 0;
  const club = new Map(save.clubs.flatMap((k) => [...Object.values(k.slots), ...(k.farm ?? [])].map((id) => [id, k] as const)));
  const moved = priced.filter((c) => by[c.id] && Object.values(save.clubs).some((k) => Object.values(k.slots).includes(c.id)))
    .map((c) => ({ c, d: w * by[c.id]!.war, from: overallOf(c.war), to: overallOf(c.war + w * by[c.id]!.war) }));
  const line = (x: (typeof moved)[number]) => `${x.c.name} (${club.get(x.c.id)?.abbr ?? "?"}, ${x.c.age ?? "?"}) ${x.from} to ${x.to}`;
  const up = [...moved].sort((a, b) => b.d - a.d).filter((x) => x.to > x.from).slice(0, 3);
  const down = [...moved].sort((a, b) => a.d - b.d).filter((x) => x.to < x.from).slice(0, 3);
  const news: NewsItem[] = [];
  if (up.length || down.length) news.push({ day, kind: "league", clubs: [], text: `${GROW_WORDS[step - 1]} development report.${up.length ? ` Rising: ${up.map(line).join("; ")}.` : ""}${down.length ? ` Fading: ${down.map(line).join("; ")}.` : ""}` });
  for (const k of save.clubs.filter((x) => x.human)) {
    const mine = moved.filter((x) => club.get(x.c.id)?.id === k.id && x.to !== x.from).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
    if (mine.length) news.push({ day, kind: "league", clubs: [k.id], text: `${k.name} development (overall now, since opening day): ${mine.map((x) => `${x.c.name} ${x.from} to ${x.to}`).join("; ")}.` });
  }
  return { ...save, dyn: { ...(save.dyn ?? { cards: [], traits: {} }), form }, news: [...news, ...save.news].slice(0, 300) };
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
  // Every card a club held, retired or kept: whoever is left over is a free agent.
  const held = new Set(next.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])]));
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
      const grown = d.agingCards ? yearOn(save, ds, kit, r, n) : r;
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
    return { ...club, slots, ...(farm.length ? { farm } : { farm: undefined }), ...(real ? { real } : {}), ready: undefined, autoPick: undefined };
  });
  // No generated player shares a name with another in the league.
  const names = new Set(prev.cards.filter((c) => c.dyn?.gen).map((c) => c.name.toLowerCase()));
  // A made-up league (D-166) has no record book to send its free agents back to: they age with everyone else, and the best stay.
  if (isCreatedWorld(s)) {
    const fa = prev.cards.filter((c) => !held.has(c.id) && !gone.has(c.person));
    const kept = fa.map((c) => ({ c, priced: pool.byId.get(c.id) }))
      .filter(({ c, priced }) => !(priced && (c.age ?? 0) >= RETIRE_FROM && !rng.chance(goOnChance(priced, kit.model))))
      .sort((a, b) => (b.priced?.war ?? -9) - (a.priced?.war ?? -9))
      .slice(0, Math.max(1, s.basics.teams) * FREE_AGENTS_PER_CLUB);
    for (const { c } of kept) {
      const grown = d.agingCards ? yearOn(save, ds, kit, c, n) : c;
      ds.cards.push(grown);
      if (ds.potential![c.id] !== undefined && grown.id !== c.id) { ds.potential![grown.id] = ds.potential![c.id]!; delete ds.potential![c.id]; }
    }
    // Baseball never runs out of journeymen: the pool is topped up with made-up veterans, so every club can fill its roster,
    // with someone free at every position (D-168): the best free agents kept can all be pitchers and outfielders,
    // and a club whose catcher retired needs a catcher.
    const clubs = Math.max(1, s.basics.teams), want = clubs * FREE_AGENTS_PER_CLUB;
    const byPos: Pos[] = [];
    for (const pos of JOURNEY_POS) {
      const need = pos === "C" ? clubs : Math.ceil(clubs / 2);
      for (let k = kept.filter(({ c }) => isHitter(c) && eligible(c, pos)).length; k < need; k++) byPos.push(pos);
    }
    // The positions short come first; past the deck, makePlayers draws positions as it always has.
    const count = byPos.length + Math.max(0, want - kept.length - byPos.length);
    const fresh = count ? makePlayers(kit, d, new Rng(`${baseSeed(save)}|journeymen|${n}`), { count, season: n, prefix: `w${n}-`, taken: names, minAge: 23, deck: byPos }) : [];
    for (const p of fresh) {
      ds.cards.push(p.card);
      ds.traits[p.card.person] = p.traits;
      if (p.comp) ds.comps![p.card.person] = p.comp;
    }
    news.push(`FREE AGENTS: ${kept.length} unsigned players are back a year older; ${fa.length - kept.length} left the game.${fresh.length ? ` ${fresh.length} journeymen join the market.` : ""}`);
  }
  // A real league-season (D-165) runs short as its players retire: its unsigned players and the
  // undrafted prospects are all a real club may sign, and once they run dry auto-fill reached into
  // another era (a 1980 starter in the 1927 American League). Made-up journeymen keep a floor.
  const rl = !isCreatedWorld(s) && s.real.mode !== "off" ? out.find((c) => c.real)?.real : undefined;
  if (rl) {
    const onClubs = new Set(out.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])].map(personOf)));
    const free = pool.cards.filter((c) => !c.dyn && c.year === rl.year && c.stints.some(([, lg]) => lg === rl.lg) && !onClubs.has(c.person) && !gone.has(c.person));
    const fp = free.filter((c) => isPitcher(c) && (c.pos === "P" || c.twoWay)).length, fh = free.filter(isHitter).length;
    const clubs = Math.max(1, out.length);
    const needP = Math.max(0, clubs * JOURNEY_FLOOR.pit - fp);
    // And someone free at every position: a club that lost its catcher needs a catcher, not just a bat.
    const byPos: Pos[] = [];
    for (const pos of JOURNEY_POS) {
      const want = pos === "C" ? clubs : Math.ceil(clubs / 2);
      for (let k = free.filter((c) => isHitter(c) && eligible(c, pos)).length; k < want; k++) byPos.push(pos);
    }
    const needH = Math.max(0, clubs * JOURNEY_FLOOR.bat - fh - byPos.length);
    if (needP + byPos.length + needH > 0) {
      const deck: (Pos | "P")[] = [...Array<"P">(needP).fill("P"), ...byPos, ...Array.from({ length: needH }, (_, k) => JOURNEY_POS[k % JOURNEY_POS.length]!)];
      const fresh = makePlayers(kit, d, new Rng(`${baseSeed(save)}|journeymen|${n}`), { count: deck.length, season: n, prefix: `j${n}-`, taken: names, minAge: 23, deck });
      for (const p of fresh) {
        ds.cards.push(p.card);
        ds.traits[p.card.person] = p.traits;
        if (p.comp) ds.comps![p.card.person] = p.comp;
      }
      news.push(`FREE AGENTS: ${fp} pitchers and ${fh} hitters from the ${rl.year} season are still unsigned; ${fresh.length} journeymen join the market.`);
    }
  }
  if (retired.length) news.push(`RETIRED: ${retired.slice(0, 12).join(", ")}${retired.length > 12 ? ` and ${retired.length - 12} more` : ""}.`);
  if (letGo.length) news.push(`Let go at the keeper deadline: ${letGo.length} players return to the pool.`);
  if (d.agingCards) news.push(`A year older: every player in the league has grown or aged into season ${n}. Salaries are set again for what each player is now.`);
  let result: LeagueSave = { ...next, clubs: out, dyn: { ...ds, retired, gone: [...gone], form: undefined } };
  // The rookie draft: worst record first, one pick per club a round.
  if (d.rookieRounds > 0) {
    const rec = next.history[next.history.length - 1];
    const worstFirst = rec ? [...rec.standings].reverse().map((x) => x.club) : next.clubs.map((c) => c.id);
    const size = (d.rookieRounds + 1) * next.clubs.length;
    const cls = draftClass(kit.src, kit.frame, kit.model, kit.fit, baseSeed(save), { size, season: n, mix: MIXES[d.prospects] ?? MIXES.blend, prefix: "gen", taken: names });
    scoutAll(cls, ds, s, data, new Rng(`${baseSeed(save)}|scouts|${n}`));
    for (const p of cls) {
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

/**
 * The league's scouting report on each player's ceiling (D-163): what his
 * best season would be worth in this league, a little off (about half a win
 * either way), as a 20-80 potential grade.
 */
function scoutAll(players: { card: Card; traits: DevTraits }[], ds: DynastyState, s: LeagueSettings, data: GameData, scout: Rng): void {
  const env = environment(s, data.envs);
  // The run environment from real modern seasons: a made-up league has none of its own yet.
  const scoreable = translateCards((data.season as Card[]).filter((c) => c.year >= 2000).slice(0, 4000), data.spread, env.target);
  const re = runEnv(scoreable, env.ctx, { runsPerGame: env.rPerG, teams: s.basics.teams });
  for (const p of players) {
    const side = p.card.bat ? "bat" : "pit";
    const ceil = p.traits.ceiling?.[side];
    const top: Card = ceil ? { ...p.card, [side]: { ...p.card[side]!, rates: ratesOf(ceil, p.card[side]!.base) } } : p.card;
    const w = simValue(translateCards([top], data.spread, env.target)[0]!, env.ctx, { runsPerGame: env.rPerG, teams: s.basics.teams }, re).war;
    ds.potential![p.card.id] = overallOf(w + 0.6 * (scout.next() + scout.next() + scout.next() - 1.5) * 2);
  }
}

// --- A made-up league (D-166) -------------------------------------------------------

/** Players a made-up league starts with, per club: rosters, room for a reserve, and free agents to choose from. */
export const WORLD_PER_CLUB = 40;
/** The free market a real-league dynasty keeps, per club (D-167): below it, made-up journeymen make up the rest. */
export const JOURNEY_FLOOR = { pit: 3, bat: 2 };
const JOURNEY_POS: Pos[] = ["C", "SS", "CF", "2B", "3B", "1B", "LF", "RF"];
/** Free agents a made-up league keeps from one season to the next, per club (the best by value; the rest leave the game). */
export const FREE_AGENTS_PER_CLUB = 15;
/**
 * Each club's share of a new made-up league, dealt rather than drawn (D-166):
 * half pitchers, and every position two or three deep, so no league starts
 * without enough shortstops. Adds up to `WORLD_PER_CLUB`.
 */
const WORLD_DECK: [Pos | "P", number][] = [["P", 20], ["C", 3], ["1B", 3], ["2B", 2], ["SS", 3], ["3B", 2], ["LF", 2], ["CF", 3], ["RF", 2]];
/** A club's share, with more pitchers or hitters where rosters are bigger than 26 (D-199): enough to fill them and seven of each left to sign. */
function worldDeck(s: LeagueSettings): (Pos | "P")[] {
  const { pitchers } = defaultShape(s), deck = WORLD_DECK.flatMap(([pos, m]) => Array.from({ length: m }, () => pos));
  for (let k = 20; k < pitchers + 7; k++) deck.push("P");
  for (let k = 20; k < s.roster.active - pitchers + 7; k++) deck.push(JOURNEY_POS[k % JOURNEY_POS.length]!);
  return deck;
}
/** Players this young or younger get a scouting report on their ceiling. */
const SCOUT_TO = 25;

function weighted<T>(rng: Rng, items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((t, [, w]) => t + w, 0);
  let x = rng.next() * total;
  for (const [v, w] of items) { x -= w; if (x <= 0) return v; }
  return items[items.length - 1]![0];
}

/** How old the players of a real league are: modern regulars' ages, as the record book has them. */
function ageSpread(kit: DynastyKit): [number, number][] {
  const n = new Map<number, number>();
  for (const c of kit.byId.values()) {
    if (c.year < 1990 || (c.lg !== "AL" && c.lg !== "NL") || c.age === undefined || c.age < 20 || c.age > 40) continue;
    if ((c.pa ?? 0) < 200 && (c.ip ?? 0) < 40) continue;
    n.set(c.age, (n.get(c.age) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * Made-up players at the ages of real modern regulars (`minAge` and up), each
 * made as a rookie is, at his draft age, then grown year by year to the age he
 * is now by the development model.
 */
function makePlayers(kit: DynastyKit, d: LeagueSettings["dynasty"], rng: Rng, o: { count: number; season: number; prefix: string; taken: Set<string>; minAge?: number; deck?: (Pos | "P")[] }): { card: Card; traits: DevTraits; comp?: string }[] {
  const ages = ageSpread(kit).filter(([a]) => a >= (o.minAge ?? 0));
  const mix = MIXES[d.prospects] ?? MIXES.blend;
  const kinds: [ProspectKind, number][] = [["real", mix.real], ["random", mix.random], ["mix", mix.mix]];
  const out: { card: Card; traits: DevTraits; comp?: string }[] = [];
  for (let i = 0; i < o.count; i++) {
    const r = rng.fork(i);
    const target = weighted(r, ages);
    const dealt = o.deck?.[i];
    const role = dealt ? (dealt === "P" ? "pit" : "bat") : r.chance(0.5) ? "pit" : "bat";
    const p = makeProspect(kit.src, kit.frame, kit.model, kit.fit, r, { kind: weighted(r, kinds), role, person: `${o.prefix}${i + 1}`, season: o.season, taken: o.taken, ...(target <= 22 ? { age: target } : {}), ...(dealt && dealt !== "P" ? { pos: dealt } : {}) });
    let card = p.card;
    const years = Math.max(0, target - (card.age ?? target));
    for (let k = 0; k < years; k++) card = develop(card, p.traits, kit.model, kit.fit, r.fork(`grow${k}`), { random: d.devRandom }, o.season);
    out.push({ card: { ...card, dyn: { ...card.dyn!, debut: o.season - years } }, traits: p.traits, ...(p.comp ? { comp: p.comp } : {}) });
  }
  return out;
}

/**
 * A made-up league's players (D-166): `worldDeck` per club, about half
 * pitchers, at the ages of real modern regulars. Each is made the way a
 * rookie is (built on a real career, at random or a mix, as the league's
 * Prospects setting says), at his draft age, then grown year by year by the
 * development model to the age he is now: a 31-year-old has had his peak.
 * Everyone starts as a free agent; the clubs draft them as in any league.
 */
export function createWorld(save: LeagueSave, data: GameData): LeagueSave {
  const s = save.settings;
  const kit = dynastyKit(data);
  const ds: DynastyState = { cards: [], traits: {}, potential: {}, comps: {} };
  const rng = new Rng(`${baseSeed(save)}|world`);
  const share = worldDeck(s), deck = Array.from({ length: Math.max(1, s.basics.teams) }, () => share).flat(), n = deck.length;
  for (let k = deck.length - 1; k > 0; k--) { const j = Math.floor(rng.next() * (k + 1)); [deck[k], deck[j]] = [deck[j]!, deck[k]!]; }
  const made = makePlayers(kit, s.dynasty, rng.fork("players"), { count: n, season: 1, prefix: "w", taken: new Set(), deck });
  for (const p of made) {
    ds.cards.push(p.card);
    ds.traits[p.card.person] = p.traits;
    if (p.comp) ds.comps![p.card.person] = p.comp;
  }
  scoutAll(made.filter((p) => (p.card.age ?? 99) <= SCOUT_TO), ds, s, data, new Rng(`${baseSeed(save)}|scouts|1`));
  const news = { day: 0, kind: "league" as const, clubs: [], text: `A NEW LEAGUE: ${n} made-up players, from ${Math.min(...ds.cards.map((c) => c.age ?? 99))}-year-old rookies to ${Math.max(...ds.cards.map((c) => c.age ?? 0))}-year-old veterans, every one with his own career ahead of him. Draft your club.` };
  return touch({ ...save, dyn: ds, news: [news, ...save.news].slice(0, 300) });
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
 * The scouts make the pick on the clock, whoever has it. A club with a full
 * reserve lets its weakest prospect go when the pick is better, and passes
 * otherwise.
 */
export function scoutPick(save: LeagueSave, pool: Pool): LeagueSave {
  const v = draftView(save);
  if (!v || v.at === null || v.club === null || v.club < 0) return save;
  const club = save.clubs[v.club]!, best = bestAvailable(save, pool);
  if (best && (club.farm?.length ?? 0) >= reserveSize(save.settings)) {
    const pot = (id: string) => potentialOf(save, id) ?? 40;
    const worst = club.farm!.reduce((w, id) => (pot(id) < pot(w) ? id : w), club.farm![0]!);
    return pot(worst) < pot(best) ? pickRookie(releaseReserve(save, v.club, worst), v.club, best) : pickRookie(save, v.club, null);
  }
  return pickRookie(save, v.club, best);
}

/**
 * CPU clubs pick until a person's club is on the clock (or the draft ends).
 * A person who left the draft to the scouts (`autoPick`, D-191) is picked for
 * like a CPU club, and only that person: in a league with friends everyone
 * else still makes their own picks. `everyone`: no one is waited for.
 */
export function runCpuPicks(save: LeagueSave, pool: Pool, everyone = false): LeagueSave {
  let cur = save;
  for (let guard = 0; guard < 2000; guard++) {
    const v = draftView(cur);
    if (!v || v.at === null || v.club === null || v.club < 0) break;
    const club = cur.clubs[v.club]!;
    if (club.human && !club.autoPick && !everyone) break;
    cur = scoutPick(cur, pool);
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
 * the least value per dollar go, then fill every open spot. Where people sign
 * first (`cpuDraftsLast`, D-199) the last two wait for Opening Day.
 */
export function cpuOffseason(save: LeagueSave, pool: Pool, teams: TeamIndex): LeagueSave {
  let cur = save;
  cur.clubs.forEach((club, i) => {
    if (club.human && !club.real) return;
    let c = cur.clubs[i]!;
    const slots = slotsFor(cur.settings, c);
    // A call-up keeps the club at the league's real PA and IP minimums: a prospect's flat budget can be far under a real arm's innings.
    const { minRealPa, minRealIp } = cur.settings.roster;
    const covers = (club: ClubSave) => {
      const cards = clubCards(club, pool);
      const pa = cards.filter(isHitter).reduce((t, x) => t + pacePa(x), 0), ip = cards.filter(isPitcher).reduce((t, x) => t + paceOuts(x), 0) / 3;
      return (pa >= minRealPa || minRealPa <= 0) && (ip >= minRealIp || minRealIp <= 0);
    };
    for (const id of [...(c.farm ?? [])]) {
      const p = pool.byId.get(id);
      if (!p) continue;
      const options = slots.filter((sl) => eligible(p, sl.pos)).map((sl) => ({ sl, w: pool.byId.get(c.slots[sl.id] ?? "")?.war ?? -Infinity }));
      const worst = options.sort((a, b) => a.w - b.w)[0];
      if (!worst || p.war <= worst.w + 0.5) continue;
      const next = callUp(cur, i, id, worst.sl.id);
      if (covers(next.clubs[i]!)) { cur = next; c = cur.clubs[i]!; }
    }
  });
  return cpuDraftsLast(cur.settings) ? touch(cur) : cpuBuild(cur, pool, teams);
}
