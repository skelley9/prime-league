/**
 * The U.S. map projection: Albers equal-area for the lower 48, with Alaska and
 * Hawaii as insets (the usual "Albers USA" layout), in a 960 x 560 box. Both
 * directions, so a tap on the map becomes a latitude and longitude.
 */
const R = Math.PI / 180;

interface Region {
  id: "48" | "AK" | "HI";
  p1: number; p2: number; lon0: number; lat0: number;
  k: number; tx: number; ty: number;
  /** Screen box that belongs to the region, for taps. */
  box: [number, number, number, number];
  /** Geographic bounds, to decide which region projects a point. */
  geo: [number, number, number, number];
}

function consts(r: Region) {
  const n = (Math.sin(r.p1 * R) + Math.sin(r.p2 * R)) / 2;
  const C = Math.cos(r.p1 * R) ** 2 + 2 * n * Math.sin(r.p1 * R);
  const rho0 = Math.sqrt(C - 2 * n * Math.sin(r.lat0 * R)) / n;
  return { n, C, rho0 };
}

export const MAP_W = 960, MAP_H = 560;

const REGIONS: Region[] = [
  { id: "48", p1: 29.5, p2: 45.5, lon0: -96, lat0: 38.5, k: 1100, tx: 505, ty: 262, box: [0, 0, 960, 450], geo: [24, 50, -125, -66] },
  { id: "AK", p1: 55, p2: 65, lon0: -154, lat0: 60, k: 380, tx: 150, ty: 468, box: [0, 390, 300, 560], geo: [51, 72, -190, -129] },
  { id: "HI", p1: 8, p2: 18, lon0: -157, lat0: 20.3, k: 1100, tx: 340, ty: 505, box: [270, 450, 440, 560], geo: [18.5, 22.5, -161, -154] },
];
const C = new Map(REGIONS.map((r) => [r.id, consts(r)]));

function regionFor(lat: number, lon: number): Region | undefined {
  if (lon > 100) lon -= 360;
  return REGIONS.find((r) => lat >= r.geo[0] && lat <= r.geo[1] && lon >= r.geo[2] && lon <= r.geo[3]) ?? (lat > 50 ? REGIONS[1] : lat < 24 && lon < -150 ? REGIONS[2] : REGIONS[0]);
}

export function project(lat: number, lon: number): [number, number] {
  if (lon > 100) lon -= 360;
  const r = regionFor(lat, lon)!;
  const { n, C: c, rho0 } = C.get(r.id)!;
  const rho = Math.sqrt(Math.max(0, c - 2 * n * Math.sin(lat * R))) / n;
  const th = n * (lon - r.lon0) * R;
  return [r.tx + r.k * rho * Math.sin(th), r.ty - r.k * (rho0 - rho * Math.cos(th))];
}

function inverse(r: Region, x: number, y: number): [number, number] {
  const { n, C: c, rho0 } = C.get(r.id)!;
  const X = (x - r.tx) / r.k, Y = (r.ty - y) / r.k;
  const dy = rho0 - Y;
  const rho = Math.sign(n) * Math.sqrt(X * X + dy * dy);
  const th = Math.atan2(X, dy);
  const s = (c - (rho * n) ** 2) / (2 * n);
  const lat = Math.asin(Math.max(-1, Math.min(1, s))) / R;
  return [lat, r.lon0 + th / n / R];
}

/** Screen point to latitude and longitude (the inset under the point, else the lower 48). */
export function unproject(x: number, y: number): [number, number] {
  for (const r of [REGIONS[1]!, REGIONS[2]!]) {
    const [la, lo] = inverse(r, x, y);
    const [b0, b1, b2, b3] = r.box;
    if (x >= b0 && x <= b2 && y >= b1 && y <= b3 && la >= r.geo[0] - 1 && la <= r.geo[1] + 1 && lo >= r.geo[2] - 2 && lo <= r.geo[3] + 2) return [la, lo];
  }
  return inverse(REGIONS[0]!, x, y);
}
