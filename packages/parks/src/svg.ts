/**
 * The park, drawn (D-103): a top-down SVG of the whole ballpark from its spec,
 * in the game's vintage palette. Home plate at the bottom; 1 unit = 1 ft.
 *
 * The field (mowing pattern, warning track, the infield cut, chalk), the wall
 * drawn by its height, a seating bowl that follows the real foul ground and
 * fences (crowd, upper deck, aisles), the batter's eye, bullpens, dugouts, a
 * scoreboard with the park's numbers, light towers, the roof, the lot outside,
 * terrain lines for a high park, a flag on the center-field pole, and the
 * prevailing wind as moving streamers across the field. Day or night.
 * Motion stops under prefers-reduced-motion.
 */
import { conditions, fenceAt, parkFactors, SECTOR_ANGLE, SECTORS, wallAt, type ParkLimit, type ParkSpec } from "./model.js";

export interface FieldSvgOptions {
  /** Rendered width in px (height follows). */
  width?: number;
  /** Shade sectors by home-run ratio (red = more, blue = fewer). */
  heat?: boolean;
  /** Distance and wall labels. */
  labels?: boolean;
  /** Day game or night game. */
  time?: "day" | "night";
  /** Draw the prevailing wind (default on). */
  wind?: boolean;
  /** Compass bearing from home plate to center field, to draw a north arrow. */
  orient?: number;
  /** The league's custom-park limit, for the scoreboard's numbers. */
  limit?: ParkLimit;
}

export const PALETTE = {
  grass: "#3f6b3a", grassDark: "#365e32", dirt: "#b9824f", track: "#a8794c", chalk: "#f4ecd8",
  wall: "#1f3a2c", stands: "#2b2a27", ink: "#1b1a17", hot: "#c2412d", cold: "#2f5d8a", amber: "#F2B53A",
};

const SCENES = {
  day: { grass: "#4f8a45", grass2: "#467d3d", turf: "#5a9150", foul: "#467d3d", dirt: "#c08a55", track: "#ad7e50", lot: "#5f5e58", lotLine: "#77756c", ground: "#6d7a55", seat: "#7d776b", seat2: "#6a655b", upper: "#585349", aisle: "#9c968a", tree: "#2f5a2c", shade: 0 },
  night: { grass: "#3f6b3a", grass2: "#365e32", turf: "#4d7a4a", foul: "#365e32", dirt: "#b07a49", track: "#9b6f45", lot: "#1d1f20", lotLine: "#2c2e2d", ground: "#202a22", seat: "#2f2d29", seat2: "#272522", upper: "#1f1e1b", aisle: "#45423c", tree: "#18271a", shade: 1 },
} as const;
const CROWD = ["#B3362B", "#F3EEE2", "#1F4E8C", "#F2B53A", "#C8692F", "#6E97CB", "#EDE6D3", "#d8b08c"];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();

/** Point at `r` ft along spray angle `deg` (0 = center field, + toward right field), in SVG coordinates. */
function at(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
}
const pathOf = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join("");

/** Seeded noise, so a park looks the same every time it is drawn. */
function rng(seed: string) {
  let s = 2166136261;
  for (const ch of seed) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function fieldSvg(p: ParkSpec, opts: FieldSvgOptions = {}): string {
  const width = opts.width ?? 480;
  const labels = opts.labels ?? true;
  const S = SCENES[opts.time ?? "day"];
  const night = opts.time === "night";
  const turf = p.surface === "turf";
  const key = `${p.name}|${SECTORS.map((s) => p.fence[s]).join(",")}`;
  const id = `pk${(rng(key)() * 1e9).toFixed(0)}`;
  // Fences can be anything with limits off: keep the drawing on the page (the model is not clamped).
  const F = (deg: number) => Math.max(60, Math.min(fenceAt(p.fence, deg), 1200));

  // The seating bowl: its inner edge is the wall in fair territory, the edge
  // of foul ground down the lines, and the backstop behind the plate.
  const foulDepth = 25 + 70 * Math.min(Math.max(p.foul, 0), 1);
  const innerAt = (deg: number): number => {
    const a = Math.abs(deg);
    if (a <= 45) return F(deg) + 7;
    const phi = ((a - 45) * Math.PI) / 180;
    const line = F(Math.sign(deg) * 45) + 7;
    return phi < Math.PI / 2 ? Math.min(line, foulDepth / Math.sin(phi)) : foulDepth;
  };
  const deepAt = (deg: number) => (Math.abs(deg) <= 45 ? 62 : 92);
  const outerAt = (deg: number) => innerAt(deg) + deepAt(deg);
  const ring = (f: (d: number) => number, from = -180, to = 180, step = 2): [number, number][] => {
    const pts: [number, number][] = [];
    for (let d = from; d <= to + 1e-9; d += step) pts.push(at(f(d), d));
    return pts;
  };
  const inner = ring(innerAt), outer = ring(outerAt);
  const upperFrom = (d: number) => innerAt(d) + (Math.abs(d) <= 45 ? 40 : 52);

  // The page: the bowl plus room for the lot, the lights and terrain.
  const all = [...outer];
  const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  const pad = 46 + (p.altitude >= 3000 ? 30 : 0);
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
  const vw = maxX - minX, vh = maxY - minY;
  const height = Math.round((width * vh) / vw);

  const fence: [number, number][] = [];
  for (let d = -45; d <= 45; d += 1.5) fence.push(at(F(d), d));
  const fair = `M0 0${pathOf(fence).replace(/^M/, "L")}Z`;
  const trackIn: [number, number][] = [];
  for (let d = 45; d >= -45; d -= 1.5) trackIn.push(at(F(d) - 15, d));
  const trackPath = `${pathOf(fence)}${pathOf(trackIn).replace(/^M/, "L")}Z`;
  const insideBowl = `${pathOf(inner)}Z`;
  const bowl = `${pathOf(outer)}Z${pathOf([...inner].reverse())}Z`;
  const upper = `${pathOf(outer)}Z${pathOf(ring(upperFrom).reverse())}Z`;

  // Patterns: crowd, upper-deck crowd, parking lot, mowing.
  const r = rng(key);
  const crowdTile = (bg: string, n: number, dim: number) => {
    let s = `<rect width="18" height="18" fill="${bg}"/>`;
    for (let k = 0; k < n; k++) {
      const x = Math.floor(r() * 6) * 3, y = Math.floor(r() * 6) * 3;
      s += `<rect x="${x}" y="${y}" width="2.4" height="2.4" fill="${CROWD[Math.floor(r() * CROWD.length)]}" fill-opacity="${dim}"/>`;
    }
    return s;
  };
  const cars = () => {
    let s = `<rect width="40" height="22" fill="${S.lot}"/><line x1="0" y1="11" x2="40" y2="11" stroke="${S.lotLine}" stroke-width="0.8"/>`;
    for (let k = 0; k < 4; k++) if (r() > 0.55) s += `<rect x="${k * 10 + 1.5}" y="${r() > 0.5 ? 1.5 : 12.5}" width="7" height="8" rx="1.5" fill="${CROWD[Math.floor(r() * CROWD.length)]}" fill-opacity="${night ? 0.3 : 0.45}"/>`;
    return s;
  };
  const defs = `<defs>`
    + `<pattern id="${id}c" width="18" height="18" patternUnits="userSpaceOnUse">${crowdTile(S.seat, 14, night ? 0.9 : 0.85)}</pattern>`
    + `<pattern id="${id}u" width="18" height="18" patternUnits="userSpaceOnUse">${crowdTile(S.upper, 10, night ? 0.75 : 0.7)}</pattern>`
    + `<pattern id="${id}l" width="40" height="22" patternUnits="userSpaceOnUse">${cars()}</pattern>`
    + `<pattern id="${id}m" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="56" height="56" fill="${turf ? S.turf : S.grass}"/>${turf ? "" : `<rect width="28" height="56" fill="${S.grass2}"/>`}</pattern>`
    + `<clipPath id="${id}f"><path d="${fair}"/></clipPath>`
    + `<clipPath id="${id}b"><path d="${insideBowl}"/></clipPath>`
    + `<marker id="${id}a" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${PALETTE.chalk}"/></marker>`
    + `</defs>`;
  const style = `<style>.${id}w{animation:${id}k var(--wd,3s) linear infinite}@keyframes ${id}k{to{stroke-dashoffset:-120}}@media (prefers-reduced-motion:reduce){.${id}w{animation:none}}</style>`;

  // Outside: the lot, trees and (for a high park) terrain lines.
  let outside = `<rect x="${f1(minX)}" y="${f1(minY)}" width="${f1(vw)}" height="${f1(vh)}" fill="url(#${id}l)"/>`;
  if (p.altitude >= 3000) {
    const rings = Math.min(5, 1 + Math.floor(p.altitude / 2500));
    for (let k = 0; k < rings; k++) {
      const pts: [number, number][] = [];
      for (let d = -180; d <= 180; d += 6) pts.push(at(outerAt(d) + 22 + k * 16 + 6 * Math.sin(d / 9 + k), d));
      outside += `<path d="${pathOf(pts)}Z" fill="none" stroke="${night ? "#5d5543" : "#e3d8b6"}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="${k % 2 ? "6 4" : "none"}"/>`;
    }
  }
  for (let k = 0; k < 22; k++) {
    const d = -180 + r() * 360, rr = outerAt(d) + 10 + r() * (pad - 12);
    const [x, y] = at(rr, d);
    if (x < minX + 6 || x > maxX - 6 || y < minY + 6 || y > maxY - 6) continue;
    outside += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(5 + r() * 6)}" fill="${S.tree}" stroke="#0f1a10" stroke-width="1.2"/>`;
  }

  // The stands: lower bowl, upper deck, aisles, batter's eye, bullpens.
  let stands = `<path d="${bowl}" fill="url(#${id}c)" fill-rule="evenodd" stroke="${PALETTE.ink}" stroke-width="2"/>`
    + `<path d="${upper}" fill="url(#${id}u)" fill-rule="evenodd"/>`
    + `<path d="${pathOf(ring(upperFrom))}" fill="none" stroke="${PALETTE.ink}" stroke-width="2.5"/>`;
  for (let d = -170; d <= 170; d += 12) {
    if (Math.abs(d) <= 8) continue;
    const [x1, y1] = at(innerAt(d) + 2, d), [x2, y2] = at(outerAt(d) - 1, d);
    stands += `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${S.aisle}" stroke-width="2" stroke-opacity="0.8"/>`;
  }
  const eye: [number, number][] = [...ring((d) => innerAt(d) - 1, -7, 7, 1), ...ring(outerAt, -7, 7, 1).reverse()];
  stands += `<path d="${pathOf(eye)}Z" fill="${p.backdrop === "poor" ? `url(#${id}c)` : p.backdrop === "great" ? "#16301f" : "#24392b"}" stroke="${PALETTE.ink}" stroke-width="1.5"/>`;
  for (const side of [-1, 1]) {
    const c = side * 31, d0 = c - 5, d1 = c + 5;
    const pen: [number, number][] = [...ring((d) => innerAt(d) - 1, d0, d1, 1), ...ring((d) => innerAt(d) + 30, d0, d1, 1).reverse()];
    const [mx, my] = at(innerAt(c) + 16, c);
    stands += `<path d="${pathOf(pen)}Z" fill="${turf ? S.turf : S.grass2}" stroke="${PALETTE.ink}" stroke-width="1.5"/>`
      + `<circle cx="${f1(mx)}" cy="${f1(my)}" r="3.5" fill="${S.dirt}"/>`;
  }

  // Dugouts along the lines, in front of the stands.
  let dugouts = "";
  for (const side of [-1, 1]) {
    const along = 75, perp = Math.min(foulDepth - 6, 34);
    const base = at(along, side * 45);
    const nx = side * Math.SQRT1_2, ny = Math.SQRT1_2;
    const cx = base[0] + nx * perp, cy = base[1] + ny * perp;
    dugouts += `<rect x="${f1(cx - 24)}" y="${f1(cy - 5)}" width="48" height="10" fill="#1a2a20" stroke="${PALETTE.ink}" stroke-width="1.5" transform="rotate(${side * 45} ${f1(cx)} ${f1(cy)})"/>`;
  }

  // Light towers on the rim, with pools of light at night.
  let lights = "";
  for (const d of [-128, -78, -34, 34, 78, 128]) {
    const [x, y] = at(outerAt(d) + 4, d);
    if (night) lights += `<circle cx="${f1(x)}" cy="${f1(y)}" r="40" fill="#ffe7a3" fill-opacity="0.08"/><circle cx="${f1(x)}" cy="${f1(y)}" r="22" fill="#ffe7a3" fill-opacity="0.14"/>`;
    lights += `<rect x="${f1(x - 6)}" y="${f1(y - 4)}" width="12" height="8" fill="#3a3f47" stroke="${PALETTE.ink}" stroke-width="1.2" transform="rotate(${d} ${f1(x)} ${f1(y)})"/>`;
    for (let k = -1; k <= 1; k++) {
      const [bx, by] = [x + k * 3.6 * Math.cos((d * Math.PI) / 180), y + k * 3.6 * Math.sin((d * Math.PI) / 180)];
      lights += `<rect x="${f1(bx - 1.2)}" y="${f1(by - 1.2)}" width="2.4" height="2.4" fill="${night ? "#fff6d6" : "#bdb59a"}"/>`;
    }
  }

  // The scoreboard over the right-center bleachers, with how the park plays.
  const pf = parkFactors(p, { limit: opts.limit });
  const sbD = 20, [sx, sy] = at(outerAt(sbD) - 4, sbD);
  const sbW = 108, sbH = 40;
  const sb = `<g transform="rotate(${sbD} ${f1(sx)} ${f1(sy)})">`
    + `<rect x="${f1(sx - sbW / 2 - 3)}" y="${f1(sy - sbH - 3)}" width="${sbW + 6}" height="${sbH + 6}" fill="${PALETTE.ink}"/>`
    + `<rect x="${f1(sx - sbW / 2)}" y="${f1(sy - sbH)}" width="${sbW}" height="${sbH}" fill="#163126" stroke="#0d1714" stroke-width="1"/>`
    + `<text x="${f1(sx)}" y="${f1(sy - sbH + 14)}" text-anchor="middle" font-size="11" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.amber}">${esc(p.name.toUpperCase().slice(0, 16))}</text>`
    + `<text x="${f1(sx)}" y="${f1(sy - 9)}" text-anchor="middle" font-size="11" font-family="ui-monospace, Menlo, monospace" fill="#EDE6D3">R ${pf.named.R.toFixed(2)} HR ${pf.named.HR.toFixed(2)}</text>`
    + `</g>`;

  // The roof: a dome covers it all; a retractable roof sits open over the stands.
  let roof = "";
  if (p.roof !== "open") {
    const panels: string[] = [];
    const [from, to] = p.roof === "dome" ? [-180, 180] : [100, 180];
    for (let d = from; d < to; d += 15) {
      const pts: [number, number][] = [[0, -160], ...ring((x) => outerAt(x) + 3, d, Math.min(d + 15, to), 3)];
      panels.push(`<path d="${pathOf(pts)}Z" fill="#e9e3d2" fill-opacity="${p.roof === "dome" ? 0.13 : 0.55}" stroke="#e9e3d2" stroke-opacity="0.45" stroke-width="1.5"/>`);
    }
    if (p.roof === "retractable") for (let d = -180; d < -100; d += 15) {
      const pts = ring((x) => outerAt(x) + 3, d, d + 15, 3);
      const [x1, y1] = pts[0]!, [x2, y2] = pts[pts.length - 1]!;
      panels.push(`<path d="M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}L${f1(x2 * 0.85)} ${f1(y2 * 0.85 - 24)}L${f1(x1 * 0.85)} ${f1(y1 * 0.85 - 24)}Z" fill="#e9e3d2" fill-opacity="0.5" stroke="${PALETTE.ink}" stroke-width="1"/>`);
    }
    roof = panels.join("");
  }

  // The wall, by height: tall walls are wider and lighter, with a yellow line on top.
  const wallSegs: string[] = [];
  for (let d = -45; d < 45; d += 1.5) {
    const h = Math.max(0, wallAt(p.wall, d + 0.75));
    const [x1, y1] = at(F(d), d), [x2, y2] = at(F(d + 1.5), d + 1.5);
    const w = 2 + Math.min(h, 120) * 0.45;
    wallSegs.push(`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${h >= 25 ? "#2e5a3f" : PALETTE.wall}" stroke-width="${f1(w)}" stroke-linecap="round"/>`);
  }
  const top: [number, number][] = [];
  for (let d = -45; d <= 45; d += 1.5) top.push(at(F(d) + (2 + Math.min(Math.max(wallAt(p.wall, d), 0), 120) * 0.45) / 2, d));
  const wallTop = `<path d="${pathOf(top)}" fill="none" stroke="${PALETTE.amber}" stroke-width="1.6"/>`;

  // Heat wedges by sector.
  let heat = "";
  if (opts.heat) {
    heat = pf.sectors.map((s) => {
      const c = SECTOR_ANGLE[s.sector];
      const pts: [number, number][] = [[0, 0]];
      for (let d = Math.max(c - 11.25, -45); d <= Math.min(c + 11.25, 45) + 1e-9; d += 1.5) pts.push(at(F(d) - 16, d));
      const k = Math.log(Math.max(s.ratio, 0.05));
      const op = Math.min(0.55, Math.abs(k) * 0.45);
      return `<path d="${pathOf(pts)}Z" fill="${k > 0 ? PALETTE.hot : PALETTE.cold}" fill-opacity="${Math.round(op * 100) / 100}"/>`;
    }).join("");
  }

  // Infield.
  const base = 90 / Math.SQRT2;
  const diamond = `M0 0L${f1(base)} ${f1(-base)}L0 ${f1(-2 * base)}L${f1(-base)} ${f1(-base)}Z`;
  const infieldDirt = `M${f1(-base - 22)} ${f1(-base + 22)}A 95 95 0 0 1 ${f1(base + 22)} ${f1(-base + 22)}L0 18Z`;
  const bag = (x: number, y: number) => `<rect x="${f1(x - 2)}" y="${f1(y - 2)}" width="4" height="4" fill="${PALETTE.chalk}" transform="rotate(45 ${f1(x)} ${f1(y)})"/>`;
  const cut = (x: number, y: number, rr: number) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${rr}" fill="${S.dirt}"/>`;
  const boxes = `<rect x="-7.5" y="-3" width="4" height="6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/><rect x="3.5" y="-3" width="4" height="6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/>`;
  const onDeck = [-1, 1].map((sd) => { const [x, y] = at(38, sd * 120); return `<circle cx="${f1(x)}" cy="${f1(y)}" r="2.6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/>`; }).join("");

  // The wind: streamers across the field toward where it blows, and the flag.
  const cw = conditions(p);
  let wind = "", flag = "";
  const [px, py] = at(outerAt(-9) - 8, -9);
  flag += `<rect x="${f1(px - 1.2)}" y="${f1(py - 1.2)}" width="2.4" height="2.4" fill="${PALETTE.chalk}"/>`;
  if ((opts.wind ?? true) && cw.wind >= 0.5) {
    const t = (cw.toward * Math.PI) / 180;
    const v: [number, number] = [Math.sin(t), -Math.cos(t)], n: [number, number] = [Math.cos(t), Math.sin(t)];
    const cx = 0, cy = -F(0) * 0.5, span = Math.max(F(0), F(-45), F(45)) * 0.75;
    const lines = Math.min(9, 3 + Math.round(cw.wind / 4));
    const dur = Math.max(0.7, 5 - cw.wind * 0.18);
    for (let k = 0; k < lines; k++) {
      const o = (k / (lines - 1) - 0.5) * 2 * span;
      const L = span * 1.1;
      const ox = cx + n[0] * o, oy = cy + n[1] * o;
      wind += `<line class="${id}w" style="--wd:${dur.toFixed(2)}s;animation-delay:-${(r() * dur).toFixed(2)}s" x1="${f1(ox - v[0] * L)}" y1="${f1(oy - v[1] * L)}" x2="${f1(ox + v[0] * L)}" y2="${f1(oy + v[1] * L)}" stroke="${PALETTE.chalk}" stroke-opacity="${Math.min(0.75, 0.3 + cw.wind / 30).toFixed(2)}" stroke-width="3" stroke-linecap="round" stroke-dasharray="30 90"/>`;
    }
    // One big arrow through the middle of the field, and the flag flying the same way.
    const a0 = [cx - v[0] * span * 0.35, cy - v[1] * span * 0.35], a1 = [cx + v[0] * span * 0.35, cy + v[1] * span * 0.35];
    wind = `<g clip-path="url(#${id}b)">${wind}</g><line x1="${f1(a0[0]!)}" y1="${f1(a0[1]!)}" x2="${f1(a1[0]!)}" y2="${f1(a1[1]!)}" stroke="${PALETTE.ink}" stroke-opacity="0.55" stroke-width="12" stroke-linecap="round"/><line x1="${f1(a0[0]!)}" y1="${f1(a0[1]!)}" x2="${f1(a1[0]!)}" y2="${f1(a1[1]!)}" stroke="${PALETTE.chalk}" stroke-width="6" stroke-linecap="round" marker-end="url(#${id}a)"/>`;
    const fl = 10 + Math.min(cw.wind, 40) * 1.1;
    flag += `<path d="M${f1(px)} ${f1(py)}L${f1(px + v[0] * fl + n[0] * 4)} ${f1(py + v[1] * fl + n[1] * 4)}L${f1(px + n[0] * 8)} ${f1(py + n[1] * 8)}Z" fill="${PALETTE.hot}" stroke="${PALETTE.ink}" stroke-width="1"/>`;
  }

  // North arrow, when the park sits somewhere real.
  let north = "";
  if (opts.orient !== undefined) {
    const nx = maxX - 30, ny = maxY - 34;
    const [dx, dy] = at(16, -opts.orient);
    north = `<circle cx="${f1(nx)}" cy="${f1(ny)}" r="20" fill="${PALETTE.ink}" fill-opacity="0.7" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
      + `<line x1="${f1(nx - dx * 0.7)}" y1="${f1(ny - dy * 0.7)}" x2="${f1(nx + dx * 0.7)}" y2="${f1(ny + dy * 0.7)}" stroke="${PALETTE.chalk}" stroke-width="2.4" marker-end="url(#${id}a)"/>`
      + `<text x="${f1(nx + dx * 1.15)}" y="${f1(ny + dy * 1.15 + 4)}" text-anchor="middle" font-size="11" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.amber}">N</text>`;
  }

  let text = "";
  if (labels) {
    text = SECTORS.map((s) => {
      const d = SECTOR_ANGLE[s];
      const [x, y] = at(F(d) - 34, d);
      return `<text x="${f1(x)}" y="${f1(y)}" text-anchor="middle" font-size="22" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.chalk}" stroke="${PALETTE.ink}" stroke-width="4" paint-order="stroke">${p.fence[s]}<tspan font-size="13" dx="3" fill="${PALETTE.amber}">${p.wall[s]}'</tspan></text>`;
    }).join("");
  }

  const title = `${p.name}: ${SECTORS.map((s) => `${p.fence[s]} ft`).join(", ")} from left to right; walls ${SECTORS.map((s) => p.wall[s]).join(", ")} ft${cw.wind >= 0.5 ? `; wind ${Math.round(cw.wind)} mph` : ""}${p.roof !== "open" ? `; ${p.roof} roof` : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(minX)} ${f1(minY)} ${f1(vw)} ${f1(vh)}" width="${width}" height="${height}" role="img" aria-label="${esc(title)}">`
    + `<title>${esc(title)}</title>` + defs + style
    + outside
    + `<path d="${insideBowl}" fill="${turf ? S.turf : S.foul}"/>`
    + stands + lights + dugouts
    + `<path d="${fair}" fill="url(#${id}m)"/>`
    + heat
    + `<path d="${trackPath}" fill="${S.track}"/>`
    + `<path d="${infieldDirt}" fill="${S.dirt}"/>`
    + `<path d="${diamond}" fill="${turf ? S.turf : S.grass}" stroke="${PALETTE.chalk}" stroke-width="1"/>`
    + cut(base, -base, 7) + cut(0, -2 * base, 7) + cut(-base, -base, 7) + cut(0, 0, 13)
    + `<circle cx="0" cy="${f1(-60.5)}" r="9" fill="${S.dirt}"/><rect x="-1.5" y="-61" width="3" height="1" fill="${PALETTE.chalk}"/>`
    + bag(base, -base) + bag(0, -2 * base) + bag(-base, -base) + boxes + onDeck
    + `<path d="M-2 -1L2 -1L2 1L0 3L-2 1Z" fill="${PALETTE.chalk}"/>`
    + `<line x1="0" y1="0" x2="${f1(fence[0]![0])}" y2="${f1(fence[0]![1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + `<line x1="0" y1="0" x2="${f1(fence[fence.length - 1]![0])}" y2="${f1(fence[fence.length - 1]![1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + wallSegs.join("") + wallTop
    + wind + flag + sb + roof + north
    + text
    + `</svg>`;
}
