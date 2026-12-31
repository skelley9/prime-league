/**
 * Moving clubs and adding new ones between seasons (D-188), the way a
 * franchise mode's offseason works.
 *
 * - Relocation: a club moves to a new town (real or made up). Its weather
 *   follows the town; it can take the town's name and keep its nickname. Its
 *   history stays with it, and the club remembers where it used to play.
 * - Expansion: the commissioner plans 1 to 4 new clubs. Every club protects
 *   its best players (people pick their own list; CPU clubs protect their
 *   priciest), then the new clubs take turns picking from the rest, a few
 *   from each club at most. CPU clubs, new and old, fill their holes after;
 *   people fill theirs in the draft room before Opening Day.
 *
 * Both are offseason moves: the build phase after at least one season, and
 * not in a real league-season (D-161), whose clubs are history.
 */
import { styleById, type Card, type Pool, type TeamIndex } from "@prime/draft";
import { isRealClubName, nicknameOf, suggestClubNames } from "@prime/league";
import type { RealPark } from "@prime/parks";
import { PENNANTS, type ClubSave, type LeagueSave, type Place } from "./model.js";
import { abbr, CPU_STYLES, cpuBuild, cpuDraftsLast, parkDeck, touch } from "./league.js";
import { clubCards, slotsFor } from "./rules.js";
import { books } from "./money.js";
import { reslot } from "./moves.js";
import { realMode } from "./real.js";

/** Whether the league can move or add clubs now, and why not. */
export function offseason(save: LeagueSave): { ok: boolean; why: string } {
  if (realMode(save.settings) !== "off") return { ok: false, why: "A real league-season keeps its real clubs." };
  if (save.phase !== "build") return { ok: false, why: "Clubs move and join between seasons, before Opening Day." };
  if (!(save.history?.length)) return { ok: false, why: "After the first season. Before it, change a club's town in the club builder." };
  return { ok: true, why: "" };
}

// --- Relocation ---------------------------------------------------------------

/** The new name for a club moving to `town`: the town and the club's nickname. */
export function movedName(club: ClubSave, town: string): string {
  return `${town} ${nicknameOf(club.name)}`.slice(0, 32);
}

/** Move a club to a new home. With `name`, it takes that name (already checked by the caller). */
export function relocate(save: LeagueSave, clubId: string, home: Place, name?: string): LeagueSave | { error: string } {
  const o = offseason(save);
  if (!o.ok) return { error: o.why };
  const c = save.clubs.find((x) => x.id === clubId);
  if (!c) return { error: "That club isn't in this league." };
  if (c.real) return { error: "A real club stays where history put it." };
  const next = (name ?? c.name).trim();
  if (!next) return { error: "Give the club a name." };
  if (next !== c.name && save.clubs.some((x) => x.id !== c.id && x.name === next)) return { error: `There's already a club called the ${next}.` };
  if (next !== c.name && isRealClubName(next)) return { error: "That's a real club's name. Pick another." };
  const from = c.home ? `leave ${c.home.name}${c.home.state ? `, ${c.home.state}` : ""} for` : "move to";
  const to = home.name + (home.state ? `, ${home.state}` : "");
  const moved: ClubSave = {
    ...c, home, name: next, abbr: next === c.name ? c.abbr : abbr(next),
    formerly: [...(c.formerly ?? []), { name: c.name, ...(c.home ? { town: c.home.name } : {}), until: save.history!.length }],
  };
  const text = next === c.name
    ? `RELOCATION: the ${c.name} ${from} ${to}.`
    : `RELOCATION: the ${c.name} ${from} ${to} and become the ${next}.`;
  return touch({ ...save, clubs: save.clubs.map((x) => (x.id === c.id ? moved : x)), news: [{ day: 0, kind: "league" as const, clubs: [c.id], text }, ...save.news].slice(0, 300) });
}

// --- Expansion ----------------------------------------------------------------

export interface ExpansionPlan {
  /** New clubs, 1 to 4. */
  count: number;
  /** Players each new club takes in the expansion draft. */
  picks: number;
  /** Players each club may protect. */
  protect: number;
  /** People's protected lists, by club id (card ids). CPU clubs and anyone without a list protect their priciest. */
  lists: Record<string, string[]>;
}

export const EXPANSION_MAX = 32;

/** A club's roster, priciest first. */
const roster = (club: ClubSave, pool: Pool) => Object.values(club.slots).map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).sort((a, b) => b.salary - a.salary || a.id.localeCompare(b.id));

/** Who a club protects: its own list, else its priciest players. */
export function protectedOf(save: LeagueSave, pool: Pool, club: ClubSave): Set<string> {
  const plan = save.expansion;
  const n = plan?.protect ?? 15;
  const have = new Set(Object.values(club.slots));
  // Online, each person's roster lives on their own device: the new clubs draft from CPU clubs only.
  if (save.online && club.human) return have;
  const mine = plan?.lists[club.id]?.filter((id) => have.has(id));
  return new Set((mine ?? roster(club, pool).map((c) => c.id)).slice(0, n));
}

/** Plan (or change, or with count 0 cancel) an expansion. */
export function planExpansion(save: LeagueSave, count: number, picks = 12, protect = 15): LeagueSave | { error: string } {
  const o = offseason(save);
  if (!o.ok) return { error: o.why };
  if (count <= 0) { const { expansion: _e, ...rest } = save; return touch(rest); }
  if (save.clubs.length + count > EXPANSION_MAX) return { error: `A league holds ${EXPANSION_MAX} clubs at most.` };
  return touch({ ...save, expansion: { count: Math.min(4, count), picks, protect, lists: save.expansion?.lists ?? {} } });
}

/** A person's protected list. */
export function setProtected(save: LeagueSave, clubId: string, ids: string[]): LeagueSave {
  if (!save.expansion) return save;
  const n = save.expansion.protect;
  return touch({ ...save, expansion: { ...save.expansion, lists: { ...save.expansion.lists, [clubId]: ids.slice(0, n) } } });
}

/** The most players any one club can lose. */
export const maxLoss = (save: LeagueSave) => { const p = save.expansion!; return Math.max(1, Math.ceil((p.count * p.picks) / Math.max(1, save.clubs.length))); };

/**
 * Hold the expansion draft: make the new clubs, let them pick in turn
 * (snake order) the priciest unprotected player who fits their roster and a
 * cap that still leaves the minimum for every open spot, then let the CPU
 * fill every CPU club's holes.
 */
export function runExpansion(save: LeagueSave, pool: Pool, teams: TeamIndex, parks: RealPark[]): LeagueSave | { error: string } {
  const o = offseason(save);
  if (!o.ok) return { error: o.why };
  const plan = save.expansion;
  if (!plan) return { error: "Plan the expansion first." };
  const s = save.settings;
  const n0 = save.clubs.length;
  const seed = `${save.seed}|expansion|${save.seasonNo ?? 1}`;
  // The new clubs.
  const taken = new Set(save.clubs.map((c) => c.name));
  const names = suggestClubNames(seed, plan.count + 12, [...taken]).filter((x) => !taken.has(x));
  const usedParks = new Set(save.clubs.map((c) => (c.park.kind === "real" ? c.park.key : "")));
  const deck = parkDeck(parks, seed).filter((p) => !usedParks.has(p.key));
  const usedColors = new Set(save.clubs.map((c) => c.color));
  const colors = PENNANTS.map((_, i) => i).filter((i) => !usedColors.has(i));
  let idN = n0;
  const ids = new Set(save.clubs.map((c) => c.id));
  const fresh: ClubSave[] = Array.from({ length: plan.count }, (_, k) => {
    while (ids.has(`c${idN}`)) idN++;
    const id = `c${idN++}`;
    ids.add(id);
    const name = names[k] ?? `Expansion Club ${k + 1}`;
    const style = CPU_STYLES[(n0 + k) % CPU_STYLES.length]!;
    const park = s.parks.home === "neutral" || !deck[k] ? { kind: "neutral" as const } : { kind: "real" as const, key: deck[k]!.key, name: deck[k]!.name };
    return { id, name, abbr: abbr(name), human: false, manager: `CPU · ${styleById(style).name}`, style, color: colors[k] ?? (n0 + k) % PENNANTS.length, park, slots: {}, orderStyle: "modern", tactics: { hook: 1, steal: 1, bunt: 0.02 }, joined: (save.history?.length ?? 0) + 1 };
  });
  let clubs: ClubSave[] = [...save.clubs.map((c) => ({ ...c })), ...fresh];
  const prot = new Map(save.clubs.map((c) => [c.id, protectedOf(save, pool, c)]));
  const lost = new Map<string, number>();
  const limit = maxLoss(save);
  const picksLog: { to: string; card: string; from: string }[] = [];
  const at = (id: string) => clubs.findIndex((c) => c.id === id);
  const fill = (c: ClubSave) => Object.values(c.slots).length;
  for (let r = 0; r < plan.picks; r++) {
    const order = r % 2 === 0 ? fresh : [...fresh].reverse();
    for (const nc of order) {
      const me = clubs[at(nc.id)]!;
      const room = books(s, me, clubCards(me, pool)).room;
      const open = slotsFor(s, me).length - fill(me);
      const people = new Set(Object.values(me.slots).map((id) => pool.byId.get(id)?.person));
      const cands = clubs.slice(0, n0).flatMap((src) => (lost.get(src.id) ?? 0) >= limit ? [] : roster(src, pool).filter((c) => !prot.get(src.id)!.has(c.id)).map((c) => ({ c, src })))
        .filter(({ c }) => !people.has(c.person) && c.salary + Math.max(0, open - 1) * s.economy.minSalary <= room + 1e-9)
        .sort((a, b) => b.c.salary - a.c.salary || a.c.id.localeCompare(b.c.id));
      for (const { c, src } of cands) {
        const rs = reslot(save, me, pool, [], [c]);
        if ("error" in rs) continue;
        const si = at(src.id);
        const left = Object.fromEntries(Object.entries(clubs[si]!.slots).filter(([, v]) => v !== c.id));
        clubs[si] = { ...clubs[si]!, slots: left, ready: undefined };
        clubs[at(nc.id)] = { ...me, slots: rs.slots };
        lost.set(src.id, (lost.get(src.id) ?? 0) + 1);
        picksLog.push({ to: nc.id, card: c.id, from: src.id });
        break;
      }
    }
  }
  const name = (id: string) => clubs.find((c) => c.id === id)?.name ?? id;
  const label = (id: string) => pool.byId.get(id)?.name ?? id;
  const news = [
    { day: 0, kind: "league" as const, clubs: fresh.map((c) => c.id), text: `EXPANSION: ${save.name} grows to ${clubs.length} clubs. Welcome the ${fresh.map((c) => c.name).join(" and the ")}.` },
    ...fresh.map((c) => {
      const mine = picksLog.filter((p) => p.to === c.id);
      const first = mine[0];
      return { day: 0, kind: "league" as const, clubs: [c.id], text: `EXPANSION DRAFT: the ${c.name} take ${mine.length} player${mine.length === 1 ? "" : "s"}${first ? `, first ${label(first.card)} from the ${name(first.from)}` : ""}.` };
    }),
  ];
  const { expansion: _e, ...rest } = save;
  let out: LeagueSave = {
    ...rest, clubs, settings: { ...s, basics: { ...s.basics, teams: clubs.length } },
    expansionLog: [...(save.expansionLog ?? []), { season: (save.history?.length ?? 0) + 1, clubs: fresh.map((c) => c.id), picks: picksLog }],
    news: [...news, ...save.news].slice(0, 300),
  };
  // CPU clubs, new and old, fill their holes (on Opening Day where people sign first, D-199); people fill theirs in the draft room.
  if (!cpuDraftsLast(out.settings)) out = cpuBuild(out, pool, teams);
  return touch(out);
}
