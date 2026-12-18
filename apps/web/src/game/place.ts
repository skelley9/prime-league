/**
 * Places and parks (D-099): a town's elevation and game-time weather become a
 * park's air, and the park's orientation turns the town's prevailing wind into
 * "out to left" or "in from center".
 */
import { NEUTRAL, type ParkSpec } from "@prime/parks";
import { placeLabel } from "../data/places.js";
import { uid } from "./league.js";
import type { MyPark, ParkChoice, Place } from "./model.js";
import { sceneOf } from "./identity.js";

/** Most big-league parks face home plate toward east-northeast. */
export const DEFAULT_ORIENT = 60;

/** Wind direction relative to center field, degrees (0 = blowing out to center, -45 = out to left, 180 = in). */
export function windToward(windFrom: number, orient: number): number {
  const toward = windFrom + 180 - orient;
  let d = ((toward % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return Math.round(d);
}

/**
 * Where a wind blows, in words, from its direction relative to center field
 * (0 = straight out to center, -45 = out to the left-field corner, 180 =
 * straight in). A wind blowing in toward the third-base side comes from
 * right field.
 */
export function windWhere(toward: number): string {
  const a = Math.abs(toward);
  const side = toward < 0 ? "left" : "right", from = toward < 0 ? "right" : "left";
  if (a <= 12) return "out to center";
  if (a <= 33) return `out to ${side}-center`;
  if (a <= 65) return `out to ${side} field`;
  if (a <= 115) return `across the field, toward ${side}`;
  if (a <= 157) return `in from ${from} field`;
  return "in from center";
}
/** How strong a wind is, in words. */
export function windStrength(mph: number): string {
  return mph < 0.5 ? "Calm" : mph < 6 ? "A breeze" : mph < 12 ? "Windy" : mph < 20 ? "Strong wind" : mph < 40 ? "A gale" : "Hurricane force";
}
/** Where a park's prevailing wind blows, in words. */
export function windWords(toward: number, mph: number): string {
  if (mph < 0.5) return "Still air";
  return `${mph.toFixed(mph < 10 ? 1 : 0)} mph ${windWhere(toward)}`;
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

/** The park orientation that makes a town's wind (blowing from `windFrom`) blow `toward` on the field (D-127). */
export const orientFor = (windFrom: number, toward: number) => (((Math.round(windFrom + 180 - toward) % 360) + 360) % 360);

/**
 * A built park moved to a club's town (D-128): the town's air, temperature and
 * wind strength, with the wind still blowing where it did on the field (the
 * park is turned to keep it). A club's town is where its park stands.
 */
export function siteIn(spec: ParkSpec, place: Place): ParkSpec {
  return applyPlace(spec, place, orientFor(place.windFrom, spec.wind.toward));
}

export function weatherLine(p: Place): string {
  return `${Math.round(p.elev).toLocaleString("en-US")} ft · ${Math.round(p.temp)}°F game time · ${Math.round(p.humidity)}% humidity · wind ${p.windMph.toFixed(1)} mph`;
}

/** A neutral-shaped park in a town's air: the quickest way to make a club's home town matter. */
export function parkForPlace(place: Place, name?: string, orient = DEFAULT_ORIENT): MyPark {
  const n = name ?? `${place.name.replace(/^ZIP /, "")} Field`.slice(0, 40);
  const now = Date.now();
  return { id: uid(), name: n, place, orient, spec: applyPlace({ ...structuredClone(NEUTRAL), name: n, look: { setting: sceneOf(place) } }, place, orient), created: now, updated: now };
}

export { placeLabel };

/**
 * A club moving to a new town (D-128): a built park goes with it into the new
 * town's air, and a park still named for the old town takes the new one's name.
 */
export function moveTown(home: Place | undefined, park: ParkChoice, to: Place): ParkChoice {
  if (park.kind !== "custom") return park;
  const auto = home && park.name === parkForPlace(home).name;
  const name = auto ? parkForPlace(to).name : park.name;
  return { ...park, name, spec: { ...siteIn(park.spec, to), name } };
}
