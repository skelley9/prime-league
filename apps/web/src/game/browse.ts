/**
 * Who the player list shows, and in which columns (D-100, D-198). Kept apart
 * from the table so it can be tested: tapping a starter's spot in the draft
 * room has to list pitchers, with pitching columns, whatever the list was
 * showing before.
 */
import { paceOuts, pacePa, type Card, type Filters, type Hand, type Pool, type Slot, type SlotPos } from "@prime/draft";
import type { Scouting } from "@prime/league";
import { COL, HITTING_KEYS, passes, PITCHING_KEYS, sortBy, VIEWS, visible, type StatRule } from "./columns.js";
import type { ClubSave } from "./model.js";
import { fits, type Check } from "./rules.js";

export type Role = "hitter" | "pitcher";

export interface Query {
  text: string;
  view: string;
  sort: string;
  dir: "asc" | "desc";
  role: "any" | Role;
  pos: SlotPos | "any";
  bats: Hand[];
  throws: Hand[];
  family: ("mlb" | "negro")[];
  leagues: string[];
  yearMin?: number;
  yearMax?: number;
  salMin?: number;
  salMax?: number;
  ageMin?: number;
  ageMax?: number;
  minPA?: number;
  minIP?: number;
  rules: StatRule[];
  afford: boolean;
}

export const blankQuery = (): Query => ({ text: "", view: "keyb", sort: "opsPlus", dir: "desc", role: "hitter", pos: "any", bats: [], throws: [], family: [], leagues: [], rules: [], afford: false });

/** A list that holds only some players: those for a roster spot, which says whether they hit or pitch, or a real club's own, which holds both. */
export interface Only {
  test: (c: Card) => boolean;
  positions?: SlotPos[];
  role?: Role;
}

/** Who can fill a roster spot. */
export const forSlot = (slot: Slot): Only => ({
  test: (c) => fits(c, slot),
  role: slot.group === "lineup" || slot.group === "bench" ? "hitter" : "pitcher",
  ...(slot.pos === "BN" ? {} : { positions: [slot.pos] }),
});

/** The same columns for the other kind of player. */
const TWIN: Record<string, string> = { keyb: "keyp", keyp: "keyb", bat: "pit", pit: "bat", batx: "pitx", pitx: "batx", rbat: "rpit", rpit: "rbat", glove: "keyp" };

type Shown = Pick<Query, "view" | "sort" | "dir">;

/** Open a set of columns: the sort stays if they show it, else they bring their own. */
export function openView(q: Query, id: string): Shown {
  const v = VIEWS.find((x) => x.id === id)!;
  if (q.sort === "name" || v.cols.includes(q.sort)) return { view: id, sort: q.sort, dir: q.dir };
  const c = COL.get(v.sort)!;
  return { view: id, sort: c.key, dir: c.low ? "asc" : "desc" };
}

/** The columns for a kind of player: the ones that are open, or their twin when those are for the other kind. */
export function viewFor(q: Query, role: Query["role"]): Shown {
  const v = VIEWS.find((x) => x.id === q.view);
  return role !== "any" && v?.role && v.role !== role ? openView(q, TWIN[v.id] ?? (role === "pitcher" ? "keyp" : "keyb")) : { view: q.view, sort: q.sort, dir: q.dir };
}

/** Whether a stat says anything about this kind of player (home runs hit don't, for a pitcher). */
export const suits = (key: string, role?: Role): boolean =>
  !role || (role === "pitcher" ? PITCHING_KEYS.has(key) || !HITTING_KEYS.has(key) : HITTING_KEYS.has(key) || !PITCHING_KEYS.has(key));

/**
 * The search while a roster spot is being filled: its kind of player, their
 * columns, and only the filters that mean something for them ("30 homers"
 * doesn't, for a starter's spot). The others wait in the search itself.
 */
export function forSpot(q: Query, role?: Role): Query {
  if (!role) return q;
  return {
    ...q, ...viewFor(q, role), role, pos: "any",
    rules: q.rules.filter((r) => suits(r.key, role)),
    ...(role === "pitcher" ? { minPA: undefined, bats: [] } : { minIP: undefined, throws: [] }),
  };
}

/** The players a search finds, in order. `room` is the payroll left, for "Only what I can afford". */
export function browse(pool: Pool, q: Query, o: { scouting: Scouting; only?: Only; ratings?: boolean; room?: number; exclude?: Set<string> }): { cards: Card[]; understood: string; sort: string } {
  const col = COL.get(q.sort), sort = col && visible(col, o.scouting, o.ratings) ? q.sort : "salary";
  const f: Filters = {
    text: q.text.trim() || undefined,
    role: q.role === "any" ? undefined : q.role,
    positions: o.only?.positions ?? (q.pos === "any" ? undefined : [q.pos]),
    bats: q.bats.length ? q.bats : undefined, throws: q.throws.length ? q.throws : undefined,
    family: q.family.length ? q.family : undefined, leagues: q.leagues.length ? q.leagues : undefined,
    yearMin: q.yearMin, yearMax: q.yearMax, salaryMin: q.salMin,
    salaryMax: o.room !== undefined ? Math.min(q.salMax ?? Infinity, Math.max(0, o.room)) : q.salMax,
    ageMin: q.ageMin, ageMax: q.ageMax, minPA: q.minPA, minIP: q.minIP, excludePersons: o.exclude?.size ? o.exclude : undefined,
  };
  const r = pool.search(f, null);
  let list = o.only ? r.cards.filter(o.only.test) : r.cards;
  if (q.rules.length) list = list.filter((c) => passes(c, q.rules.filter((x) => visible(COL.get(x.key)!, o.scouting, o.ratings))));
  return { cards: sortBy(list, sort, q.dir), understood: r.understood, sort };
}

/** One swap that mends a roster: the spot, the button that opens it, and what the list should show there. */
export interface Remedy {
  slot: string;
  go: string;
  ask: Pick<Query, "view" | "sort" | "dir" | "afford">;
}

/**
 * Where to start on a roster that fails a check (D-198). "Add workhorses" left
 * a new manager to work out which of 13 pitchers to give up, and for whom: the
 * soft spot is the starter with the fewest innings, and the list opens on who
 * threw the most for the money that's left. Over the cap it's the smallest
 * contract that covers the overage and leaves a few million for his
 * replacement, so the stars stay. Null when no single swap is the answer.
 */
export function remedy(check: Pick<Check, "key" | "by"> | undefined, club: ClubSave, slots: Slot[], pool: Pool): Remedy | null {
  const on = slots.flatMap((slot) => { const c = pool.byId.get(club.slots[slot.id] ?? ""); return c ? [{ slot, c }] : []; });
  const least = (list: typeof on, f: (c: Card) => number) => [...list].sort((a, b) => f(a.c) - f(b.c))[0];
  const pitch = (x: (typeof on)[number]) => forSlot(x.slot).role === "pitcher", arms = on.filter(pitch), bats = on.filter((x) => !pitch(x));
  const at = (x: (typeof on)[number] | undefined, go: string, sort?: string): Remedy | null =>
    x ? { slot: x.slot.id, go, ask: { view: pitch(x) ? "keyp" : "keyb", sort: sort ?? (pitch(x) ? "eraPlus" : "opsPlus"), dir: "desc", afford: true } } : null;
  if (check?.key === "ip") {
    const starter = least(arms.filter((x) => x.slot.group === "rotation"), paceOuts);
    return at(starter && paceOuts(starter.c) < 3 * 150 ? starter : least(arms, paceOuts), "Find a workhorse", "ip");
  }
  if (check?.key === "pa") return at(least(bats, pacePa), "Find an everyday player", "pa");
  if (check?.key === "payroll") {
    return at(least(on.filter((x) => x.c.salary >= (check.by ?? 0) + 3), (c) => c.salary) ?? least(on, (c) => -c.salary), "Find a bargain");
  }
  if (check?.key === "floor") return at(least(on, (c) => c.salary), "Find an upgrade", "salary");
  return null;
}
