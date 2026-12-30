/**
 * Home towns for the CPU clubs (D-183): real U.S. cities, chosen near the
 * people's clubs (a regional league, with one crosstown neighbor when a city
 * sits close by) or spread across the country. Optionally renamed for the
 * town, keeping the nickname: "Northside Streetcars" in Akron becomes the
 * "Akron Streetcars". Seeded: the same league picks the same towns. A club
 * nobody placed before Opening Day gets its town then (D-196).
 */
import { Rng } from "@prime/engine";
import { isRealClubName, nicknameOf } from "@prime/league";
import { CITY_POP, placeLabel, toPlace, type Places, type RealPlace } from "../data/places.js";
import type { ClubSave, LeagueSave } from "./model.js";
import { miles } from "./rivals.js";
import { abbr } from "./league.js";

export type Spread = "near" | "country";

export function homesFor(save: LeagueSave, places: Places, how: Spread, rename: boolean): LeagueSave {
  const rng = new Rng(`${save.seed}|homes|${how}`);
  const cities = places.all.filter((p) => p.kind === "p" && p.pop >= CITY_POP);
  const homed = save.clubs.filter((c) => c.home).map((c) => c.home!);
  const people = save.clubs.filter((c) => c.human && c.home).map((c) => c.home!);
  const center = (people.length ? people : homed);
  const mid = center.length ? { lat: center.reduce((s, h) => s + h.lat, 0) / center.length, lon: center.reduce((s, h) => s + h.lon, 0) / center.length } : null;
  const need = save.clubs.filter((c) => !c.human && !c.home && !c.real);
  if (!need.length) return save;
  const taken: { lat: number; lon: number }[] = [...homed];
  const picked: RealPlace[] = [];
  const free = (p: RealPlace, gap: number) => taken.every((t) => miles(t, p) >= gap) && picked.every((t) => t.name !== p.name || t.state !== p.state);
  const take = (p: RealPlace) => { picked.push(p); taken.push(p); };
  const weigh = (xs: RealPlace[]) => xs.map((p) => ({ p, k: Math.sqrt(p.pop) * (0.4 + rng.next()) })).sort((a, b) => b.k - a.k).map((x) => x.p);

  if (how === "near" && mid) {
    // One crosstown neighbor if a city sits within 30 miles of a person's club.
    const home0 = people[0] ?? homed[0];
    if (home0) {
      const next = weigh(cities.filter((p) => { const m = miles(home0, p); return m >= 4 && m <= 30 && p.name !== home0.name; }))[0];
      if (next) take(next);
    }
    for (const reach of [450, 800, 1400, 4000]) {
      const pool = weigh(cities.filter((p) => miles(mid, p) <= reach));
      for (const p of pool) { if (picked.length >= need.length) break; if (free(p, 45)) take(p); }
      if (picked.length >= need.length) break;
    }
  } else {
    // Across the country: the bigger cities, kept well apart.
    const pool = weigh(cities.filter((p) => p.pop >= 150000 && p.lat < 50 && p.lon > -125));
    for (const gap of [300, 180, 90, 40]) {
      for (const p of pool) { if (picked.length >= need.length) break; if (free(p, gap)) take(p); }
      if (picked.length >= need.length) break;
    }
  }

  let k = 0;
  const names = new Set(save.clubs.map((c) => c.name));
  const clubs = save.clubs.map((c): ClubSave => {
    if (c.human || c.home || c.real) return c;
    const p = picked[k++];
    if (!p) return c;
    const out: ClubSave = { ...c, home: toPlace(p) };
    if (rename) {
      const name = `${p.name} ${nicknameOf(c.name)}`;
      if (name.length <= 32 && !names.has(name) && !isRealClubName(name)) { names.delete(c.name); names.add(name); out.name = name; out.abbr = abbr(name); }
    }
    return out;
  });
  return { ...save, clubs };
}

/** CPU clubs that would still be without a town. */
export const homeless = (save: LeagueSave) => save.clubs.filter((c) => !c.human && !c.home && !c.real);
/** Where Opening Day would put them, in words: with nobody's town to go by, the whole country. */
export const whereabouts = (save: LeagueSave) => (save.clubs.some((c) => c.home) ? "near yours" : "across the country");

/**
 * Opening Day (D-196): a CPU club without a home town gets one near the
 * people's clubs, so every league has a map, neighbors and divisions that
 * follow it. It keeps the name everybody has known it by.
 */
export function townsForOpeningDay(save: LeagueSave, places: Places): LeagueSave {
  const out = homesFor(save, places, "near", false);
  const moved = out.clubs.filter((c, i) => c.home && !save.clubs[i]!.home);
  if (!moved.length) return save;
  return { ...out, news: [{ day: 0, kind: "league", clubs: [], text: `The league map is set: ${moved.map((c) => `the ${nicknameOf(c.name)} in ${placeLabel(c.home)}`).join("; ")}.` }, ...out.news] };
}
