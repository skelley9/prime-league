/**
 * Every U.S. city, town, township and ZIP code with its elevation and
 * ballpark weather (D-099). Census Gazetteer 2024 places, NOAA 1991-2020
 * hourly climate normals. Loaded on first use of the town picker; the bigger
 * cities alone, a hundredth of it, are enough to place the CPU clubs (D-196).
 */
import { fold } from "@prime/draft";
import type { Place } from "../game/model.js";
import { dataUrl } from "./load.js";

export interface RealPlace {
  /** p = Census place, t = town or township, z = ZIP code. */
  kind: "p" | "t" | "z";
  name: string;
  state: string;
  lat: number;
  lon: number;
  elev: number;
  pop: number;
  temp: number;
  humidity: number;
  dayTemp: number;
  windMph: number;
  windFrom: number;
  windAvg: number;
  station: string;
  stationKm: number;
  /** For a ZIP: the nearest named place. */
  near?: string;
  key: string;
}

export interface Places {
  version: string;
  all: RealPlace[];
  byKey: Map<string, RealPlace>;
}

interface Doc { version: string; stations: [string, string][]; rows: string }

/** A city big enough for a CPU club: about 670 of them. */
export const CITY_POP = 60000;

const cache = new Map<string, Promise<Places>>();
function load(file: string, what: string): Promise<Places> {
  let p = cache.get(file);
  if (!p) {
    p = (async () => {
      const res = await fetch(dataUrl(file));
      if (!res.ok) throw new Error(`Couldn't load the ${what} (${res.status}).`);
      return parsePlaces((await res.json()) as Doc);
    })();
    cache.set(file, p);
    p.catch(() => cache.delete(file));
  }
  return p;
}
/** Every U.S. place and ZIP code (about 6.5 MB before compression). */
export const loadPlaces = () => load("places.json", "town list");
/** Only the cities of CITY_POP or more. */
export const loadCities = () => load("cities.json", "list of cities");

export function parsePlaces(doc: Doc): Places {
  const all: RealPlace[] = [];
  for (const line of doc.rows.split("\n")) {
    const f = line.split("\t");
    const st = doc.stations[Number(f[13])];
    const p: RealPlace = {
      kind: f[0] as RealPlace["kind"], name: f[1]!, state: f[2]!, lat: +f[3]!, lon: +f[4]!, elev: +f[5]!, pop: +f[6]!,
      temp: +f[7]!, humidity: +f[8]!, dayTemp: +f[9]!, windMph: +f[10]!, windFrom: +f[11]!, windAvg: +f[12]!,
      station: st ? `${st[0]}, ${st[1]}` : "", stationKm: +f[14]!, near: f[15] || undefined, key: "",
    };
    p.key = `${p.kind}:${p.name}:${p.state}:${p.lat}`;
    all.push(p);
  }
  return { version: doc.version, all, byKey: new Map(all.map((p) => [p.key, p])) };
}

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const STATE_BY_NAME = new Map(Object.entries(STATE_NAMES).map(([k, v]) => [fold(v), k]));

/**
 * Search by name, "name, ST", "name state", or ZIP (or its first digits).
 * Exact names first, then prefixes, then anywhere; bigger places first.
 */
export function searchPlaces(places: Places, query: string, limit = 60): RealPlace[] {
  const q = query.trim();
  if (!q) return places.all.filter((p) => p.kind !== "z").slice(0, limit);
  if (/^\d{1,5}$/.test(q)) return places.all.filter((p) => p.kind === "z" && p.name.startsWith(q)).slice(0, limit);
  let text = fold(q.replace(/,/g, " ")).replace(/\s+/g, " ").trim();
  let state: string | undefined;
  const words = text.split(" ");
  const last = words.at(-1)!.toUpperCase();
  if (words.length > 1 && STATE_NAMES[last]) { state = last; text = words.slice(0, -1).join(" "); }
  else for (const n of [2, 1]) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(" ");
    const st = STATE_BY_NAME.get(tail);
    if (st) { state = st; text = words.slice(0, -n).join(" "); break; }
  }
  const scored: [number, RealPlace][] = [];
  for (const p of places.all) {
    if (p.kind === "z" || (state && p.state !== state)) continue;
    const n = fold(p.name);
    const rank = n === text ? 0 : n.startsWith(text) ? 1 : n.includes(` ${text}`) ? 2 : n.includes(text) ? 3 : -1;
    if (rank < 0) continue;
    scored.push([rank * 1e9 - p.pop - (p.kind === "p" ? 0.5 : 0), p]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map((x) => x[1]);
}

/** The nearest named place to a point (for a pin dropped on the map). */
export function nearestPlace(places: Places, lat: number, lon: number): RealPlace | undefined {
  let best: RealPlace | undefined, bd = Infinity;
  const c = Math.cos((lat * Math.PI) / 180);
  for (const p of places.all) {
    if (p.kind === "z") continue;
    const d = (p.lat - lat) ** 2 + ((p.lon - lon) * c) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export function toPlace(p: RealPlace): Place {
  return {
    kind: "town",
    name: p.kind === "z" ? `${p.near ?? "ZIP"} ${p.name}` : p.name,
    state: p.state, lat: p.lat, lon: p.lon, elev: p.elev, temp: p.temp, humidity: p.humidity,
    windMph: p.windMph, windFrom: p.windFrom, windAvg: p.windAvg, station: p.station, pop: p.pop || undefined,
  };
}

export const placeLabel = (p?: Place) => (p ? `${p.name}${p.state ? `, ${p.state}` : ""}` : "");

/** Compass point for a bearing. */
export function compass(deg: number): string {
  const pts = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return pts[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]!;
}
