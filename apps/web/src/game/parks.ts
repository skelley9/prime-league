/**
 * A club's home park as the engine plays it: neutral, a real park-decade from
 * the catalog (its measured factors), or a custom park from the builder held to
 * the league's limit. The league's park-strength dial scales all of them.
 */
import type { ParkFactors } from "@prime/engine";
import { leagueFamily, type TeamSeason } from "@prime/draft";
import { leagueFactors, NEUTRAL, parkFactors, runFactor, scaled, SECTORS, type ParkSpec, type RealPark } from "@prime/parks";
import type { LeagueSettings } from "@prime/league";
import type { ParkChoice } from "./model.js";

/**
 * A real park-decade by key. Saves before D-121 stored the bare park id (one
 * id for every decade), which always meant its first decade: keep that.
 */
export function findRealPark(catalog: RealPark[], key: string): RealPark | undefined {
  return catalog.find((x) => x.key === key) ?? catalog.find((x) => x.key.startsWith(`${key}-`));
}

/**
 * The park a real club called home (D-208): that decade's row in the catalog, or the same park's nearest decade. Found by
 * its code, because the two sources name one park in several ways ("Fenway Park II"): by name a third of all clubs had none.
 * Undefined when the park's numbers aren't known.
 */
export function homePark(t: TeamSeason, catalog: RealPark[]): RealPark | undefined {
  const fam = leagueFamily(t.lg) === "mlb" ? "mlb" : "nel";
  const off = (p: RealPark) => Math.max(0, p.from - t.year, t.year - p.to) + (p.league === fam ? 0 : 0.5);
  const near = (xs: RealPark[]) => xs.sort((a, b) => off(a) - off(b) || a.key.localeCompare(b.key))[0];
  return (t.parkId ? near(catalog.filter((p) => p.key.startsWith(`${t.parkId}-`))) : undefined) ?? (t.park ? near(catalog.filter((p) => p.name === t.park && off(p) < 1)) : undefined);
}

/** What that park was called that year: Riverfront Stadium in 1975, where the catalog has its last name, Cinergy Field. */
export function parkThen(t: TeamSeason, p?: RealPark): string {
  const n = t.park?.replace(/ [IVX]+( in Cincinnati| West Diamond)?$/, "").replace(/ \([^)]*\)$/, "");
  return n && !n.includes("/") ? n : p?.name ?? n?.split("/")[0]!.trim() ?? "";
}

/** The park a real club plays in: its own, with that decade's numbers, or under its own name and neutral where nobody kept them. */
export function parkOfClub(t: TeamSeason, catalog: RealPark[]): ParkChoice {
  const p = homePark(t, catalog), name = parkThen(t, p);
  return p ? { kind: "real", key: p.key, name } : name ? { kind: "neutral", name } : { kind: "neutral" };
}

/** May people pick their club's park in this league? Otherwise every club keeps the one it was dealt, or they're all neutral. */
export const choosesPark = (s: LeagueSettings) => s.parks.home === "choose";
/** May that park be one they built? */
export const buildsPark = (s: LeagueSettings) => choosesPark(s) && s.parks.customParks;

/** Engine factors in outcome order K BB HBP 1B 2B 3B HR OUT. */
export function enginePark(choice: ParkChoice, s: LeagueSettings, catalog: RealPark[]): ParkFactors | null {
  if (s.parks.home === "neutral" || choice.kind === "neutral" || s.rules.parkStrength === 0) return null;
  if (choice.kind === "real") {
    const p = findRealPark(catalog, choice.key);
    if (!p) return null;
    const pf = scaled([p.f.K, p.f.BB, 1, p.f["1B"], p.f["2B"], p.f["3B"], p.f.HR, 1], s.rules.parkStrength);
    // Home runs by the batter's hand, relative to the overall HR factor (D-120), scaled by the same dial.
    const hr = p.f.HR;
    const hrByHand = p.s && hr > 0 ? { L: Math.pow(p.s.HRL / hr, s.rules.parkStrength), R: Math.pow(p.s.HRR / hr, s.rules.parkStrength) } : undefined;
    return { pf, ...(hrByHand ? { hrByHand } : {}) };
  }
  if (!s.parks.customParks) return null;
  const limit = s.parks.customParkLimit;
  const f = parkFactors(choice.spec, { limit });
  const lf = leagueFactors(f, { limit, strength: s.rules.parkStrength });
  // The builder rates homers by hand too (a short right-field porch helps lefties): play it (D-120).
  const hr = lf.pf[6]!;
  return hr > 0 ? { pf: lf.pf, hrByHand: { L: lf.pfL[6]! / hr, R: lf.pfR[6]! / hr } } : { pf: lf.pf };
}

/** Every factor the park picker shows (1 = average). Missing where the data has none. */
export interface ParkLine {
  R: number; HR: number; "1B": number; "2B": number; "3B": number; K: number; BB: number;
  LF?: number; CF?: number; RF?: number; HRL?: number; HRR?: number; LHB?: number; RHB?: number; LHP?: number; RHP?: number;
}

export function realParkLine(p: RealPark): ParkLine {
  return { ...p.f, ...(p.s ?? {}) };
}

/**
 * A built park's line from the park model: homers by field from its five fence
 * sectors (left field is the line plus half of left-center, and so on), run
 * value and homers by batter hand from its by-hand factors. The model doesn't
 * split by pitcher hand.
 */
export function customParkLine(spec: ParkSpec, limit: LeagueSettings["parks"]["customParkLimit"] = "realRange"): ParkLine {
  const f = parkFactors(spec, { limit });
  const r = Object.fromEntries(f.sectors.map((x) => [x.sector, x.ratio])) as Record<(typeof SECTORS)[number], number>;
  const raw = { LF: (r.lf + r.lcf / 2) / 1.5, CF: (r.lcf / 2 + r.cf + r.rcf / 2) / 2, RF: (r.rcf / 2 + r.rf) / 1.5 };
  // Keep the fields in step with the overall HR factor (held to the league's limit).
  const mean = (raw.LF + raw.CF + raw.RF) / 3, k = mean > 0 ? f.named.HR / mean : 1;
  return {
    R: f.runs, HR: f.named.HR, "1B": f.named["1B"], "2B": f.named["2B"], "3B": f.named["3B"], K: f.named.K, BB: f.named.BB,
    LF: raw.LF * k, CF: raw.CF * k, RF: raw.RF * k, HRL: f.named.HR_L, HRR: f.named.HR_R, LHB: runFactor(f.pfL), RHB: runFactor(f.pfR),
  };
}

export function parkName(choice: ParkChoice): string {
  return choice.kind === "neutral" ? choice.name ?? "Neutral park" : choice.name;
}

/** A park's name inside a sentence: "the Polo Grounds", "the Astrodome", "Fenway Park". */
export const parkWords = (name: string) => (/^the /i.test(name) ? `the ${name.slice(4)}` : /(Grounds|Coliseum|Oval|dome|Dome|Diamond|Pasture|Lot|Fans)( [IVX]+)?( \([^)]*\))?$/.test(name) ? `the ${name}` : name);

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
  if (choice.kind === "neutral") return choice.name ? { ...NEUTRAL, name: choice.name } : NEUTRAL;
  const p = findRealPark(catalog, choice.key);
  if (!p) return { ...NEUTRAL, name: choice.name };
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const hr = clamp(p.f.HR, 0.4, 2.2), t3 = clamp(p.f["3B"], 0.3, 3), d2 = clamp(p.f["2B"], 0.6, 1.6), r = clamp(p.f.R, 0.7, 1.4);
  const fence = Object.fromEntries(SECTORS.map((s) => {
    const alley = s === "lcf" || s === "rcf";
    return [s, Math.round(NEUTRAL.fence[s] * hr ** -0.22 * (alley || s === "cf" ? t3 ** 0.08 : 1))];
  })) as ParkSpec["fence"];
  const wallFt = Math.round(clamp(8 * d2 ** 4, 4, 40));
  const wall = Object.fromEntries(SECTORS.map((s) => [s, wallFt])) as ParkSpec["wall"];
  return { ...NEUTRAL, name: choice.name || p.name, fence, wall, foul: clamp(0.5 + (1 - r) * 1.6, 0.15, 0.95), quirk: clamp(Math.abs(t3 - 1) * 0.5, 0, 1), altitude: p.f.HR > 1.25 && p.f["3B"] > 1.2 ? 5200 : 400 };
}
