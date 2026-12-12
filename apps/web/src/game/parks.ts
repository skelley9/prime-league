/**
 * A club's home park as the engine plays it: neutral, a real park-decade from
 * the catalog (its measured factors), or a custom park from the builder held to
 * the league's limit. The league's park-strength dial scales all of them.
 */
import type { ParkFactors } from "@prime/engine";
import { leagueFactors, NEUTRAL, parkFactors, scaled, SECTORS, type ParkSpec, type RealPark } from "@prime/parks";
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

/**
 * A park to draw. A custom park is its own spec. A real park-decade has
 * measured factors but no blueprint in our data, so it gets a sketch that
 * plays the part: short fences where homers flew, deep alleys where triples
 * fell, tall walls where doubles banged, wide foul ground where runs were
 * scarce. Only for pictures; the engine uses the real factors.
 */
export function parkSpecOf(choice: ParkChoice, catalog: RealPark[]): ParkSpec {
  if (choice.kind === "custom") return choice.spec;
  if (choice.kind === "neutral") return NEUTRAL;
  const p = catalog.find((x) => x.key === choice.key);
  if (!p) return { ...NEUTRAL, name: choice.name };
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const hr = clamp(p.f.HR, 0.4, 2.2), t3 = clamp(p.f["3B"], 0.3, 3), d2 = clamp(p.f["2B"], 0.6, 1.6), r = clamp(p.f.R, 0.7, 1.4);
  const fence = Object.fromEntries(SECTORS.map((s) => {
    const alley = s === "lcf" || s === "rcf";
    return [s, Math.round(NEUTRAL.fence[s] * hr ** -0.22 * (alley || s === "cf" ? t3 ** 0.08 : 1))];
  })) as ParkSpec["fence"];
  const wallFt = Math.round(clamp(8 * d2 ** 4, 4, 40));
  const wall = Object.fromEntries(SECTORS.map((s) => [s, wallFt])) as ParkSpec["wall"];
  return { ...NEUTRAL, name: p.name, fence, wall, foul: clamp(0.5 + (1 - r) * 1.6, 0.15, 0.95), quirk: clamp(Math.abs(t3 - 1) * 0.5, 0, 1), altitude: p.f.HR > 1.25 && p.f["3B"] > 1.2 ? 5200 : 400 };
}
