/**
 * A club's home park as the engine plays it: neutral, a real park-decade from
 * the catalog (its measured factors), or a custom park from the builder held to
 * the league's limit. The league's park-strength dial scales all of them.
 */
import type { ParkFactors } from "@prime/engine";
import { leagueFactors, parkFactors, scaled, type RealPark } from "@prime/parks";
import type { LeagueSettings } from "@prime/league";
import type { ParkChoice } from "./model.js";

/** Engine factors in outcome order K BB HBP 1B 2B 3B HR OUT. */
export function enginePark(choice: ParkChoice, s: LeagueSettings, catalog: RealPark[]): ParkFactors | null {
  if (s.parks.home === "neutral" || choice.kind === "neutral" || s.rules.parkStrength === 0) return null;
  if (choice.kind === "real") {
    const p = catalog.find((x) => x.key === choice.key);
    if (!p) return null;
    const pf = [p.f.K, p.f.BB, 1, p.f["1B"], p.f["2B"], p.f["3B"], p.f.HR, 1];
    return { pf: scaled(pf, s.rules.parkStrength) };
  }
  if (!s.parks.customParks) return null;
  const limit = s.parks.customParkLimit;
  const f = parkFactors(choice.spec, { limit });
  return { pf: leagueFactors(f, { limit, strength: s.rules.parkStrength }).pf };
}

export function parkName(choice: ParkChoice): string {
  return choice.kind === "neutral" ? "Neutral park" : choice.name;
}

/** Real park-decades sorted for a picker: most-used first within each name. */
export function parkLabel(p: RealPark): string {
  return `${p.name}${p.city ? `, ${p.city}` : ""} (${p.from === p.to ? p.from : `${p.from}-${p.to}`})`;
}
