/**
 * Places and parks (D-099): a town's elevation and game-time weather become a
 * park's air, and the park's orientation turns the town's prevailing wind into
 * "out to left" or "in from center".
 */
import { NEUTRAL, type ParkSpec } from "@prime/parks";
import { compass, placeLabel } from "../data/places.js";
import { uid } from "./league.js";
import type { MyPark, Place } from "./model.js";

/** Most big-league parks face home plate toward east-northeast. */
export const DEFAULT_ORIENT = 60;

/** Wind direction relative to center field, degrees (0 = blowing out to center, -45 = out to left, 180 = in). */
export function windToward(windFrom: number, orient: number): number {
  const toward = windFrom + 180 - orient;
  let d = ((toward % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return Math.round(d);
}

/** Where a park's prevailing wind blows, in words. */
export function windWords(toward: number, mph: number): string {
  if (mph < 0.5) return "Still air";
  const a = Math.abs(toward);
  const side = toward < 0 ? "left" : "right";
  const where = a <= 15 ? "out to center" : a <= 65 ? `out to ${side}` : a <= 115 ? `across, toward ${side} field` : a <= 165 ? `in from ${toward < 0 ? "left" : "right"}` : "in from center";
  return `${mph.toFixed(mph < 10 ? 1 : 0)} mph ${where}`;
}

export function applyPlace(spec: ParkSpec, place: Place, orient: number): ParkSpec {
  return {
    ...spec,
    altitude: Math.round(place.elev),
    temp: Math.round(place.temp),
    humidity: Math.round(place.humidity),
    wind: { mph: Math.round(place.windMph * 10) / 10, toward: windToward(place.windFrom, orient) },
  };
}

export function weatherLine(p: Place): string {
  return `${Math.round(p.elev).toLocaleString("en-US")} ft · ${Math.round(p.temp)}°F game time · ${Math.round(p.humidity)}% humidity · wind from the ${compass(p.windFrom)} at ${p.windMph.toFixed(1)} mph`;
}

/** A neutral-shaped park in a town's air: the quickest way to make a club's home town matter. */
export function parkForPlace(place: Place, name?: string, orient = DEFAULT_ORIENT): MyPark {
  const n = name ?? `${place.name.replace(/^ZIP /, "")} Field`.slice(0, 40);
  const now = Date.now();
  return { id: uid(), name: n, place, orient, spec: applyPlace({ ...structuredClone(NEUTRAL), name: n }, place, orient), created: now, updated: now };
}

export { placeLabel };
