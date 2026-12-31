/**
 * The club builder's working copy of a club (D-202). It saves itself as it
 * goes, so it sends only what was changed here: a club can be changed on
 * another device too, and that must not be written over with what this page
 * opened with.
 */
import { abbr } from "./league.js";
import type { ClubSave } from "./model.js";

const KEYS = ["name", "abbr", "color", "logo", "home", "park", "identity"] as const;
export type ClubEdit = Pick<ClubSave, (typeof KEYS)[number]>;
export const clubEdit = (c: ClubEdit): ClubEdit => ({ name: c.name, abbr: c.abbr, color: c.color, logo: c.logo, home: c.home, park: c.park, identity: c.identity });

/** As it would be saved: no stray spaces around the name, and always letters for the scoreboard. */
const tidy = (e: ClubEdit): ClubEdit => ({ ...e, name: e.name.trim(), abbr: e.abbr || abbr(e.name) });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What changed since `was`, ready to save. */
export function changes(d: ClubEdit, was: ClubEdit): Partial<ClubEdit> {
  const a = tidy(d), b = tidy(was), out: Partial<ClubEdit> = {};
  for (const k of KEYS) if (!same(a[k], b[k])) Object.assign(out, { [k]: a[k] });
  return out;
}

/** The working copy once the club changed underneath it, from `was` to `now`: what was changed here stays, the rest is taken. */
export function rebase(d: ClubEdit, was: ClubEdit, now: ClubEdit): ClubEdit {
  const mine = changes(d, was), left = changes(d, now), out = { ...now };
  // Something saved a moment ago comes back tidied: keep it the way it's being typed.
  for (const k of KEYS) if (k in mine || !(k in left)) Object.assign(out, { [k]: d[k] });
  return out;
}
