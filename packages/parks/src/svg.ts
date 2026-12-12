/**
 * The field, drawn: a top-down SVG of a park from its spec, in the game's
 * vintage palette. Home plate at the bottom; 1 unit = 1 ft. Optional overlays
 * shade each sector by how it plays for home runs.
 */
import { fenceAt, parkFactors, SECTOR_ANGLE, SECTORS, wallAt, type ParkSpec } from "./model.js";

export interface FieldSvgOptions {
  /** Rendered width in px (height follows). */
  width?: number;
  /** Shade sectors by home-run ratio (red = more, blue = fewer). */
  heat?: boolean;
  /** Distance and wall labels. */
  labels?: boolean;
}

export const PALETTE = {
  grass: "#3f6b3a", grassDark: "#365e32", dirt: "#b9824f", track: "#a8794c", chalk: "#f4ecd8",
  wall: "#1f3a2c", stands: "#2b2a27", ink: "#1b1a17", hot: "#c2412d", cold: "#2f5d8a",
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();

/** Point at `r` ft along spray angle `deg` (0 = center field), in SVG coordinates. */
function at(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
}

export function fieldSvg(p: ParkSpec, opts: FieldSvgOptions = {}): string {
  const width = opts.width ?? 480;
  const labels = opts.labels ?? true;
  const maxR = Math.max(...SECTORS.map((s) => p.fence[s])) + 40;
  const foulDepth = 25 + 70 * p.foul;
  const minX = -maxR * Math.SQRT1_2 - foulDepth - 30, maxX = -minX;
  const minY = -maxR - 30, maxY = foulDepth + 30;
  const vw = maxX - minX, vh = maxY - minY;
  const height = Math.round((width * vh) / vw);

  const fence: [number, number][] = [];
  for (let d = -45; d <= 45; d += 1.5) fence.push(at(fenceAt(p.fence, d), d));
  const pathOf = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join("");
  const fair = `M0 0${pathOf(fence).replace(/^M/, "L")}Z`;
  const track: [number, number][] = [];
  for (let d = 45; d >= -45; d -= 1.5) track.push(at(fenceAt(p.fence, d) - 15, d));
  const trackPath = `${pathOf(fence)}${pathOf(track).replace(/^M/, "L")}Z`;

  // Foul ground: a band outside the lines, deeper behind the plate.
  const fl = at(maxR, -45), fr = at(maxR, 45);
  const foulPath = `M${f1(fl[0] - foulDepth * Math.SQRT1_2)} ${f1(fl[1] - foulDepth * Math.SQRT1_2 + foulDepth)}L${f1(-foulDepth)} ${f1(foulDepth * 0.4)}Q0 ${f1(foulDepth * 1.25)} ${f1(foulDepth)} ${f1(foulDepth * 0.4)}L${f1(fr[0] + foulDepth * Math.SQRT1_2)} ${f1(fr[1] - foulDepth * Math.SQRT1_2 + foulDepth)}L${f1(fr[0])} ${f1(fr[1])}L0 0L${f1(fl[0])} ${f1(fl[1])}Z`;

  // Wall: stroke width by height.
  const wallSegs: string[] = [];
  for (let d = -45; d < 45; d += 1.5) {
    const h = wallAt(p.wall, d + 0.75);
    const [x1, y1] = at(fenceAt(p.fence, d), d), [x2, y2] = at(fenceAt(p.fence, d + 1.5), d + 1.5);
    wallSegs.push(`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${PALETTE.wall}" stroke-width="${f1(2 + h * 0.45)}" stroke-linecap="round"/>`);
  }

  // Heat wedges by sector.
  let heat = "";
  if (opts.heat) {
    const pf = parkFactors(p);
    heat = pf.sectors.map((s) => {
      const c = SECTOR_ANGLE[s.sector];
      const pts: [number, number][] = [[0, 0]];
      for (let d = Math.max(c - 11.25, -45); d <= Math.min(c + 11.25, 45) + 1e-9; d += 1.5) pts.push(at(fenceAt(p.fence, d) - 16, d));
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

  let text = "";
  if (labels) {
    text = SECTORS.map((s) => {
      const d = SECTOR_ANGLE[s];
      const [x, y] = at(p.fence[s] + 30, d);
      return `<text x="${f1(x)}" y="${f1(y)}" text-anchor="middle" font-size="24" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.chalk}" stroke="${PALETTE.ink}" stroke-width="4" paint-order="stroke">${p.fence[s]}<tspan font-size="15" dx="3">${p.wall[s]}'</tspan></text>`;
    }).join("");
  }

  const title = `${p.name}: ${SECTORS.map((s) => `${p.fence[s]} ft`).join(", ")} from left to right; walls ${SECTORS.map((s) => p.wall[s]).join(", ")} ft`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(minX)} ${f1(minY)} ${f1(vw)} ${f1(vh)}" width="${width}" height="${height}" role="img" aria-label="${esc(title)}">`
    + `<title>${esc(title)}</title>`
    + `<rect x="${f1(minX)}" y="${f1(minY)}" width="${f1(vw)}" height="${f1(vh)}" fill="${PALETTE.stands}"/>`
    + `<path d="${foulPath}" fill="${p.surface === "turf" ? "#4d7a4a" : PALETTE.grassDark}"/>`
    + `<path d="${fair}" fill="${p.surface === "turf" ? "#4d7a4a" : PALETTE.grass}"/>`
    + mowStripes(p)
    + heat
    + `<path d="${trackPath}" fill="${PALETTE.track}"/>`
    + `<path d="${infieldDirt}" fill="${PALETTE.dirt}"/>`
    + `<path d="${diamond}" fill="${p.surface === "turf" ? "#4d7a4a" : PALETTE.grass}" stroke="${PALETTE.chalk}" stroke-width="1"/>`
    + `<circle cx="0" cy="${f1(-60.5)}" r="9" fill="${PALETTE.dirt}"/>`
    + bag(base, -base) + bag(0, -2 * base) + bag(-base, -base)
    + `<path d="M-3 0L3 0L3 3L0 6L-3 3Z" fill="${PALETTE.chalk}"/>`
    + `<line x1="0" y1="0" x2="${f1(fl[0])}" y2="${f1(fl[1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + `<line x1="0" y1="0" x2="${f1(fr[0])}" y2="${f1(fr[1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + wallSegs.join("")
    + text
    + `</svg>`;
}

/** Faint mowing stripes across the outfield grass (grass only). */
function mowStripes(p: ParkSpec): string {
  if (p.surface === "turf") return "";
  const maxR = Math.max(...SECTORS.map((s) => p.fence[s]));
  const out: string[] = [];
  for (let r = 160; r < maxR; r += 30) {
    const pts: string[] = [];
    for (let d = -45; d <= 45; d += 3) {
      const rr = Math.min(r, fenceAt(p.fence, d) - 16);
      const [x, y] = at(rr, d);
      pts.push(`${f1(x)} ${f1(y)}`);
    }
    out.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="${PALETTE.grassDark}" stroke-width="13" stroke-opacity="0.5"/>`);
  }
  return out.join("");
}
