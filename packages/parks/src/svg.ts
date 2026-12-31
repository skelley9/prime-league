/**
 * The park, drawn (D-103, v3 in D-107): a top-down SVG of the whole ballpark
 * from its spec, like a vintage stadium postcard. Home plate at the bottom;
 * 1 unit = 1 ft.
 *
 * The field (mowing pattern, warning track, the infield cut, chalk); the wall
 * as a solid band whose thickness shows its height, with padding seams, a
 * yellow home-run line and foul poles; a seating bowl that follows the real
 * foul ground and fences, in rows (box seats, an upper deck with its facade,
 * wooden outfield bleachers, aisles, a sprinkle of crowd); the batter's eye,
 * bullpens, dugouts, a scoreboard with the park's numbers, light towers, the
 * roof; a concourse and a neighborhood of streets, rooftops, trees and a lot
 * behind the plate; terrain lines for a high park; the flag, a wind badge in
 * plain words and streamers across the field. Day or night. Motion stops under
 * prefers-reduced-motion.
 */
import { conditions, fenceAt, parkFactors, SECTOR_ANGLE, SECTORS, SEGMENTS, wallAt, type ParkLimit, type ParkSpec } from "./model.js";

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
  /**
   * Fix the picture's height-to-width ratio (the builder uses 0.88): the
   * neighborhood grows to fill it, so moving a fence never resizes the
   * picture and the page doesn't jump.
   */
  aspect?: number;
}

export const PALETTE = {
  grass: "#3f6b3a", grassDark: "#365e32", dirt: "#b9824f", track: "#a8794c", chalk: "#f4ecd8",
  wall: "#1f3a2c", stands: "#2b2a27", ink: "#1b1a17", hot: "#c2412d", cold: "#2f5d8a", amber: "#F2B53A",
};

const SCENES = {
  day: {
    grass: "#4f8a45", grass2: "#467d3d", turf: "#5a9150", foul: "#467d3d", dirt: "#c08a55", track: "#ad7e50",
    ground: "#7f8b5c", street: "#5d5b55", streetLine: "#d8c98f", walk: "#cfc6ad", lot: "#6b6963", lotLine: "#e9e3d2",
    roofs: ["#a65a43", "#8c4a3a", "#7d8590", "#b39a6b", "#c9b48a", "#6f7a6a"], roofEdge: "#3a2f28", tree: "#35612f", tree2: "#2a4f26",
    seat: "#2f5f86", seatRow: "#4f7ea6", upper: "#244c6e", upperRow: "#3f6a90", bleach: "#9c8259", bleachRow: "#b89c6c", facade: "#efe8d6", aisle: "#d9d0b9", crowd: 0.6,
  },
  night: {
    grass: "#3f6b3a", grass2: "#365e32", turf: "#4d7a4a", foul: "#365e32", dirt: "#b07a49", track: "#9b6f45",
    ground: "#1a2520", street: "#26292a", streetLine: "#6b6248", walk: "#3b3a34", lot: "#222425", lotLine: "#55534b",
    roofs: ["#3a2a26", "#33262a", "#2c3036", "#3a3428", "#403a2e", "#2a302b"], roofEdge: "#0e0d0c", tree: "#1a2c1a", tree2: "#142414",
    seat: "#20425f", seatRow: "#2f5677", upper: "#18344d", upperRow: "#284a68", bleach: "#5e4f37", bleachRow: "#74613f", facade: "#cfc8b4", aisle: "#77715f", crowd: 0.75,
  },
} as const;
const CROWD = ["#B3362B", "#F3EEE2", "#F2B53A", "#C8692F", "#EDE6D3", "#d8b08c", "#1B1D1A"];

/** Where the wind blows, in a few words (toward: degrees from center field, + toward right). */
export function windWords(toward: number): string {
  const t = ((toward % 360) + 540) % 360 - 180;
  const a = Math.abs(t);
  if (a <= 15) return "out to center";
  if (a <= 60) return t < 0 ? "out to left" : "out to right";
  if (a <= 120) return t < 0 ? "across, toward third" : "across, toward first";
  if (a <= 165) return t < 0 ? "in from right" : "in from left";
  return "in from center";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** A name cut to fit a board, between words: "Lift Bridge Field" on 16 letters is "Lift Bridge", not "Lift Bridge Fiel". */
export function fitName(name: string, max: number): string {
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && words.join(" ").length > max) {
    words.pop();
    while (words.length > 1 && /^(at|of|the|and|&|in|on)$/i.test(words.at(-1)!)) words.pop();
  }
  return words.join(" ").slice(0, max);
}
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();
/** A hex color scaled toward black (k < 1) or white (k > 1). */
function shade(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const ch = (v: number) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)).toString(16).padStart(2, "0");
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}
/** Wall finishes (D-132): fill, seam color and seam spacing in degrees. */
const WALLS = {
  padded: { fill: "#1f3a2c", seam: "#0f2219", every: 3 },
  ivy: { fill: "#24452a", seam: "#18301c", every: 0 },
  brick: { fill: "#8a3b2a", seam: "#d9c3a5", every: 1.5 },
  wood: { fill: "#7a5a36", seam: "#4a361f", every: 2 },
  chainlink: { fill: "#9aa3a6", seam: "#5f686b", every: 0.75 },
} as const;
const POLES = { yellow: "#F2B53A", orange: "#E07B2E", white: "#F4ECD8", screen: "#F2B53A" } as const;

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
  const night = opts.time === "night";
  const look = p.look ?? {};
  const base0 = SCENES[opts.time ?? "day"];
  const seatHex = look.seats && /^#[0-9a-f]{6}$/i.test(look.seats) ? (night ? shade(look.seats, 0.68) : look.seats) : null;
  const S = seatHex ? { ...base0, seat: seatHex, seatRow: shade(seatHex, 1.25), upper: shade(seatHex, 0.78), upperRow: shade(seatHex, 1.05) } : base0;
  const turf = p.surface === "turf";
  const key = `${p.name}|${SECTORS.map((s) => p.fence[s]).join(",")}|${JSON.stringify(p.shape ?? {})}`;
  const id = `pk${(rng(key)() * 1e9).toFixed(0)}`;
  // Fences can be anything with limits off: keep the drawing on the page (the model is not clamped).
  const F = (deg: number) => Math.max(60, Math.min(fenceAt(p.fence, deg, p.shape), 1200));
  const wallH = (deg: number) => Math.max(0, Math.min(wallAt(p.wall, deg), 120));
  const wallT = (deg: number) => 3.5 + wallH(deg) * 0.22;

  // The seating bowl: its inner edge is the wall in fair territory, the edge
  // of foul ground down the lines, and the backstop behind the plate. The
  // depth grows smoothly from the outfield to the plate (no corners at the poles).
  const foulDepth = 25 + 70 * Math.min(Math.max(p.foul, 0), 1);
  const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const innerAt = (deg: number): number => {
    const a = Math.abs(deg);
    const wall = F(Math.sign(deg) * Math.min(a, 45)) + wallT(Math.sign(deg) * Math.min(a, 45)) + 2;
    if (a <= 45) return wall;
    const phi = ((a - 45) * Math.PI) / 180;
    return phi < Math.PI / 2 ? Math.min(wall, foulDepth / Math.sin(phi)) : foulDepth;
  };
  // Seats set the depth of the stands (D-131): 40,000 is the usual bowl.
  const standK = Math.max(0.35, Math.min(1.6, Math.sqrt((p.seats ?? 40000) / 40000)));
  const deepAt = (deg: number) => (54 + 40 * smooth(Math.abs(deg), 38, 80)) * standK;
  // The outer rim follows the bowl loosely (a moving max), so the concourse has no pinches.
  const rim = new Map<number, number>();
  const outerAt = (deg: number) => {
    const k = Math.round(deg * 4);
    let v = rim.get(k);
    if (v === undefined) {
      v = 0;
      for (let o = -12; o <= 12; o += 2) { const d = deg + o; const dd = d > 180 ? d - 360 : d < -180 ? d + 360 : d; v = Math.max(v, innerAt(dd) * Math.cos((o * Math.PI) / 180) + deepAt(dd)); }
      rim.set(k, v);
    }
    return v;
  };
  const ring = (f: (d: number) => number, from = -180, to = 180, step = 2): [number, number][] => {
    const pts: [number, number][] = [];
    for (let d = from; d <= to + 1e-9; d += step) pts.push(at(f(d), d));
    return pts;
  };
  const inner = ring(innerAt), outer = ring(outerAt);
  const upperFrom = (d: number) => innerAt(d) + deepAt(d) * 0.55;
  const walkOut = (d: number) => outerAt(d) + 16;

  // The page: the bowl, the concourse and room for the neighborhood.
  const ext = ring(walkOut);
  const xs = ext.map((q) => q[0]), ys = ext.map((q) => q[1]);
  const pad = 54 + (p.altitude >= 3000 ? 26 : 0);
  let minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
  if (opts.aspect && opts.aspect > 0) {
    // Grow the short side, centered, to the fixed ratio.
    const w0 = maxX - minX, h0 = maxY - minY;
    if (h0 / w0 < opts.aspect) { const grow = (w0 * opts.aspect - h0) / 2; minY -= grow; maxY += grow; }
    else { const grow = (h0 / opts.aspect - w0) / 2; minX -= grow; maxX += grow; }
  }
  const vw = maxX - minX, vh = maxY - minY;
  const height = Math.round((width * vh) / vw);

  // Wall angles: every 1.5 degrees, plus each side of a stepped wall's jog so it draws square (D-149).
  const wallDegs: number[] = [];
  for (let d = -45; d <= 45 + 1e-9; d += 1.5) wallDegs.push(d);
  SEGMENTS.forEach((sg, i) => { if (p.shape?.[sg] === "step") { const mid = -33.75 + 22.5 * i; wallDegs.push(mid - 0.01, mid + 0.01); } });
  wallDegs.sort((x, y) => x - y);
  const fence: [number, number][] = [];
  for (const d of wallDegs) fence.push(at(F(d), d));
  const fair = `M0 0${pathOf(fence).replace(/^M/, "L")}Z`;
  const trackIn: [number, number][] = [];
  for (const d of [...wallDegs].reverse()) trackIn.push(at(F(d) - 15, d));
  const trackPath = `${pathOf(fence)}${pathOf(trackIn).replace(/^M/, "L")}Z`;
  const insideBowl = `${pathOf(inner)}Z`;
  const r = rng(key);
  const mow = turf ? "plain" : (look.mow ?? "diagonal");

  // Patterns: a sprinkle of crowd over the seats, mowing.
  const crowdTile = () => {
    let s = "";
    for (let k = 0; k < 9; k++) {
      const x = Math.floor(r() * 8) * 3, y = Math.floor(r() * 8) * 3;
      s += `<rect x="${x}" y="${y}" width="2.2" height="2.2" fill="${CROWD[Math.floor(r() * CROWD.length)]}"/>`;
    }
    return s;
  };
  const defs = `<defs>`
    + `<pattern id="${id}c" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(17)">${crowdTile()}</pattern>`
    + `<pattern id="${id}m" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="rotate(${mow === "stripes" || mow === "diamonds" ? 0 : 45})"><rect width="56" height="56" fill="${turf ? S.turf : S.grass}"/>${mow === "diagonal" || mow === "stripes" ? `<rect width="28" height="56" fill="${S.grass2}"/>` : mow === "checker" || mow === "diamonds" ? `<rect width="28" height="28" fill="${S.grass2}"/><rect x="28" y="28" width="28" height="28" fill="${S.grass2}"/>` : ""}</pattern>`
    + `<clipPath id="${id}f"><path d="${fair}"/></clipPath>`
    + `<clipPath id="${id}b"><path d="${insideBowl}"/></clipPath>`
    + `<marker id="${id}a" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${PALETTE.chalk}"/></marker>`
    + (night ? `<radialGradient id="${id}g" cx="0" cy="${f1(-F(0) * 0.45)}" r="${f1(F(0) * 0.95)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff3cf" stop-opacity="0.16"/><stop offset="1" stop-color="#fff3cf" stop-opacity="0"/></radialGradient>` : "")
    + `</defs>`;
  const style = `<style>.${id}w{animation:${id}k var(--wd,3s) linear infinite}@keyframes ${id}k{to{stroke-dashoffset:-96}}@media (prefers-reduced-motion:reduce){.${id}w{animation:none}}</style>`;

  // Outside: the neighborhood. A street grid squared to the page, rooftops,
  // rows of trees, and a striped lot behind the plate.
  const setting = look.setting ?? "town";
  const G = {
    ground: setting === "desert" ? (night ? "#3b3326" : "#cfb17a") : setting === "farm" ? (night ? "#1e2618" : "#8e9a56") : setting === "woods" || setting === "mountains" ? (night ? "#142019" : "#5c7444") : S.ground,
    water: night ? "#132a3d" : "#2f6690", wave: night ? "#3f5f78" : "#9cc3dc", sand: night ? "#4a4434" : "#e2cf9c",
    crop: night ? ["#26301b", "#2d2a1a"] : ["#a3a95b", "#b89c58", "#7e9a4a"], tower: night ? ["#232629", "#2b2e33", "#1e2124"] : ["#6f7a86", "#8a929a", "#5d6670", "#a29a8a"],
  };
  let outside = `<rect x="${f1(minX)}" y="${f1(minY)}" width="${f1(vw)}" height="${f1(vh)}" fill="${G.ground}"/>`;
  const block = 92, street = 14;
  const gx0 = Math.floor(minX / block) * block, gy0 = Math.floor(minY / block) * block;
  const clear = (x: number, y: number) => {
    const d = (Math.atan2(x, -y) * 180) / Math.PI;
    return Math.hypot(x, y) > walkOut(d) + 10;
  };
  const boxClear = (x: number, y: number, w: number, h: number) => clear(x, y) && clear(x + w, y) && clear(x, y + h) && clear(x + w, y + h);
  const treeAt = (tx: number, ty: number, pine = false) => pine
    ? `<path d="M${f1(tx)} ${f1(ty - 8)}L${f1(tx + 6)} ${f1(ty + 5)}H${f1(tx - 6)}Z" fill="${S.tree}" stroke="${S.tree2}" stroke-width="1"/>`
    : `<rect x="${f1(tx - 6)}" y="${f1(ty - 6)}" width="12" height="12" fill="${S.tree}"/><rect x="${f1(tx - 6)}" y="${f1(ty + 2)}" width="12" height="4" fill="${S.tree2}"/>`;
  // A waterfront: water past the outfield, a sandy shore, and piers.
  const shore = setting === "waterfront" ? Math.min(...ext.map((q) => q[1])) + 30 : -Infinity;
  if (setting === "waterfront") {
    outside += `<rect x="${f1(minX)}" y="${f1(minY)}" width="${f1(vw)}" height="${f1(shore - minY)}" fill="${G.water}"/><rect x="${f1(minX)}" y="${f1(shore - 4)}" width="${f1(vw)}" height="10" fill="${G.sand}"/>`;
    for (let k = 0; k < 40; k++) { const x = minX + r() * vw, y = minY + 6 + r() * Math.max(0, shore - minY - 16); outside += `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x + 9)}" y2="${f1(y)}" stroke="${G.wave}" stroke-width="1.2" stroke-opacity="0.7"/>`; }
    for (let x = gx0 + 40; x < maxX; x += block * 2) outside += `<rect x="${f1(x)}" y="${f1(shore - 46)}" width="7" height="44" fill="#8a6a45" stroke="${S.roofEdge}" stroke-width="1"/>`;
  }
  const roads = setting === "farm" || setting === "desert" ? 2 : 1;
  const top = setting === "waterfront" ? shore + 6 : minY;
  for (let gx = gx0, k = 0; gx < maxX; gx += block, k++) if (k % roads === 0) outside += `<rect x="${f1(gx)}" y="${f1(top)}" width="${street}" height="${f1(maxY - top)}" fill="${S.street}"/><line x1="${f1(gx + street / 2)}" y1="${f1(top)}" x2="${f1(gx + street / 2)}" y2="${f1(maxY)}" stroke="${S.streetLine}" stroke-width="0.8" stroke-dasharray="6 6"/>`;
  for (let gy = gy0, k = 0; gy < maxY; gy += block, k++) if (k % roads === 0 && gy > top) outside += `<rect x="${f1(minX)}" y="${f1(gy)}" width="${f1(vw)}" height="${street}" fill="${S.street}"/><line x1="${f1(minX)}" y1="${f1(gy + street / 2)}" x2="${f1(maxX)}" y2="${f1(gy + street / 2)}" stroke="${S.streetLine}" stroke-width="0.8" stroke-dasharray="6 6"/>`;
  for (let gx = gx0; gx < maxX; gx += block) {
    for (let gy = gy0; gy < maxY; gy += block) {
      const bx = gx + street + 4, by = gy + street + 4, bw = block - street - 8;
      const cx = bx + bw / 2, cy = by + bw / 2;
      if (by < top) continue;
      const behind = cy > 0 && Math.abs(cx) < Math.max(160, cy * 0.9);
      if (behind) {
        // The lot: stall rows and a few cars.
        if (!boxClear(bx, by, bw, bw)) continue;
        outside += `<rect x="${f1(bx)}" y="${f1(by)}" width="${f1(bw)}" height="${f1(bw)}" fill="${S.lot}"/>`;
        for (let row = 0; row < 3; row++) {
          const y = by + 6 + row * 24;
          for (let k = 0; k < 7; k++) {
            const x = bx + 4 + k * 10;
            outside += `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x)}" y2="${f1(y + 16)}" stroke="${S.lotLine}" stroke-width="0.7" stroke-opacity="0.7"/>`;
            if (k < 6 && r() > 0.45) outside += `<rect x="${f1(x + 1.8)}" y="${f1(y + 2)}" width="6.4" height="12" rx="1.6" fill="${CROWD[Math.floor(r() * 4)]}" fill-opacity="${night ? 0.45 : 0.85}" stroke="#000" stroke-opacity="0.4" stroke-width="0.6"/>`;
          }
        }
        continue;
      }
      if (setting === "downtown") {
        // One tower a block: a shadow, a roof, rooftop boxes, lit windows at night.
        const w = bw - 6 - r() * 14, h = bw - 6 - r() * 14, x = bx + (bw - w) / 2, y = by + (bw - h) / 2;
        if (!boxClear(x, y, w + 6, h + 6)) { if (r() < 0.5 && clear(cx, cy)) outside += treeAt(cx, cy); continue; }
        const tall = 3 + r() * 7;
        outside += `<rect x="${f1(x + tall)}" y="${f1(y + tall)}" width="${f1(w)}" height="${f1(h)}" fill="#000" fill-opacity="0.28"/>`
          + `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${G.tower[Math.floor(r() * G.tower.length)]}" stroke="${S.roofEdge}" stroke-width="1.4"/>`
          + `<rect x="${f1(x + w * 0.2)}" y="${f1(y + h * 0.2)}" width="${f1(w * 0.25)}" height="${f1(h * 0.2)}" fill="${S.roofEdge}" fill-opacity="0.35"/>`;
        if (night) for (let k = 0; k < 6; k++) if (r() > 0.4) outside += `<rect x="${f1(x + 4 + r() * (w - 8))}" y="${f1(y + 4 + r() * (h - 8))}" width="2.5" height="2.5" fill="#ffd98a" fill-opacity="0.85"/>`;
        continue;
      }
      if (setting === "farm") {
        // Crop rows across the block, a red barn and a silo now and then.
        if (!boxClear(bx, by, bw, bw)) continue;
        const crop = G.crop[Math.floor(r() * G.crop.length)]!, across = r() < 0.5;
        outside += `<rect x="${f1(bx)}" y="${f1(by)}" width="${f1(bw)}" height="${f1(bw)}" fill="${crop}"/>`;
        for (let k = 4; k < bw; k += 6) outside += across
          ? `<line x1="${f1(bx)}" y1="${f1(by + k)}" x2="${f1(bx + bw)}" y2="${f1(by + k)}" stroke="${S.roofEdge}" stroke-opacity="0.25" stroke-width="1"/>`
          : `<line x1="${f1(bx + k)}" y1="${f1(by)}" x2="${f1(bx + k)}" y2="${f1(by + bw)}" stroke="${S.roofEdge}" stroke-opacity="0.25" stroke-width="1"/>`;
        if (r() < 0.25) outside += `<rect x="${f1(bx + 8)}" y="${f1(by + 8)}" width="18" height="12" fill="${night ? "#4a2420" : "#a8402f"}" stroke="${S.roofEdge}" stroke-width="1.2"/><circle cx="${f1(bx + 34)}" cy="${f1(by + 13)}" r="5" fill="${night ? "#555" : "#c9c4b6"}" stroke="${S.roofEdge}" stroke-width="1.2"/>`;
        continue;
      }
      if (setting === "desert") {
        // Scrub, a few flat adobe roofs.
        for (let k = 0; k < 5; k++) { const tx = bx + r() * bw, ty = by + r() * bw; if (clear(tx, ty)) outside += `<rect x="${f1(tx)}" y="${f1(ty)}" width="4" height="4" fill="${night ? "#2c3322" : "#7d8a4f"}"/>`; }
        if (r() < 0.45) { const w = 18 + r() * 16, x = bx + r() * (bw - w), y = by + r() * (bw - w); if (boxClear(x, y, w, w * 0.7)) outside += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(w * 0.7)}" fill="${night ? "#4a3a2c" : "#d9a777"}" stroke="${S.roofEdge}" stroke-width="1.2"/>`; }
        continue;
      }
      // Main Street, the woods and the mountains: rooftops or a stand of trees.
      const wooded = setting === "woods" || setting === "mountains";
      if (r() < (wooded ? 0.8 : 0.22)) {
        for (let k = 0; k < (wooded ? 12 : 7); k++) {
          const tx = bx + 8 + r() * (bw - 16), ty = by + 8 + r() * (bw - 16);
          if (clear(tx, ty)) outside += treeAt(tx, ty, wooded);
        }
        continue;
      }
      const n = wooded ? 1 : 2 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const half = k % 2, row = Math.floor(k / 2);
        const w = bw / 2 - 4 - r() * 6, h = bw / 2 - 4 - r() * 8;
        const x = bx + half * (bw / 2) + 2, y = by + row * (bw / 2) + 2;
        if (!boxClear(x, y, w, h)) continue;
        const roofC = S.roofs[Math.floor(r() * S.roofs.length)]!;
        outside += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${roofC}" stroke="${S.roofEdge}" stroke-width="1.2"/>`
          + `<line x1="${f1(x)}" y1="${f1(y + h / 2)}" x2="${f1(x + w)}" y2="${f1(y + h / 2)}" stroke="${S.roofEdge}" stroke-opacity="0.45" stroke-width="1"/>`;
        if (night && r() > 0.5) outside += `<rect x="${f1(x + w * 0.3)}" y="${f1(y + h * 0.25)}" width="2.5" height="2.5" fill="#ffd98a" fill-opacity="0.8"/>`;
      }
    }
  }
  if (p.altitude >= 3000 || setting === "mountains") {
    const rings = Math.min(4, Math.max(setting === "mountains" ? 3 : 1, 1 + Math.floor(p.altitude / 3000)));
    for (let k = 0; k < rings; k++) {
      const pts: [number, number][] = [];
      for (let d = -180; d <= 180; d += 6) pts.push(at(walkOut(d) + 18 + k * 14 + 5 * Math.sin(d / 9 + k), d));
      outside += `<path d="${pathOf(pts)}Z" fill="none" stroke="${night ? "#6b6248" : "#efe3bd"}" stroke-opacity="0.55" stroke-width="1.6" stroke-dasharray="${k % 2 ? "5 4" : "none"}"/>`;
    }
  }
  // The concourse around the bowl.
  outside += `<path d="${pathOf(ext)}Z" fill="${S.walk}" stroke="${PALETTE.ink}" stroke-width="1.5"/>`;

  // The stands, in rows: box seats down the lines, an upper deck behind them
  // with its facade, wooden bleachers in the outfield, aisles and a crowd.
  const band = (a: (d: number) => number, b: (d: number) => number, from: number, to: number) =>
    `${pathOf(ring(b, from, to, 1.5))}${pathOf(ring(a, from, to, 1.5).reverse()).replace(/^M/, "L")}Z`;
  const rows = (a: (d: number) => number, b: (d: number) => number, from: number, to: number, color: string, every = 6) => {
    let s = "";
    for (let k = 1; ; k++) {
      const off = (d: number) => a(d) + k * every;
      if (k * every >= deepAt(0) * 2) break;
      const pts: [number, number][] = [];
      for (let d = from; d <= to + 1e-9; d += 1.5) if (off(d) < b(d) - 1.5) pts.push(at(off(d), d));
      if (pts.length > 1) s += `<path d="${pathOf(pts)}" fill="none" stroke="${color}" stroke-width="1" stroke-opacity="0.7"/>`;
    }
    return s;
  };
  const OF = 45;
  let stands = "";
  // The grandstand (D-175): bleachers only, one deck, two, three, or a bowl
  // that carries the upper deck around the outfield.
  const decks = p.stands ?? "double";
  const topFrom = (d: number) => upperFrom(d) + (outerAt(d) - upperFrom(d)) * 0.5;
  const deck3 = shade(S.upper, 0.8), topRow = shade(S.upperRow, 0.85);
  // Box seats (foul territory, both sides and behind the plate).
  for (const [from, to] of [[-180, -OF], [OF, 180]] as const) {
    if (decks === "bleachers") stands += `<path d="${band(innerAt, outerAt, from, to)}" fill="${S.bleach}"/>` + rows(innerAt, outerAt, from, to, S.bleachRow, 7);
    else if (decks === "single") stands += `<path d="${band(innerAt, outerAt, from, to)}" fill="${S.seat}"/>` + rows(innerAt, outerAt, from, to, S.seatRow);
    else {
      stands += `<path d="${band(innerAt, upperFrom, from, to)}" fill="${S.seat}"/>` + rows(innerAt, upperFrom, from, to, S.seatRow);
      if (decks === "triple") stands += `<path d="${band(upperFrom, topFrom, from, to)}" fill="${S.upper}"/>` + rows(upperFrom, topFrom, from, to, S.upperRow, 7)
        + `<path d="${band(topFrom, outerAt, from, to)}" fill="${deck3}"/>` + rows(topFrom, outerAt, from, to, topRow, 7);
      else stands += `<path d="${band(upperFrom, outerAt, from, to)}" fill="${S.upper}"/>` + rows(upperFrom, outerAt, from, to, S.upperRow, 7);
    }
  }
  // Bleachers (fair territory), the batter's eye cut out of them; a bowl decks them over.
  if (decks === "bowl") stands += `<path d="${band(innerAt, upperFrom, -OF, OF)}" fill="${S.bleach}"/>` + rows(innerAt, upperFrom, -OF, OF, S.bleachRow, 7)
    + `<path d="${band(upperFrom, outerAt, -OF, OF)}" fill="${S.upper}"/>` + rows(upperFrom, outerAt, -OF, OF, S.upperRow, 7);
  else stands += `<path d="${band(innerAt, outerAt, -OF, OF)}" fill="${S.bleach}"/>` + rows(innerAt, outerAt, -OF, OF, S.bleachRow, 7);
  stands += `<path d="${pathOf(ring(outerAt))}Z${pathOf([...inner].reverse())}Z" fill="url(#${id}c)" fill-rule="evenodd" fill-opacity="${S.crowd}"/>`;
  for (let d = -168; d <= 168; d += 14) {
    if (Math.abs(Math.abs(d) - OF) < 4) continue;
    const [x1, y1] = at(innerAt(d) + 1, d), [x2, y2] = at(outerAt(d) - 1, d);
    stands += `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${S.aisle}" stroke-width="2.2"/>`;
  }
  // The upper deck's facade, and the foul-pole ends of the bleachers.
  const facade = (f: (d: number) => number, from: number, to: number) => `<path d="${pathOf(ring(f, from, to, 1.5))}" fill="none" stroke="${S.facade}" stroke-width="3"/><path d="${pathOf(ring(f, from, to, 1.5))}" fill="none" stroke="${PALETTE.ink}" stroke-width="0.8" transform="translate(0 2)"/>`;
  if (decks === "triple") for (const [from, to] of [[-180, -OF + 2], [OF - 2, 180]] as const) stands += facade(topFrom, from, to);
  if (decks === "bowl") stands += facade(upperFrom, -OF + 2, -8) + facade(upperFrom, 8, OF - 2);
  if (decks !== "bleachers" && decks !== "single") for (const [from, to] of [[-180, -OF + 2], [OF - 2, 180]] as const) stands += `<path d="${pathOf(ring(upperFrom, from, to, 1.5))}" fill="none" stroke="${S.facade}" stroke-width="3"/><path d="${pathOf(ring(upperFrom, from, to, 1.5))}" fill="none" stroke="${PALETTE.ink}" stroke-width="0.8" transform="translate(0 2)"/>`;
  for (const sd of [-1, 1]) { const [x1, y1] = at(innerAt(sd * OF), sd * OF), [x2, y2] = at(outerAt(sd * OF), sd * OF); stands += `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${PALETTE.ink}" stroke-width="2"/>`; }
  const eye: [number, number][] = [...ring((d) => innerAt(d) - 1, -7, 7, 1), ...ring(outerAt, -7, 7, 1).reverse()];
  stands += `<path d="${pathOf(eye)}Z" fill="${p.backdrop === "poor" ? S.bleach : p.backdrop === "great" ? "#16301f" : "#24392b"}" stroke="${PALETTE.ink}" stroke-width="1.5"/>`;
  if (p.backdrop === "great") for (let k = 0; k < 6; k++) { const [x, y] = at(innerAt(0) + 10 + k * 7, -5 + (k % 3) * 5); stands += `<rect x="${f1(x - 4)}" y="${f1(y - 4)}" width="8" height="8" fill="${S.tree}"/>`; }
  if ((look.bullpens ?? "behind") === "behind") for (const side of [-1, 1]) {
    const c = side * 31, d0 = c - 5, d1 = c + 5;
    const pen: [number, number][] = [...ring((d) => innerAt(d) - 1, d0, d1, 1), ...ring((d) => innerAt(d) + 30, d0, d1, 1).reverse()];
    const [mx, my] = at(innerAt(c) + 16, c);
    stands += `<path d="${pathOf(pen)}Z" fill="${turf ? S.turf : S.grass2}" stroke="${PALETTE.ink}" stroke-width="1.5"/>`
      + `<circle cx="${f1(mx)}" cy="${f1(my)}" r="3.5" fill="${S.dirt}"/><rect x="${f1(mx - 1)}" y="${f1(my - 0.4)}" width="2" height="0.8" fill="${PALETTE.chalk}"/>`;
  }
  stands += `<path d="${pathOf(ring(outerAt))}Z" fill="none" stroke="${PALETTE.ink}" stroke-width="2.5"/><path d="${insideBowl}" fill="none" stroke="${PALETTE.ink}" stroke-width="1.5"/>`;

  // Dugouts along the lines, in front of the stands.
  let dugouts = "";
  for (const side of [-1, 1]) {
    const along = 75, perp = Math.min(foulDepth - 6, 34);
    const base = at(along, side * 45);
    const nx = side * Math.SQRT1_2, ny = Math.SQRT1_2;
    const cx = base[0] + nx * perp, cy = base[1] + ny * perp;
    dugouts += `<rect x="${f1(cx - 24)}" y="${f1(cy - 5)}" width="48" height="10" fill="#1a2a20" stroke="${PALETTE.ink}" stroke-width="1.5" transform="rotate(${side * 45} ${f1(cx)} ${f1(cy)})"/>`
      + `<rect x="${f1(cx - 22)}" y="${f1(cy - 4.5)}" width="44" height="2.5" fill="${S.facade}" fill-opacity="0.85" transform="rotate(${side * 45} ${f1(cx)} ${f1(cy)})"/>`;
  }

  // Light towers on the rim; at night the whole field glows under them.
  let lights = "";
  for (const d of [-128, -78, -34, 34, 78, 128]) {
    const [x, y] = at(outerAt(d) + 6, d);
    lights += `<g transform="rotate(${d} ${f1(x)} ${f1(y)})"><rect x="${f1(x - 8)}" y="${f1(y - 5)}" width="16" height="10" fill="#3a3f47" stroke="${PALETTE.ink}" stroke-width="1.2"/>`;
    for (let k = 0; k < 4; k++) for (let j = 0; j < 2; j++) lights += `<rect x="${f1(x - 6.5 + k * 3.6)}" y="${f1(y - 3.5 + j * 3.6)}" width="2.4" height="2.4" fill="${night ? "#fff6d6" : "#bdb59a"}"/>`;
    lights += `</g>`;
  }

  // The scoreboard over the right-center bleachers, with how the park plays.
  const pf = parkFactors(p, { limit: opts.limit });
  const sbD = 20, [sx, sy] = at(outerAt(sbD) - 4, sbD);
  const sbW = 108, sbH = 40;
  const sb = `<g transform="rotate(${sbD} ${f1(sx)} ${f1(sy)})">`
    + `<rect x="${f1(sx - sbW / 2 - 3)}" y="${f1(sy - sbH - 3)}" width="${sbW + 6}" height="${sbH + 6}" fill="${PALETTE.ink}"/>`
    + `<rect x="${f1(sx - sbW / 2)}" y="${f1(sy - sbH)}" width="${sbW}" height="${sbH}" fill="#163126" stroke="#0d1714" stroke-width="1"/>`
    + `<text x="${f1(sx)}" y="${f1(sy - sbH + 14)}" text-anchor="middle" font-size="11" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.amber}">${esc(fitName(look.brand?.trim() || p.name, 16).toUpperCase())}</text>`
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

  // The wall: a solid band outside the fence line, as thick as the wall is
  // tall (to scale-ish), with padding seams, the yellow line and foul poles.
  const wallOut: [number, number][] = [];
  for (const d of [...wallDegs].reverse()) wallOut.push(at(F(d) + wallT(d), d));
  const finish = look.wall ?? "padded";
  const W = WALLS[finish];
  let wall = `<path d="${pathOf(fence)}${pathOf(wallOut).replace(/^M/, "L")}Z" fill="${W.fill}" stroke="${PALETTE.ink}" stroke-width="1.4" stroke-linejoin="round"/>`;
  if (W.every) for (let d = -45 + W.every / 2; d < 45; d += W.every) {
    const [x1, y1] = at(F(d) + 0.6, d), [x2, y2] = at(F(d) + wallT(d) - 0.6, d);
    wall += `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${W.seam}" stroke-width="${finish === "chainlink" ? 0.5 : 0.9}"/>`;
  }
  if (finish === "brick" || finish === "wood") {
    // Courses of brick or planks: lines along the wall.
    for (const k of finish === "brick" ? [0.33, 0.66] : [0.5]) wall += `<path d="${pathOf(ring((d) => F(d) + wallT(d) * k, -45, 45, 1.5))}" fill="none" stroke="${W.seam}" stroke-width="0.6" stroke-opacity="0.8"/>`;
  }
  if (finish === "ivy") {
    // Leaves: a scatter of greens over the brick behind.
    for (let d = -44.5; d < 45; d += 0.9) {
      const [x, y] = at(F(d) + wallT(d) * (0.2 + 0.6 * r()), d);
      wall += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(1.1 + r() * 1.3)}" fill="${["#3d7a3a", "#2f6a31", "#4d8c45", "#7a3b2a"][Math.floor(r() * (r() > 0.97 ? 4 : 3))]}"/>`;
    }
  }
  // Tall stretches get a lighter face, like a big wall catching the sun.
  if (finish === "padded") for (let d = -45; d < 45; d += 1.5) if (wallH(d + 0.75) >= 25) {
    const pts = [at(F(d) + 1, d), at(F(d + 1.5) + 1, d + 1.5), at(F(d + 1.5) + wallT(d + 1.5) * 0.45, d + 1.5), at(F(d) + wallT(d) * 0.45, d)];
    wall += `<path d="${pathOf(pts)}Z" fill="#3b6e4f"/>`;
  }
  wall += `<path d="${pathOf(fence)}" fill="none" stroke="${PALETTE.amber}" stroke-width="1.8"/>`;
  const poleC = POLES[look.poles ?? "yellow"];
  for (const sd of [-1, 1]) {
    const [x, y] = at(F(sd * 45) + wallT(sd * 45) / 2, sd * 45);
    if (look.poles === "screen") {
      // A net wing on the fair side of the pole.
      const pts = [at(F(sd * 45) + 1, sd * 45), at(F(sd * 41) + 1, sd * 41)];
      wall += `<path d="${pathOf(pts)}" stroke="${PALETTE.chalk}" stroke-width="3" stroke-dasharray="1.2 1.2" fill="none"/>`;
    }
    wall += `<circle cx="${f1(x)}" cy="${f1(y)}" r="4" fill="${poleC}" stroke="${PALETTE.ink}" stroke-width="1.4"/>`;
  }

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

  // Grass extras (D-132): rings mowed from home plate; yard lines from a
  // football field the park shares; a hill in deep center; bullpens in foul
  // ground; words painted behind the plate.
  let grassX = "";
  if (mow === "rings") for (let rr = 150; rr < Math.max(F(0), F(-45), F(45)) + 20; rr += 36) grassX += `<circle cx="0" cy="0" r="${rr}" fill="none" stroke="${S.grass2}" stroke-width="18"/>`;
  if (look.gridiron) {
    const cy = -Math.min(F(0), F(-30), F(30)) * 0.62, half = 180, w = 160;
    grassX += `<rect x="${-half}" y="${f1(cy - w / 2)}" width="${half * 2}" height="${w}" fill="none" stroke="${PALETTE.chalk}" stroke-opacity="0.55" stroke-width="1.6"/>`;
    for (let k = -10; k <= 10; k++) {
      const x = k * 15, end = Math.abs(k) === 10;
      grassX += `<line x1="${x}" y1="${f1(cy - w / 2)}" x2="${x}" y2="${f1(cy + w / 2)}" stroke="${PALETTE.chalk}" stroke-opacity="${end ? 0.6 : k % 2 ? 0.25 : 0.45}" stroke-width="${end ? 1.6 : 1}"/>`;
    }
    for (const sx of [-1, 1]) grassX += `<rect x="${sx < 0 ? -half - 30 : half}" y="${f1(cy - w / 2)}" width="30" height="${w}" fill="${PALETTE.chalk}" fill-opacity="0.08"/>`;
  }
  if (grassX) grassX = `<g clip-path="url(#${id}f)">${grassX}</g>`;
  let hill = "";
  if (look.hill) {
    // An incline across the warning track in center: contour lines and a flagpole in play.
    const d0 = -14, d1 = 14;
    const band = (k: number) => ring((d) => F(d) - k * (1 - Math.pow(d / 15, 2)), d0, d1, 1);
    hill += `<path d="${pathOf(band(0))}${pathOf(band(34).reverse()).replace(/^M/, "L")}Z" fill="${turf ? S.turf : S.grass2}" stroke="${PALETTE.ink}" stroke-opacity="0.35" stroke-width="1"/>`;
    for (const k of [10, 20, 28]) hill += `<path d="${pathOf(band(k))}" fill="none" stroke="#2c5428" stroke-width="1" stroke-opacity="0.7"/>`;
    const [fx, fy] = at(F(-6) - 12, -6);
    hill += `<circle cx="${f1(fx)}" cy="${f1(fy)}" r="2.6" fill="${PALETTE.chalk}" stroke="${PALETTE.ink}" stroke-width="1"/>`;
  }
  let pens = "";
  if (look.bullpens === "foul") for (const side of [-1, 1]) {
    // Mounds in foul ground along the lines, in play, near the stands.
    const nx = side * Math.SQRT1_2, ny = Math.SQRT1_2;
    const perp = Math.max(10, Math.min(foulDepth - 9, 26));
    for (const along of [175, 205]) {
      const [bx, by] = at(along, side * 45);
      const cx = bx + nx * perp, cy = by + ny * perp;
      pens += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="4.5" fill="${S.dirt}" stroke="${PALETTE.ink}" stroke-opacity="0.4" stroke-width="0.8"/><rect x="${f1(cx - 1.2)}" y="${f1(cy - 0.4)}" width="2.4" height="0.8" fill="${PALETTE.chalk}"/>`;
    }
  }
  const yb = Math.max(20, foulDepth * 0.6), fs = Math.min(13, yb * 0.32);
  const brand = look.brand?.trim() ? `<path id="${id}br" d="M${f1(-yb * 1.7)} ${f1(yb * 0.75)}Q0 ${f1(yb * 1.35)} ${f1(yb * 1.7)} ${f1(yb * 0.75)}" fill="none"/><text font-size="${f1(fs)}" font-family="ui-monospace, Menlo, monospace" letter-spacing="2" fill="${PALETTE.chalk}" fill-opacity="0.75"><textPath href="#${id}br" startOffset="50%" text-anchor="middle">${esc(look.brand.trim().toUpperCase().slice(0, 40))}</textPath></text>` : "";

  // Infield.
  const base = 90 / Math.SQRT2;
  const diamond = `M0 0L${f1(base)} ${f1(-base)}L0 ${f1(-2 * base)}L${f1(-base)} ${f1(-base)}Z`;
  const infieldDirt = `M${f1(-base - 22)} ${f1(-base + 22)}A 95 95 0 0 1 ${f1(base + 22)} ${f1(-base + 22)}L0 18Z`;
  const bag = (x: number, y: number) => `<rect x="${f1(x - 2)}" y="${f1(y - 2)}" width="4" height="4" fill="${PALETTE.chalk}" transform="rotate(45 ${f1(x)} ${f1(y)})"/>`;
  const cut = (x: number, y: number, rr: number) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${rr}" fill="${S.dirt}"/>`;
  const boxes = `<rect x="-7.5" y="-3" width="4" height="6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/><rect x="3.5" y="-3" width="4" height="6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/>`;
  const onDeck = [-1, 1].map((sd) => { const [x, y] = at(38, sd * 120); return `<circle cx="${f1(x)}" cy="${f1(y)}" r="2.6" fill="none" stroke="${PALETTE.chalk}" stroke-width="0.7"/>`; }).join("");

  // The wind: thin streamers drifting across the field the way it blows, the
  // flag on the center-field pole, and a badge that says it in words.
  const cw = conditions(p);
  let wind = "", flag = "", badge = "";
  const [px, py] = at(outerAt(-9) - 8, -9);
  flag += `<rect x="${f1(px - 1.2)}" y="${f1(py - 1.2)}" width="2.4" height="2.4" fill="${PALETTE.chalk}"/>`;
  const showWind = (opts.wind ?? true) && cw.wind >= 0.5;
  if (showWind) {
    const t = (cw.toward * Math.PI) / 180;
    const v: [number, number] = [Math.sin(t), -Math.cos(t)], n: [number, number] = [Math.cos(t), Math.sin(t)];
    const cx = 0, cy = -F(0) * 0.5, span = Math.max(F(0), F(-45), F(45)) * 0.8;
    const lines = Math.min(11, 4 + Math.round(cw.wind / 3));
    const dur = Math.max(0.8, 5 - cw.wind * 0.18);
    for (let k = 0; k < lines; k++) {
      const o = (k / (lines - 1) - 0.5) * 2 * span;
      const L = span * 1.1;
      const ox = cx + n[0] * o, oy = cy + n[1] * o;
      wind += `<line class="${id}w" style="--wd:${dur.toFixed(2)}s;animation-delay:-${(r() * dur).toFixed(2)}s" x1="${f1(ox - v[0] * L)}" y1="${f1(oy - v[1] * L)}" x2="${f1(ox + v[0] * L)}" y2="${f1(oy + v[1] * L)}" stroke="${PALETTE.chalk}" stroke-opacity="${Math.min(0.6, 0.25 + cw.wind / 40).toFixed(2)}" stroke-width="2" stroke-linecap="round" stroke-dasharray="22 74"/>`;
    }
    wind = `<g clip-path="url(#${id}b)">${wind}</g>`;
    const fl = 10 + Math.min(cw.wind, 40) * 1.1;
    flag += `<path d="M${f1(px)} ${f1(py)}L${f1(px + v[0] * fl + n[0] * 4)} ${f1(py + v[1] * fl + n[1] * 4)}L${f1(px + n[0] * 8)} ${f1(py + n[1] * 8)}Z" fill="${PALETTE.hot}" stroke="${PALETTE.ink}" stroke-width="1"/>`;
  }
  {
    // The badge, bottom left: an arrow the way the wind blows on this drawing, and words.
    const k = Math.max(1, vw / 560);
    const bw = 132, bh = 46, bx = minX + 10, by = maxY - bh * k - 10;
    const ax = bx + 23, ay = by + bh / 2;
    badge = `<g transform="translate(${f1(bx)} ${f1(by)}) scale(${k.toFixed(3)}) translate(${f1(-bx)} ${f1(-by)})"><rect x="${f1(bx + 3)}" y="${f1(by + 3)}" width="${bw}" height="${bh}" fill="#000" fill-opacity="0.6"/><rect x="${f1(bx)}" y="${f1(by)}" width="${bw}" height="${bh}" fill="#163126" stroke="${PALETTE.ink}" stroke-width="2"/>`
      + `<circle cx="${f1(ax)}" cy="${f1(ay)}" r="16" fill="#0f2219" stroke="#4c6a5c" stroke-width="1.5"/>`;
    if (showWind) {
      const [dx, dy] = at(11, cw.toward);
      badge += `<line x1="${f1(ax - dx)}" y1="${f1(ay - dy)}" x2="${f1(ax + dx * 0.55)}" y2="${f1(ay + dy * 0.55)}" stroke="${PALETTE.amber}" stroke-width="3.2" marker-end="url(#${id}a)"/>`;
    } else badge += `<circle cx="${f1(ax)}" cy="${f1(ay)}" r="3" fill="${PALETTE.amber}"/>`;
    const words = p.roof === "dome" ? "UNDER A DOME" : showWind ? windWords(cw.toward).toUpperCase() : "CALM";
    badge += `<text x="${f1(bx + 46)}" y="${f1(by + 19)}" font-size="13" font-family="ui-monospace, Menlo, monospace" fill="${PALETTE.amber}">WIND ${showWind ? `${Math.round(cw.wind)} MPH` : ""}</text>`
      + `<text x="${f1(bx + 46)}" y="${f1(by + 35)}" font-size="${words.length > 12 ? 8.5 : 10}" font-family="ui-monospace, Menlo, monospace" fill="#EDE6D3">${esc(words)}</text></g>`;
  }

  // North arrow, when the park sits somewhere real.
  let north = "";
  if (opts.orient !== undefined) {
    const nx = maxX - 30, ny = maxY - 34;
    const [dx, dy] = at(16, -opts.orient);
    north = `<circle cx="${f1(nx)}" cy="${f1(ny)}" r="20" fill="${PALETTE.ink}" fill-opacity="0.75" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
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

  const title = `${p.name}: ${SECTORS.map((s) => `${p.fence[s]} ft`).join(", ")} from left to right; walls ${SECTORS.map((s) => p.wall[s]).join(", ")} ft${cw.wind >= 0.5 ? `; wind ${Math.round(cw.wind)} mph ${windWords(cw.toward)}` : ""}${p.roof !== "open" ? `; ${p.roof} roof` : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(minX)} ${f1(minY)} ${f1(vw)} ${f1(vh)}" width="${width}" height="${height}" role="img" aria-label="${esc(title)}">`
    + `<title>${esc(title)}</title>` + defs + style
    + outside
    + `<path d="${insideBowl}" fill="${turf ? S.turf : S.foul}"/>`
    + stands + lights + dugouts
    + `<path d="${fair}" fill="url(#${id}m)"/>`
    + grassX
    + heat
    + `<path d="${trackPath}" fill="${S.track}"/>`
    + hill + pens + brand
    + `<path d="${infieldDirt}" fill="${S.dirt}"/>`
    + `<path d="${diamond}" fill="${turf ? S.turf : S.grass}" stroke="${PALETTE.chalk}" stroke-width="1"/>`
    + cut(base, -base, 7) + cut(0, -2 * base, 7) + cut(-base, -base, 7) + cut(0, 0, 13)
    + `<circle cx="0" cy="${f1(-60.5)}" r="9" fill="${S.dirt}"/><rect x="-1.5" y="-61" width="3" height="1" fill="${PALETTE.chalk}"/>`
    + bag(base, -base) + bag(0, -2 * base) + bag(-base, -base) + boxes + onDeck
    + `<path d="M-2 -1L2 -1L2 1L0 3L-2 1Z" fill="${PALETTE.chalk}"/>`
    + `<line x1="0" y1="0" x2="${f1(fence[0]![0])}" y2="${f1(fence[0]![1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + `<line x1="0" y1="0" x2="${f1(fence[fence.length - 1]![0])}" y2="${f1(fence[fence.length - 1]![1])}" stroke="${PALETTE.chalk}" stroke-width="1.2"/>`
    + wall
    + (night ? `<path d="${insideBowl}" fill="url(#${id}g)"/>` : "")
    + wind + flag + sb + roof + north + badge
    + text
    + `</svg>`;
}

/** The drawing's frame for a park, so an overlay (a live game's ball) can share its coordinates. */
export function fieldViewBox(svg: string): [number, number, number, number] | null {
  const m = /viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/.exec(svg);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
}
