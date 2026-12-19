/**
 * Build-your-own ballpark (D-095): from a park you can draw to the outcome
 * factors the engine plays with.
 *
 * Every number here is a physical or statistical effect with a known size,
 * set so that the neutral park (`NEUTRAL`) gives exactly 1.0 everywhere and a
 * real park's shape lands near its real factors:
 *
 *   carry      Air density from altitude, temperature and humidity: a 400-ft
 *              fly carries about 22 ft farther at 5,200 ft and about 2.4 ft per
 *              10 F. Prevailing wind adds about 2 ft per mph along its direction. A
 *              humidor takes back 1.5 ft plus 20% of any extra carry.
 *   homers     The fence as drawn, slice by slice (1.5 degrees, line to
 *              line). A slice's homers are the share of fly balls that clear it: a normal tail
 *              with an 80-ft spread, set so a neutral fence passes about 11% of
 *              the flies hit that way. Each foot of wall above 8 ft acts like
 *              1.2 ft of distance. Right-handed batters pull to left.
 *   doubles    By sector: the room between the infield's reach and the fence
 *              (a 260-ft line has almost none; a deep alley more), plus balls
 *              that bang off a tall wall instead of clearing it. Thin air
 *              pushes outfielders deep: more singles and doubles fall in.
 *   triples    The alleys and center most of all, odd corners and turf.
 *   singles    Turf and a fast infield send more grounders through.
 *   strikeouts Breaking balls break less in thin air; a poor batter's eye
 *              helps the pitcher; foul ground ends at-bats before strike three.
 *   runs       Not set directly: BaseRuns on a modern league's rates with the
 *              park's outcome factors applied, per out.
 *
 * Each factor is then held inside what real parks have produced (1st to 99th
 * percentile of 3,181 major-league park-seasons). If the runs would still go
 * past history, every effect is toned down together until they don't. A design
 * beyond anything in history plays like the most extreme real park, and the
 * result says so.
 */

/** Outcome order shared with the engine: K, BB, HBP, 1B, 2B, 3B, HR, OUT. */
export const OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** The five fence points, left-field line to right-field line. */
export const SECTORS = ["lf", "lcf", "cf", "rcf", "rf"] as const;
export type Sector = (typeof SECTORS)[number];
/** Spray angle of each point, degrees from center (negative = left field). */
export const SECTOR_ANGLE: Record<Sector, number> = { lf: -45, lcf: -22.5, cf: 0, rcf: 22.5, rf: 45 };

/** The four stretches of wall between the five fence points. */
export const SEGMENTS = ["lf-lcf", "lcf-cf", "cf-rcf", "rcf-rf"] as const;
export type Segment = (typeof SEGMENTS)[number];
/**
 * How a stretch of wall runs between its two fence points (D-149):
 * "curve" bends smoothly through them (the classic bowl); "straight" is a flat
 * wall with a sharp corner at each point (old city-block parks); "step" is two
 * flat walls with a jog halfway, in or out (a notch, a jutting bullpen corner).
 */
export type WallShape = "curve" | "straight" | "step";
export type Shape = Partial<Record<Segment, WallShape>>;

export type Roof = "open" | "retractable" | "dome";
export type Surface = "grass" | "turf";
export type Infield = "slow" | "normal" | "fast";
export type Backdrop = "poor" | "average" | "great";
/** The grandstand (D-175): how many decks, and whether they wrap the outfield. */
export type Stands = "bleachers" | "single" | "double" | "triple" | "bowl";
/**
 * How much of the prevailing wind reaches the field past the stands (D-175).
 * Two decks down the lines (and unset) is the usual park the town wind is read
 * against; open bleachers let more in, tall decks and a closed bowl block it.
 */
export const STAND_SHIELD: Record<Stands, number> = { bleachers: 1.15, single: 1.08, double: 1, triple: 0.9, bowl: 0.75 };
export const STANDS_LABEL: Record<Stands, string> = { bleachers: "Bleachers", single: "One deck", double: "Two decks", triple: "Three decks", bowl: "Enclosed bowl" };
/** The share of the wind the stands let onto the field (a bad value reads as two decks). */
export const shieldOf = (p: Pick<ParkSpec, "stands">) => STAND_SHIELD[p.stands as Stands] ?? 1;

export interface ParkSpec {
  name: string;
  /** Fence distance from home plate, ft. */
  fence: Record<Sector, number>;
  /** Wall height, ft. */
  wall: Record<Sector, number>;
  /** How each stretch of wall runs between its points (D-149); unset is a curve. Changes homers and the gaps like the distances do. */
  shape?: Shape;
  /** Elevation, ft above sea level. */
  altitude: number;
  roof: Roof;
  /** Average game-time temperature, F (open air). */
  temp: number;
  /** Average relative humidity, %. */
  humidity: number;
  /** Prevailing wind: speed in mph and the direction it blows toward, degrees from center field (0 = out to center, -45 = out to left, 180 = in from center). */
  wind: { mph: number; toward: number };
  /** Balls stored in a humidor. */
  humidor: boolean;
  surface: Surface;
  infield: Infield;
  /** Foul territory, 0 (almost none) to 1 (vast); 0.5 is average. */
  foul: number;
  /** Odd angles, nooks and caroms, 0 (symmetric bowl) to 1 (a carom maze). */
  quirk: number;
  backdrop: Backdrop;
  /** Seats (D-131). How many fans fit; fills the stands in the drawing and caps the crowd. Never changes how the park plays. */
  seats?: number;
  /** The grandstand (D-175): decks block the wind (STAND_SHIELD). Unset is two decks. */
  stands?: Stands;
  /** How it looks (D-132). Paint and finish only, except a center-field hill and bullpens in foul ground, which add odd bounces. */
  look?: ParkLook;
}

export interface ParkLook {
  /** Seat color, a hex like "#2f5f86"; the upper deck is a shade darker. */
  seats?: string;
  /** The outfield wall's finish. */
  wall?: "padded" | "ivy" | "brick" | "wood" | "chainlink";
  /** Foul poles: their paint, or a screen (a net wing on the fair side). */
  poles?: "yellow" | "orange" | "white" | "screen";
  /** How the grass is mowed. */
  mow?: "diagonal" | "stripes" | "checker" | "diamonds" | "rings" | "plain";
  /** Bullpens behind the outfield fence, in foul ground down the lines (in play), or none to see. */
  bullpens?: "behind" | "foul" | "none";
  /** A grassy incline in deep center, in play (with a flagpole). */
  hill?: boolean;
  /** Football yard lines across the outfield, from a field the park shares. */
  gridiron?: boolean;
  /** Words painted behind home plate and lit on the scoreboard (40 letters). */
  brand?: string;
  /** What surrounds the park (D-150): the neighborhood in the drawing. Never changes how it plays. Unset: Main Street. */
  setting?: Setting;
}

export type Setting = "town" | "downtown" | "waterfront" | "farm" | "desert" | "woods" | "mountains";

/** Odd bounces from the park's shape plus a hill or bullpens in play (D-132), 0 to 1. */
export const quirkOf = (p: ParkSpec) => Math.min(1, Math.max(0, p.quirk + (p.look?.hill ? 0.15 : 0) + (p.look?.bullpens === "foul" ? 0.05 : 0)));

/** The neutral park: every factor exactly 1. */
export const NEUTRAL: ParkSpec = {
  name: "Neutral Grounds",
  fence: { lf: 330, lcf: 375, cf: 400, rcf: 375, rf: 330 },
  wall: { lf: 8, lcf: 8, cf: 8, rcf: 8, rf: 8 },
  altitude: 400, roof: "open", temp: 72, humidity: 55, wind: { mph: 0, toward: 0 }, humidor: false,
  surface: "grass", infield: "normal", foul: 0.5, quirk: 0, backdrop: "average",
};

/** Limits on what can be built (the most extreme real parks, with a little room). */
export const LIMITS = {
  fenceLine: [250, 380], fenceAlley: [300, 470], fenceCenter: [330, 510], wall: [3, 50],
  altitude: [0, 7500], temp: [45, 100], humidity: [10, 95], wind: [0, 20],
} as const;

/**
 * What can be built with the league's limits off (D-103): anything a person
 * could want to try, from a 150-ft Little League poke to a 900-ft canyon, a
 * 200-ft wall, the Dead Sea to the top of Everest, and hurricane wind. The
 * model plays it exactly as its physics says.
 */
export const LIMITS_OFF = {
  fenceLine: [150, 700], fenceAlley: [150, 800], fenceCenter: [150, 900], wall: [0, 200],
  altitude: [-1400, 29000], temp: [-20, 130], humidity: [0, 100], wind: [0, 100],
} as const;

/** How a league holds custom parks: inside real history, half of it, or not at all. */
export type ParkLimit = "realRange" | "mild" | "off";

/**
 * With limits off nothing is held (D-103). The physics bounds itself (homers
 * top out near 9x, when every fly ball clears; strikeouts stay above a
 * quarter even at the top of Everest), and the engine renormalizes its
 * weights, so every factor is a valid probability. The only guard is
 * arithmetic: factors stay finite and never negative.
 */
const finite = (x: number) => (Number.isFinite(x) ? Math.max(x, 0) : 1);

/** Real range of each factor: 1st and 99th percentile of major-league park-seasons with 60+ games. */
export const REAL_RANGE: Record<"R" | "HR" | "2B" | "3B" | "1B" | "K" | "BB", [number, number]> = {
  R: [0.871, 1.202], HR: [0.41, 1.913], "2B": [0.803, 1.235], "3B": [0.564, 1.659],
  "1B": [0.947, 1.08], K: [0.874, 1.117], BB: [0.948, 1.049],
};

// --- constants ----------------------------------------------------------

/** Carry gained per unit drop in relative air density, ft (about 27 ft, 7%, at 5,200 ft). */
const CARRY_PER_DENSITY = 160;
/** Carry per mph of prevailing wind along the ball's path, ft (a steady 1 mph is worth ~3 ft; prevailing winds vary game to game). */
const CARRY_PER_MPH = 2;
/** Each foot of wall above (or below) 8 ft acts like this many ft of distance. */
const WALL_FT = 1.2;
const BASE_WALL = 8;
/** Spread of fly-ball distances, ft, and the neutral fence's place in that tail (z = 1.23: 11% clear). */
const FLY_SD = 80;
const FLY_Z0 = 1.23;
/**
 * Where home-run-caliber flies go, by spray angle, for a right-handed batter:
 * peaked toward left-center (he pulls), with some to every part of the park.
 * A left-handed batter mirrors it.
 */
const sprayR = (deg: number) => Math.exp(-(((deg + 12) / 24) ** 2)) + 0.12;
/** Angles the fence is evaluated at (1.5-degree slices, foul line to foul line). */
const ANGLES = Array.from({ length: 60 }, (_, k) => -45 + 0.75 + 1.5 * k);
/** Share of plate appearances taken left-handed. */
const LEFT_SHARE = 0.44;
/** League rates per PA the factors are applied to (modern). */
const BASE_RATES = [0.225, 0.085, 0.01, 0.14, 0.044, 0.0045, 0.037, 0] as number[];
BASE_RATES[7] = 1 - BASE_RATES.reduce((a, b) => a + b, 0);
/** Of the fly balls a tall wall keeps in the park, the share that become doubles. */
const WALL_TO_2B = 0.5;
/**
 * Doubles by where they land: down the lines, in the alleys, in center. A
 * sector's doubles grow with the room between the infield's reach (200 ft) and
 * its fence: a 260-ft line has almost none (those balls are homers or fly
 * outs), a deep alley has more.
 */
const DOUBLE_SPRAY: Record<Sector, number> = { lf: 0.25, lcf: 0.2, cf: 0.1, rcf: 0.2, rf: 0.25 };
const TRIPLE_SPRAY: Record<Sector, number> = { lf: 0.1, lcf: 0.3, cf: 0.2, rcf: 0.3, rf: 0.1 };
const REACH = 200;

// --- air and carry ------------------------------------------------------

/** Air density relative to sea level at 59 F, dry. */
export function airDensity(altitude: number, temp: number, humidity: number): number {
  const pressure = Math.exp(-altitude / 27_500);
  const thermal = 518.67 / (459.67 + temp);
  // Water vapor is lighter than air: humid air is up to ~1% thinner in summer heat.
  const vapor = 1 - 0.01 * (humidity / 100) * Math.exp((temp - 80) / 30);
  return pressure * thermal * vapor;
}

/** Game-time temperatures spread about the season's average this much, F (one standard deviation). */
const GAME_TEMP_SD = 9;
/** A retractable roof stays open between these, F (D-176). */
export const ROOF_OPEN_F: readonly [number, number] = [60, 85];
const phi = (z: number) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);

/**
 * A retractable roof opens by the weather (D-176): it is open for a game whose
 * temperature falls between 60 and 85 F, with game temperatures spread about
 * the park's average. Returns the share of games played open and the average
 * temperature of those games.
 */
export function roofOpen(p: Pick<ParkSpec, "roof" | "temp">): { share: number; temp: number } {
  if (p.roof === "dome") return { share: 0, temp: 72 };
  if (p.roof !== "retractable") return { share: 1, temp: p.temp };
  const a = (ROOF_OPEN_F[0] - p.temp) / GAME_TEMP_SD, b = (ROOF_OPEN_F[1] - p.temp) / GAME_TEMP_SD;
  const share = Math.max(0, tail(a) - tail(b));
  // The open games' average: a normal cut to the open window.
  const temp = share > 1e-9 ? p.temp + GAME_TEMP_SD * (phi(a) - phi(b)) / share : 72;
  return { share, temp };
}

/** Game conditions after the roof and the stands: a dome is 72 F with still air; a retractable roof mixes open games and closed ones by the weather (D-176); the decks let in their share of the wind (D-175). */
export function conditions(p: ParkSpec): { temp: number; humidity: number; wind: number; toward: number } {
  if (p.roof === "dome") return { temp: 72, humidity: 50, wind: 0, toward: 0 };
  const mph = p.wind.mph * shieldOf(p);
  if (p.roof === "retractable") {
    const o = roofOpen(p);
    return { temp: o.share * o.temp + (1 - o.share) * 72, humidity: o.share * p.humidity + (1 - o.share) * 50, wind: o.share * mph, toward: p.wind.toward };
  }
  return { temp: p.temp, humidity: p.humidity, wind: mph, toward: p.wind.toward };
}

export interface Carry {
  /** From elevation alone, ft (vs. the neutral park). */
  altitude: number;
  /** From temperature and humidity, ft. */
  weather: number;
  /** Humidor, ft (zero or negative). */
  humidor: number;
  /** Wind along each sector, ft. */
  wind: Record<Sector, number>;
  /** Wind after the roof: mph and the direction it blows toward. */
  windMph: number;
  toward: number;
}

export function carry(p: ParkSpec): Carry {
  const c = conditions(p), n = conditions(NEUTRAL);
  const rho0 = airDensity(NEUTRAL.altitude, n.temp, n.humidity);
  const altitude = CARRY_PER_DENSITY * (1 - airDensity(p.altitude, n.temp, n.humidity) / rho0);
  const total = CARRY_PER_DENSITY * (1 - airDensity(p.altitude, c.temp, c.humidity) / rho0);
  const weather = total - altitude;
  const humidor = p.humidor ? -(1.5 + 0.2 * Math.max(total, 0)) : 0;
  const wind = Object.fromEntries(SECTORS.map((s) => [s, windAlong(c.wind, c.toward, SECTOR_ANGLE[s])])) as Record<Sector, number>;
  return { altitude, weather, humidor, wind, windMph: c.wind, toward: c.toward };
}

/** Carry from the wind for a ball hit at spray angle `deg`, ft. */
function windAlong(mph: number, toward: number, deg: number): number {
  return CARRY_PER_MPH * mph * Math.cos(((deg - toward) * Math.PI) / 180);
}

// --- fences --------------------------------------------------------------

/** Standard normal upper tail. */
function tail(z: number): number {
  // Abramowitz-Stegun 7.1.26 on erfc; |error| < 1.5e-7.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

/** Share of fly balls hit at angle `deg` that clear a fence `d` ft away (effective), relative to the neutral park. */
function clearsAt(deg: number, d: number): number {
  const mu = fenceAt(NEUTRAL.fence, deg) - FLY_Z0 * FLY_SD;
  return tail((d - mu) / FLY_SD) / tail(FLY_Z0);
}

export interface SectorHr {
  sector: Sector;
  /** Effective distance at the sector's point: fence, plus the wall, less the carry. */
  effective: number;
  /** Homers to this sector (its 22.5-degree slice) vs. the neutral park. */
  ratio: number;
  /** Homers the wall keeps in there, vs. an 8-ft wall (as a share of the neutral park's homers). */
  keptIn: number;
}

/** One 1.5-degree slice of the fence. */
interface Slice { deg: number; ratio: number; keptIn: number }

function slices(p: ParkSpec, c: Carry): Slice[] {
  const air = c.altitude + c.weather + c.humidor;
  return ANGLES.map((deg) => {
    const fence = fenceAt(p.fence, deg, p.shape), lift = air + windAlong(c.windMph, c.toward, deg);
    const ratio = clearsAt(deg, fence + WALL_FT * (wallAt(p.wall, deg) - BASE_WALL) - lift);
    return { deg, ratio, keptIn: Math.max(0, clearsAt(deg, fence - lift) - ratio) };
  });
}

export function sectorHomers(p: ParkSpec, c: Carry = carry(p)): SectorHr[] {
  const sl = slices(p, c);
  const air = c.altitude + c.weather + c.humidor;
  return SECTORS.map((s) => {
    const mid = SECTOR_ANGLE[s];
    const mine = sl.filter((x) => Math.abs(x.deg - mid) <= 11.25);
    const mean = (f: (x: Slice) => number) => mine.reduce((t, x) => t + f(x), 0) / mine.length;
    const effective = p.fence[s] + WALL_FT * (p.wall[s] - BASE_WALL) - air - c.wind[s];
    return { sector: s, effective, ratio: mean((x) => x.ratio), keptIn: mean((x) => x.keptIn) };
  });
}

/** Wall height at a spray angle, linear between the five points. */
export function wallAt(wall: Record<Sector, number>, deg: number): number {
  const xs = SECTORS.map((s) => SECTOR_ANGLE[s]);
  const a = Math.min(Math.max(deg, -45), 45);
  let i = 0;
  while (i < 3 && a > xs[i + 1]!) i++;
  const t = (a - xs[i]!) / 22.5;
  return wall[SECTORS[i]!] * (1 - t) + wall[SECTORS[i + 1]!] * t;
}

// --- the field ----------------------------------------------------------

/** Distance along a ray at `deg` to the straight line through two polar points (degrees from center, ft). */
function rayToLine(deg: number, a1: number, r1: number, a2: number, r2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const px = r1 * Math.sin(rad(a1)), py = r1 * Math.cos(rad(a1));
  const qx = r2 * Math.sin(rad(a2)) - px, qy = r2 * Math.cos(rad(a2)) - py;
  const dx = Math.sin(rad(deg)), dy = Math.cos(rad(deg));
  const den = dx * qy - dy * qx;
  if (Math.abs(den) < 1e-9) return Math.min(r1, r2);
  return (px * qy - py * qx) / den;
}

/** Fence distance at any spray angle (degrees): through the five points, each stretch curved, straight or stepped (D-149). */
export function fenceAt(fence: Record<Sector, number>, angle: number, shape?: Shape): number {
  const xs = SECTORS.map((s) => SECTOR_ANGLE[s]), ys = SECTORS.map((s) => fence[s]);
  const a = Math.min(Math.max(angle, -45), 45);
  let i = 0;
  while (i < 3 && a > xs[i + 1]!) i++;
  const kind = shape?.[SEGMENTS[i]!] ?? "curve";
  if (kind === "straight") return rayToLine(a, xs[i]!, ys[i]!, xs[i + 1]!, ys[i + 1]!);
  if (kind === "step") {
    // Flat to the halfway angle at the first point's depth, a jog, then flat at the second's.
    const mid = (xs[i]! + xs[i + 1]!) / 2;
    return a <= mid ? rayToLine(a, xs[i]!, ys[i]!, mid, ys[i]!) : rayToLine(a, mid, ys[i + 1]!, xs[i + 1]!, ys[i + 1]!);
  }
  // Catmull-Rom with mirrored end points.
  const y = (k: number) => ys[Math.min(Math.max(k, 0), 4)]! + (k < 0 ? ys[0]! - ys[1]! : k > 4 ? ys[4]! - ys[3]! : 0);
  const t = (a - xs[i]!) / 22.5;
  const p0 = y(i - 1), p1 = y(i), p2 = y(i + 1), p3 = y(i + 2);
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/** Fair territory inside the fence, sq ft. */
export function fairArea(fence: Record<Sector, number>, shape?: Shape): number {
  const n = 180, h = (Math.PI / 2) / n;
  let a = 0;
  for (let k = 0; k < n; k++) {
    const r = fenceAt(fence, -45 + (k + 0.5) * (90 / n), shape);
    a += 0.5 * r * r * h;
  }
  return a;
}

// --- factors ------------------------------------------------------------

export interface Effect {
  /** What drives it, in plain words. */
  label: string;
  /** What it does, in plain words. */
  detail: string;
}

export interface ParkFactors {
  /** Multiplicative factors in OUTCOMES order (OUT = 1), all batters. */
  pf: number[];
  /** Left- and right-handed batters. */
  pfL: number[];
  pfR: number[];
  /** Run factor (from the outcome factors). */
  runs: number;
  /** Named factors for display. */
  named: Record<"R" | "HR" | "2B" | "3B" | "1B" | "K" | "BB" | "HR_L" | "HR_R", number>;
  /** Factors held inside the real range, with the raw value. */
  clamped: { factor: string; raw: number; held: number }[];
  carry: Carry;
  sectors: SectorHr[];
  /** Fair territory vs. the neutral park. */
  area: number;
  effects: Effect[];
}

const pct = (x: number) => `${x >= 1 ? "+" : "-"}${Math.abs(Math.round((x - 1) * 100))}%`;
const ft = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(Math.round(x))} ft`;

/** Runs per out by BaseRuns for per-PA rates in OUTCOMES order. */
export function runsPerOut(r: number[]): number {
  const [k, bb, hbp, s, d, t, hr, out] = r as [number, number, number, number, number, number, number, number];
  const h = s + d + t + hr, tb = s + 2 * d + 3 * t + 4 * hr;
  const A = h + bb + hbp - hr;
  const B = (1.4 * tb - 0.6 * h - 3 * hr + 0.1 * (bb + hbp)) * 1.1;
  const C = k + out;
  return (A * B / (B + C) + hr) / C;
}

/** Run factor of outcome factors (in OUTCOMES order) on a modern league's rates. */
export function runFactor(pf: number[]): number {
  const w = BASE_RATES.map((b, i) => b * pf[i]!);
  const s = w.reduce((a, b) => a + b, 0);
  return runsPerOut(w.map((x) => x / s)) / runsPerOut(BASE_RATES);
}

export function parkFactors(p: ParkSpec, opts: { limit?: ParkLimit } = {}): ParkFactors {
  const off = opts.limit === "off";
  const c = carry(p);
  const sectors = sectorHomers(p, c);
  const sl = slices(p, c);
  const side = (spray: (deg: number) => number) => {
    let w = 0, hr = 0, kept = 0;
    for (const x of sl) { const k = spray(x.deg); w += k; hr += k * x.ratio; kept += k * x.keptIn; }
    return { hr: hr / w, kept: kept / w };
  };
  const L = side((d) => sprayR(-d)), R = side(sprayR);
  const area = fairArea(p.fence, p.shape) / fairArea(NEUTRAL.fence);
  const room = (s: Sector) => Math.max(p.fence[s] - REACH, 5) / (NEUTRAL.fence[s] - REACH);
  const gapDoubles = SECTORS.reduce((t, s) => t + DOUBLE_SPRAY[s] * room(s) ** 0.7, 0);
  const gapTriples = SECTORS.reduce((t, s) => t + TRIPLE_SPRAY[s] * room(s) ** 1.6, 0);
  const air = c.altitude + c.weather + c.humidor;
  const thin = Math.max(air, 0);

  // Everything but the fences, shared by both sides.
  const turf = p.surface === "turf";
  const foul = p.foul - 0.5;
  const hitsFoul = 1 - 0.07 * foul;
  const back = p.backdrop === "poor" ? { k: 1.04, bb: 0.99, hr: 0.98 } : p.backdrop === "great" ? { k: 0.97, bb: 1, hr: 1 } : { k: 1, bb: 1, hr: 1 };
  const single = area ** 0.12 * (1 + 0.004 * thin) * (turf ? 1.02 : 1) * (p.infield === "fast" ? 1.015 : p.infield === "slow" ? 0.985 : 1) * hitsFoul;
  const triple = gapTriples * (1 + 0.02 * thin) * (1 + 0.3 * quirkOf(p)) * (turf ? 1.12 : 1) * hitsFoul;
  const k = (1 - 0.0045 * Math.max(c.altitude, 0)) * back.k * hitsFoul * (1 - 0.05 * foul);
  const bb = (1 + 0.0015 * Math.max(c.altitude, 0)) * back.bb * hitsFoul;
  const doubleBase = gapDoubles * (1 + 0.006 * thin) * (1 + 0.06 * quirkOf(p)) * (turf ? 1.05 : 1) * hitsFoul;
  const build = (s: { hr: number; kept: number }) => {
    const wallDoubles = (WALL_TO_2B * BASE_RATES[6]! * s.kept) / BASE_RATES[4]!;
    return [k, bb, 1, single, doubleBase * (1 + wallDoubles), triple, s.hr * back.hr * hitsFoul, 1];
  };
  const rawL = build(L), rawR = build(R);
  const raw = rawL.map((x, i) => LEFT_SHARE * x + (1 - LEFT_SHARE) * rawR[i]!);

  // Hold each factor inside history.
  const clamped: ParkFactors["clamped"] = [];
  const IDX: [keyof typeof REAL_RANGE, number][] = [["K", 0], ["BB", 1], ["1B", 3], ["2B", 4], ["3B", 5], ["HR", 6]];
  const hold = (v: number[], note: boolean) => {
    const out = v.slice();
    for (const [name, i] of IDX) {
      if (off) { out[i] = finite(out[i]!); continue; }
      const [lo, hi] = REAL_RANGE[name];
      const held = Math.min(Math.max(out[i]!, lo), hi);
      if (note && Math.abs(held - out[i]!) > 1e-9) clamped.push({ factor: name, raw: out[i]!, held });
      out[i] = held;
    }
    return out;
  };
  let pf = hold(raw, true);
  // The sides keep their split around the held average.
  const keep = (v: number[]) => hold(v.map((x, i) => (raw[i]! > 0 ? (x * pf[i]!) / raw[i]! : x)), false);
  let pfL = keep(rawL), pfR = keep(rawR);
  // Runs past history: every factor moves toward neutral together (in log
  // space) until the park scores exactly at the edge of the real range.
  let runs = runFactor(pf);
  const [rlo, rhi] = REAL_RANGE.R;
  if (!off && (runs < rlo || runs > rhi)) {
    const target = runs > rhi ? rhi : rlo;
    let lo = 0, hi = 1;
    for (let it = 0; it < 50; it++) {
      const mid = (lo + hi) / 2;
      const r = runFactor(scaled(pf, mid));
      if ((runs > rhi && r > target) || (runs < rlo && r < target)) hi = mid; else lo = mid;
    }
    clamped.push({ factor: "R", raw: runs, held: target });
    pf = scaled(pf, lo); pfL = scaled(pfL, lo); pfR = scaled(pfR, lo);
    runs = runFactor(pf);
  }

  // In plain words.
  const effects: Effect[] = [];
  if (Math.abs(c.altitude) >= 1) effects.push({ label: `Elevation ${Math.round(p.altitude).toLocaleString("en-US")} ft`, detail: `Thinner air: fly balls carry ${ft(c.altitude)}${c.altitude > 3 ? `, breaking balls flatten (strikeouts ${pct(1 - 0.0045 * c.altitude)})` : ""}.` });
  if (Math.abs(c.weather) >= 1) effects.push({ label: p.roof === "dome" ? "Climate control" : `${Math.round(conditions(p).temp)} F, ${Math.round(conditions(p).humidity)}% humidity`, detail: `${c.weather > 0 ? "Warm" : "Heavy"} air: fly balls carry ${ft(c.weather)}.` });
  if (p.roof === "retractable") { const o = roofOpen(p); effects.push({ label: "Retractable roof", detail: `Open for about ${Math.round(o.share * 100)}% of games (60 to 85 F at game time); closed, it plays at 72 F with still air.` }); }
  if (p.humidor) effects.push({ label: "Humidor", detail: `Balls kept at a steady humidity lose ${ft(c.humidor).replace("-", "")} of carry.` });
  const cw = conditions(p);
  if (cw.wind >= 1) {
    const best = SECTORS.reduce((a, s) => (c.wind[s] > c.wind[a] ? s : a), "cf" as Sector);
    const worst = SECTORS.reduce((a, s) => (c.wind[s] < c.wind[a] ? s : a), "cf" as Sector);
    const sh = shieldOf(p);
    effects.push({ label: `Wind ${Math.round(cw.wind)} mph`, detail: `${sh !== 1 ? `${p.stands === "bowl" ? "The enclosed bowl blocks" : p.stands === "triple" ? "Three decks block" : "Open stands let in"} ${Math.round(Math.abs(sh - 1) * 100)}% ${sh > 1 ? "more" : "of the"} wind. ` : ""}${c.wind[best] > 1 ? `Carries balls to ${SECTOR_NAME[best]} ${ft(c.wind[best])}` : ""}${c.wind[best] > 1 && c.wind[worst] < -1 ? "; " : ""}${c.wind[worst] < -1 ? `knocks down balls to ${SECTOR_NAME[worst]} ${ft(c.wind[worst])}` : ""}.` });
  }
  for (const s of sectors) {
    const wallFt = WALL_FT * (p.wall[s.sector] - BASE_WALL);
    if (Math.abs(s.ratio - 1) >= 0.15)
      effects.push({ label: `${SECTOR_NAME[s.sector][0]!.toUpperCase()}${SECTOR_NAME[s.sector].slice(1)}: ${p.fence[s.sector]} ft, ${p.wall[s.sector]} ft wall`, detail: `Plays like ${Math.round(s.effective)} ft${Math.abs(wallFt) >= 6 ? ` (the wall is worth ${ft(wallFt)})` : ""}: homers there ${pct(s.ratio)}.` });
  }
  const wall2B = (rawL[4]! * LEFT_SHARE + rawR[4]! * (1 - LEFT_SHARE)) / doubleBase;
  if (wall2B > 1.03) effects.push({ label: "Wall balls", detail: `Drives that would clear an 8-ft wall bang off it instead: doubles ${pct(wall2B)}.` });
  if (Math.abs(gapDoubles - 1) >= 0.03 || Math.abs(gapTriples - 1) >= 0.05) effects.push({ label: `Outfield ${Math.round(fairArea(p.fence, p.shape) / 1000)}k sq ft`, detail: `${gapTriples > 1 ? "Deep" : "Shallow"} gaps and corners: doubles ${pct(gapDoubles)}, triples ${pct(gapTriples)}.` });
  if (quirkOf(p) >= 0.15) effects.push({ label: p.look?.hill ? "A hill in center" : "Odd corners", detail: `${p.look?.hill ? "The incline and its flagpole, " : ""}${p.look?.bullpens === "foul" ? "bullpens in play, " : ""}caroms and nooks: triples ${pct(1 + 0.3 * quirkOf(p))}.` });
  if (turf) effects.push({ label: "Artificial turf", detail: "Grounders skip through and balls bounce past outfielders: singles +2%, doubles +5%, triples +12%." });
  if (p.infield !== "normal" && !turf) effects.push({ label: p.infield === "fast" ? "Fast infield" : "Slow infield", detail: `Grounders ${p.infield === "fast" ? "get through" : "die in the grass"}: singles ${p.infield === "fast" ? "+2%" : "-2%"}.` });
  if (Math.abs(foul) >= 0.1) effects.push({ label: foul > 0 ? "Big foul ground" : "Little foul ground", detail: `${foul > 0 ? "Foul pops get caught" : "Foul pops land in the seats"}: hits ${pct(hitsFoul)}, strikeouts ${pct(hitsFoul * (1 - 0.05 * foul))}.` });
  if (p.backdrop !== "average") effects.push({ label: p.backdrop === "poor" ? "Poor batter's eye" : "Clean batter's eye", detail: `Strikeouts ${pct(back.k)}.` });
  if (off) {
    // Nothing is held, but say when a design goes past anything real.
    for (const [name, i] of [["R", -1], ["HR", 6], ["2B", 4], ["3B", 5], ["K", 0]] as const) {
      const v = i < 0 ? runs : pf[i]!;
      const [lo, hi] = REAL_RANGE[name];
      if (v > hi || v < lo) effects.push({ label: `Past history: ${name === "R" ? "runs" : name}`, detail: `Plays ${pct(v)} on ${name === "R" ? "runs" : name}; no real park has gone past ${pct(v > hi ? hi : lo)}. No limits: the sim plays it exactly like this.` });
    }
  }
  for (const x of clamped)
    effects.push(x.factor === "R"
      ? { label: "Held to history: runs", detail: `This design would score ${pct(x.raw)} runs; no real park has gone past ${pct(x.held)}, so all its effects are toned down until it scores that.` }
      : { label: `Held to history: ${x.factor}`, detail: `This design would play ${pct(x.raw)} on ${x.factor}; no real park has gone past ${pct(x.held)}, so it plays at that.` });

  const named = {
    R: runs, HR: pf[6]!, "2B": pf[4]!, "3B": pf[5]!, "1B": pf[3]!, K: pf[0]!, BB: pf[1]!, HR_L: pfL[6]!, HR_R: pfR[6]!,
  };
  return { pf, pfL, pfR, runs, named, clamped, carry: c, sectors, area, effects };
}

export const SECTOR_NAME: Record<Sector, string> = { lf: "the left-field line", lcf: "left-center", cf: "center", rcf: "right-center", rf: "the right-field line" };

/**
 * Scale a park's effects by the league's park-strength setting (0 = neutral,
 * 1 = as built, 1.5 = exaggerated), in log space.
 */
export function scaled(pf: number[], strength: number): number[] {
  // A factor of 0 (a 200-ft wall allows no homers) stays 0 at any strength above 0.
  return pf.map((x) => (strength === 0 ? 1 : x <= 0 ? 0 : Math.exp(Math.log(x) * strength)));
}

/**
 * The factors a league plays a park with: its custom-park limit ("mild" halves
 * every effect, in log space) and its park-strength dial.
 */
export function leagueFactors(f: ParkFactors, opts: { limit?: ParkLimit; strength?: number } = {}): { pf: number[]; pfL: number[]; pfR: number[]; runs: number } {
  const k = (opts.limit === "mild" ? 0.5 : 1) * (opts.strength ?? 1);
  const pf = scaled(f.pf, k);
  return { pf, pfL: scaled(f.pfL, k), pfR: scaled(f.pfR, k), runs: runFactor(pf) };
}
