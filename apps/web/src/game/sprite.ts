/**
 * Pixel painter for the little players (D-180). A sprite is painted on a
 * small grid, layer by layer, mirrored for a lefty, then given a one-pixel ink
 * outline, and handed back as horizontal runs of one color (few SVG rects).
 *
 * Two sizes: the card portrait (24 x 32, standing, bat on the shoulder or
 * glove at the chest) and the field sprite (12 x 17) in poses for the live
 * game: standing, running, at bat, swinging, pitching, catching.
 */
import type { Kit, Look } from "./avatar.js";

export const INK = "#1b1d1a";
const WOOD = "#d9a85b", WOOD_D = "#a8742f", TAR = "#4a2f1c";
const LEATHER = "#8a5a2b", LEATHER_D = "#5e3a18", GOLD = "#f2b53a", WHITE = "#fbf8ee";

export type Run = [x: number, y: number, w: number, color: string];

class Grid {
  c: (string | null)[];
  constructor(public w: number, public h: number) { this.c = new Array(w * h).fill(null); }
  px(x: number, y: number, col: string | null) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = col; }
  rect(x: number, y: number, w: number, h: number, col: string | null) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, col); }
  get(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.c[y * this.w + x]! : null; }
  line(x0: number, y0: number, x1: number, y1: number, col: string, thick = 1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++) {
      const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n);
      this.rect(x, y, thick, 1, col);
    }
  }
  mirror() {
    const out = new Array(this.w * this.h).fill(null);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) out[y * this.w + (this.w - 1 - x)] = this.c[y * this.w + x];
    this.c = out;
  }
  /** One-pixel ink outline around everything painted. */
  outline(ink = INK) {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.get(x, y)) continue;
      if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(y * this.w + x);
    }
    for (const i of add) this.c[i] = ink;
  }
  runs(): Run[] {
    const out: Run[] = [];
    for (let y = 0; y < this.h; y++) {
      let x = 0;
      while (x < this.w) {
        const col = this.c[y * this.w + x];
        if (!col) { x++; continue; }
        let e = x + 1;
        while (e < this.w && this.c[y * this.w + e] === col) e++;
        out.push([x, y, e - x, col]);
        x = e;
      }
    }
    return out;
  }
}

const has = (l: Look, it: string) => (l.items as string[]).includes(it);
/** A darker shade of a hex color. */
export function dark(hex: string, k = 0.72): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0");
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

/** The kit as this face wears it: a cap close to the color of his skin reads as a bald head, so it goes darker (D-199). */
function capOff(k: Kit, skin: string): Kit {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const apart = (col: string) => { const s = rgb(skin); let c = col; for (let i = 0; i < 4 && Math.hypot(...rgb(c).map((v, j) => v - s[j]!)) < 100; i++) c = dark(c, 0.8); return c; };
  return { ...k, cap: apart(k.cap), brim: apart(k.brim) };
}

// --- The card portrait ---------------------------------------------------------

export const PORTRAIT = { w: 24, h: 32 };

/** The card portrait: drawn as a righty, mirrored for a lefty. */
export function portrait(l: Look, kit: Kit): Run[] {
  const k = capOff(kit, l.skin);
  const g = new Grid(PORTRAIT.w, PORTRAIT.h);
  const tx0 = l.build === "stocky" ? 6 : l.build === "slim" ? 8 : 7;
  const tx1 = l.build === "stocky" ? 17 : l.build === "slim" ? 15 : 16; // inclusive
  const tw = tx1 - tx0 + 1;
  const hair = l.hair, skin = l.skin, shade = l.shade;
  const arm = has(l, "forearms") ? 3 : 2;

  // Legs and socks first (the jersey hangs over).
  const legL = tx0 + 1, legR = tx1 - 3;
  const pantsTo = l.legs === "long" ? 28 : l.legs === "knickers" ? 24 : 25;
  g.rect(tx0, 22, tw, 2, k.pants);
  g.rect(legL, 24, 3, pantsTo - 23, k.pants); g.rect(legR, 24, 3, pantsTo - 23, k.pants);
  const sockTop = pantsTo + 1;
  for (const lx of [legL, legR]) {
    if (sockTop <= 28) {
      if (l.legs === "stirrups") { g.rect(lx, sockTop, 3, 29 - sockTop, WHITE); g.rect(lx, sockTop, 3, 2, k.trim); g.px(lx + 1, sockTop + 1, WHITE); }
      else if (l.legs === "knickers") { g.rect(lx, sockTop, 3, 29 - sockTop, k.trim); if (l.era === "pioneer") g.rect(lx, sockTop + 2, 3, 1, k.jersey); }
      else g.rect(lx, sockTop, 3, 29 - sockTop, k.trim);
    }
    const shoe = has(l, "goldcleats") ? GOLD : has(l, "whiteshoes") ? WHITE : "#23201c";
    g.rect(lx - (lx === legL ? 1 : 0), 29, 4, 1, shoe);
  }
  if (k.pinstripes) for (let x = tx0 + 1; x <= tx1; x += 2) for (let y = 22; y <= pantsTo; y++) if (g.get(x, y) === k.pants) g.px(x, y, dark(k.pants, 0.86));
  if (has(l, "dirt")) for (const [x, y] of [[legL, 25], [legL + 2, 24], [legR + 1, 26], [legR, 23], [tx0 + 2, 22]] as [number, number][]) g.px(x, y, "#9a7550");

  // Jersey.
  g.rect(tx0, 14, tw, 7, l.role === "catch" ? "#2e2b28" : k.jersey);
  if (l.role !== "catch") {
    if (k.pinstripes) for (let x = tx0 + 1; x <= tx1; x += 2) for (let y = 15; y <= 20; y++) g.px(x, y, dark(k.jersey, 0.86));
    switch (l.collar) {
      case "bib": g.rect(9, 14, 6, 5, k.trim); g.px(11, 15, k.jersey); g.px(12, 16, k.jersey); g.px(11, 17, k.jersey); break;
      case "laced": g.rect(9, 14, 2, 1, k.trim); g.rect(13, 14, 2, 1, k.trim); g.px(11, 14, skin); g.px(12, 14, skin); g.px(11, 15, k.trim); g.px(12, 16, k.trim); break;
      case "pullover": g.rect(10, 14, 4, 1, k.trim); g.px(11, 15, k.trim); g.px(12, 15, k.trim); g.px(11, 14, skin); g.px(12, 14, skin); g.rect(tx0, 20, tw, 1, k.trim); break;
      default: {
        g.px(11, 14, skin); g.px(12, 14, skin);
        for (let y = 15; y <= 20; y++) g.px(12, y, dark(k.jersey, 0.8));
        // The script across the chest.
        [1, 1, 0, 1, 1, 1].forEach((on, i) => { if (on) g.px(9 + i, 16, k.letters); });
        g.px(10, 17, k.letters); g.px(14, 17, k.letters);
      }
    }
    if (l.collar !== "bib") { g.rect(14, 18, 1, 2, k.letters); g.rect(15, 18, 1, 2, k.letters); }
    if (has(l, "dirt")) { g.px(tx0 + 1, 19, "#9a7550"); g.px(tx0 + 2, 20, "#9a7550"); g.px(tx1 - 1, 17, "#9a7550"); }
  } else {
    // A catcher's chest protector over the jersey.
    g.rect(tx0, 14, tw, 7, k.jersey);
    g.rect(tx0 + 1, 14, tw - 2, 7, "#2e2b28");
    for (let y = 15; y <= 19; y += 2) g.rect(tx0 + 2, y, tw - 4, 1, "#47423c");
    g.px(11, 14, skin); g.px(12, 14, skin);
  }
  if (has(l, "chain")) { g.px(10, 15, GOLD); g.px(11, 16, GOLD); g.px(12, 16, GOLD); g.px(13, 15, GOLD); }
  // Belt (the seventies pullover has none).
  if (l.collar !== "pullover") { g.rect(tx0, 21, tw, 1, l.era === "pioneer" || l.era === "deadball" ? k.trim : "#23201c"); g.px(11, 21, "#c9c2a8"); }
  else g.rect(tx0, 21, tw, 1, k.pants);
  if (has(l, "goldglove") && l.role === "bat") { g.rect(tx1 - 1, 21, 3, 3, LEATHER); g.px(tx1, 22, GOLD); g.px(tx1 + 1, 21, GOLD); }

  // Arms: sleeve, then forearm (skin or undershirt), then the hands.
  const longS = l.sleeves === "long" || has(l, "sleeve");
  const aL = tx0 - arm, aR = tx1 + 1;
  for (const [ax, side] of [[aL, 0], [aR, 1]] as [number, number][]) {
    g.rect(ax, 14, arm, 3, k.jersey);
    const fore = l.sleeves === "long" ? k.under : has(l, "sleeve") && side === 1 ? k.under : skin;
    g.rect(ax, 17, arm, 3, fore);
    if (!longS && side === 0) g.px(ax, 17, shade);
    if (has(l, "wristbands")) g.rect(ax, 19, arm, 1, WHITE);
    if (has(l, "armguard") && side === 1) g.rect(ax, 17, arm, 2, "#2e2b28");
    const hand = has(l, "gloves") ? (side === 0 ? k.trim : WHITE) : skin;
    g.rect(ax, 20, arm, 2, hand);
  }
  if (l.sleeves === "long" && l.era !== "pioneer") { g.rect(aL, 16, arm, 1, k.under); g.rect(aR, 16, arm, 1, k.under); }

  // What's in his hands.
  if (l.role === "bat") {
    // Bat on the right shoulder: from the hands up past the cap.
    const bat = has(l, "pinetar") ? TAR : WOOD;
    g.line(aL, 21, aL - 3, 3, WOOD_D, 1);
    g.line(aL - 1, 14, aL - 3, 3, bat, 2);
    g.px(aL, 22, WOOD_D);
  } else if (l.role === "pitch") {
    // Glove held at the belt, ball hidden in it.
    const glove = has(l, "goldglove") ? GOLD : LEATHER;
    g.rect(tx1 - 4, 16, 5, 5, glove); g.rect(tx1 - 4, 16, 1, 5, LEATHER_D); g.px(tx1 - 2, 17, LEATHER_D);
    if (has(l, "flame")) { g.px(tx1 - 3, 15, "#e0542e"); g.px(tx1 - 1, 15, GOLD); g.px(tx1 - 2, 14, "#e0542e"); g.px(tx1, 16, "#e0542e"); }
    g.rect(aL, 20, arm, 2, has(l, "gloves") ? WHITE : skin);
  } else {
    // The catcher holds his mask.
    g.rect(aR, 20, 4, 5, "#3a3631");
    for (let y = 21; y <= 23; y++) g.rect(aR + 1, y, 2, 1, y % 2 ? "#8d877c" : "#3a3631");
    g.rect(aL - 1, 17, 4, 5, LEATHER); g.px(aL, 18, LEATHER_D);
  }
  if (has(l, "star")) { g.px(aR + (arm - 1), 15, GOLD); g.px(aR, 15, GOLD); }

  // Neck and head.
  g.rect(10, 13, 4, 1, shade);
  g.rect(8, 6, 8, 7, skin);
  g.px(7, 9, skin); g.px(16, 9, skin); g.px(8, 12, shade); g.px(15, 12, shade);
  // Hair under the cap.
  switch (l.hairStyle) {
    case "big": g.rect(6, 4, 2, 7, hair); g.rect(16, 4, 2, 7, hair); g.rect(7, 3, 10, 2, hair); break;
    case "mullet": g.rect(7, 6, 1, 8, hair); g.rect(16, 6, 1, 8, hair); g.rect(8, 6, 1, 2, hair); g.rect(15, 6, 1, 2, hair); break;
    case "long": g.rect(7, 6, 1, 9, hair); g.rect(16, 6, 1, 9, hair); g.rect(8, 6, 1, 3, hair); g.rect(15, 6, 1, 3, hair); break;
    case "slick": g.rect(8, 6, 1, 2, hair); g.rect(15, 6, 1, 2, hair); break;
    case "crew": g.px(8, 6, hair); g.px(15, 6, hair); break;
    case "shaved": break;
    default: g.rect(8, 6, 1, 3, hair); g.rect(15, 6, 1, 3, hair);
  }
  // Eyes, nose, mouth.
  g.rect(10, 8, 1, 2, INK); g.rect(13, 8, 1, 2, INK);
  g.px(10, 8, "#3b3631"); g.px(13, 8, "#3b3631");
  g.px(12, 10, shade);
  g.rect(11, 11, 2, 1, "#8a4636");
  if (has(l, "eyeblack")) { g.rect(9, 10, 2, 1, INK); g.rect(13, 10, 2, 1, INK); }
  if (has(l, "glasses")) { g.rect(9, 8, 3, 2, "#2a2a2a"); g.rect(12, 8, 3, 2, "#2a2a2a"); g.px(10, 8, "#a9cbd8"); g.px(13, 8, "#a9cbd8"); }
  // Facial hair.
  switch (l.face) {
    case "mustache": g.rect(10, 10, 4, 1, hair); break;
    case "handlebar": g.rect(10, 10, 4, 1, hair); g.px(9, 11, hair); g.px(14, 11, hair); g.px(9, 10, hair); g.px(14, 10, hair); break;
    case "walrus": g.rect(9, 10, 6, 2, hair); break;
    case "goatee": g.rect(10, 10, 4, 1, hair); g.rect(11, 12, 2, 1, hair); g.px(11, 11, "#8a4636"); break;
    case "chinstrap": g.rect(8, 9, 1, 4, hair); g.rect(15, 9, 1, 4, hair); g.rect(9, 12, 6, 1, hair); break;
    case "sideburns": g.rect(8, 7, 1, 4, hair); g.rect(15, 7, 1, 4, hair); break;
    case "beard": g.rect(8, 9, 1, 4, hair); g.rect(15, 9, 1, 4, hair); g.rect(9, 10, 6, 3, hair); g.rect(11, 11, 2, 1, "#8a4636"); break;
    case "bigbeard": g.rect(8, 9, 8, 5, hair); g.rect(9, 14, 6, 1, hair); g.rect(11, 11, 2, 1, "#8a4636"); g.rect(10, 8, 1, 2, INK); g.rect(13, 8, 1, 2, INK); break;
  }
  // The cap (or helmet).
  const cc = k.cap, br = k.brim;
  switch (l.cap) {
    case "pillbox":
      g.rect(8, 1, 8, 5, cc); g.rect(8, 2, 8, 1, k.jersey); g.rect(8, 4, 8, 1, k.jersey); g.rect(9, 6, 6, 1, br); break;
    case "deadball":
      g.rect(9, 3, 6, 1, cc); g.rect(8, 4, 8, 2, cc); g.rect(8, 6, 8, 1, br); g.px(11, 4, k.jersey); break;
    case "helmet": {
      const hc = cc;
      g.rect(9, 2, 6, 1, hc); g.rect(8, 3, 8, 4, hc); g.rect(7, 4, 1, 3, hc); g.rect(16, 4, 1, 3, hc);
      g.px(10, 3, "#ffffff"); g.px(11, 3, dark(hc, 1.35));
      g.rect(8, 6, 8, 1, dark(hc, 0.8));
      if (l.flap) { g.rect(16, 5, 2, 5, hc); g.px(17, 8, dark(hc, 0.7)); }
      if (has(l, "jawguard")) { g.rect(15, 10, 2, 3, dark(hc, 0.8)); }
      break;
    }
    case "backwards":
      g.rect(9, 2, 6, 1, cc); g.rect(8, 3, 8, 3, cc); g.rect(10, 5, 4, 1, skin); g.rect(9, 1, 6, 1, br); break;
    case "twotone":
      g.rect(9, 2, 6, 1, cc); g.rect(8, 3, 8, 3, cc); g.rect(10, 3, 4, 3, k.jersey === k.cap ? WHITE : k.jersey); g.rect(7, 6, 10, 1, br); g.px(11, 4, k.letters); g.px(12, 4, k.letters); break;
    case "modern":
      g.rect(9, 1, 6, 1, cc); g.rect(8, 2, 8, 4, cc); g.rect(7, 6, 10, 1, br); g.px(7, 7, br); g.px(16, 7, br); g.px(11, 3, k.letters); g.px(12, 3, k.letters); g.px(11, 4, k.letters); break;
    default:
      g.rect(9, 2, 6, 1, cc); g.rect(8, 3, 8, 3, cc); g.rect(7, 6, 10, 1, br); g.px(11, 4, k.letters); g.px(12, 4, k.letters);
  }
  if (has(l, "shades") && l.cap !== "helmet") { g.rect(9, 5, 6, 1, "#26231f"); g.px(10, 5, "#6fb6d6"); g.px(13, 5, "#6fb6d6"); }
  // Stern brows for an ace.
  if (l.role === "pitch" && has(l, "star")) { g.px(9, 7, hair); g.px(10, 7, hair); g.px(13, 7, hair); g.px(14, 7, hair); }

  if (l.lefty) g.mirror();
  g.outline();
  return g.runs();
}

// --- Field sprites -----------------------------------------------------------

export const FIELD = { w: 12, h: 17 };
export type Pose = "stand" | "run1" | "run2" | "bat" | "swing" | "pitch" | "throw" | "catch" | "crouch";

/** A small player for the field, facing the viewer (or away, for a batter). */
export function fieldSprite(l: Look, kit: Kit, pose: Pose, helmet = false): Run[] {
  const k = capOff(kit, l.skin);
  const g = new Grid(FIELD.w, FIELD.h);
  const skin = l.skin, hair = l.hair;
  const crouch = pose === "crouch";
  const top = crouch ? 3 : 0;
  // Legs.
  const by = 11 + top;
  const sock = l.legs === "long" ? k.pants : k.trim;
  const shoe = has(l, "goldcleats") ? GOLD : has(l, "whiteshoes") ? WHITE : "#23201c";
  if (crouch) {
    g.rect(2, 13, 8, 2, k.pants); g.rect(1, 15, 3, 1, shoe); g.rect(8, 15, 3, 1, shoe);
  } else if (pose === "run1" || pose === "run2") {
    const a = pose === "run1";
    g.rect(4, by, 4, 2, k.pants);
    g.rect(a ? 2 : 5, by + 2, 2, 2, sock); g.rect(a ? 7 : 4, by + 2, 2, 1, sock);
    g.rect(a ? 1 : 5, by + 4, 3, 1, shoe); g.rect(a ? 8 : 4, by + 3, 2, 1, shoe);
  } else {
    g.rect(4, by, 4, 2, k.pants);
    g.rect(4, by + 2, 1, 2, sock); g.rect(7, by + 2, 1, 2, sock);
    g.rect(3, by + 4, 2, 1, shoe); g.rect(7, by + 4, 2, 1, shoe);
    if (pose === "swing") { g.rect(3, by + 2, 1, 2, sock); }
  }
  // Body.
  const wide = l.build === "stocky" ? 1 : 0;
  g.rect(3 - wide, 6 + top, 6 + wide * 2, 5, l.role === "catch" && (crouch || pose === "stand") ? "#2e2b28" : k.jersey);
  if (has(l, "dirt")) g.px(4, 9 + top, "#9a7550");
  if (has(l, "chain")) g.px(5, 6 + top, GOLD);
  // Arms by pose.
  const hand = has(l, "gloves") ? WHITE : skin;
  switch (pose) {
    case "bat":
      g.rect(9 + wide, 6, 1, 3, k.jersey); g.px(9 + wide, 8, hand);
      g.line(9 + wide, 8, 11, 1, has(l, "pinetar") ? TAR : WOOD); break;
    case "swing":
      g.rect(1 - wide, 7, 2, 1, k.jersey); g.rect(9, 7, 2, 1, k.jersey);
      g.line(0, 6, 11, 6, has(l, "pinetar") ? TAR : WOOD); break;
    case "pitch":
      g.rect(9 + wide, 3, 1, 4, k.jersey); g.px(9 + wide, 2, WHITE); g.rect(1 - wide, 7, 2, 3, LEATHER); break;
    case "throw":
      g.rect(9 + wide, 7, 2, 1, k.jersey); g.px(11, 7, WHITE); g.rect(1 - wide, 7, 2, 2, LEATHER); break;
    case "catch":
      g.rect(2 - wide, 2 + top, 1, 4, k.jersey); g.rect(1 - wide, 0 + top, 3, 2, has(l, "goldglove") ? GOLD : LEATHER); g.rect(9 + wide, 7 + top, 1, 3, k.jersey); break;
    case "crouch":
      g.rect(1, 8, 3, 3, LEATHER); g.rect(9, 9, 1, 2, k.jersey); break;
    default:
      g.rect(2 - wide, 7 + top, 1, 3, k.jersey); g.rect(9 + wide, 7 + top, 1, 3, k.jersey);
      g.px(2 - wide, 10 + top, l.role === "bat" ? hand : LEATHER); g.px(9 + wide, 10 + top, hand);
  }
  // Head.
  g.rect(3, 1 + top, 6, 5, skin);
  if (l.face !== "none" && l.face !== "sideburns") g.rect(l.face === "beard" || l.face === "bigbeard" || l.face === "walrus" ? 3 : 4, 4 + top, l.face === "beard" || l.face === "bigbeard" || l.face === "walrus" ? 6 : 4, l.face === "bigbeard" ? 2 : 1, hair);
  g.px(4, 3 + top, INK); g.px(7, 3 + top, INK);
  if (l.hairStyle === "big" || l.hairStyle === "long" || l.hairStyle === "mullet") { g.rect(2, 2 + top, 1, 4, hair); g.rect(9, 2 + top, 1, 4, hair); }
  // Cap or helmet.
  const cc = k.cap;
  if (l.role === "catch" && (crouch || pose === "stand")) {
    g.rect(3, 0 + top, 6, 2, cc); g.rect(3, 2 + top, 6, 4, "#3a3631"); g.rect(4, 3 + top, 4, 1, "#8d877c"); g.rect(4, 5 + top, 4, 1, "#8d877c");
  } else if (helmet) {
    g.rect(3, 0, 6, 3, cc); g.rect(2, 1, 1, 3, cc); g.px(4, 0, dark(cc, 1.35));
    if (l.flap) g.rect(9, 1, 1, 4, cc);
  } else if (l.cap === "pillbox") {
    g.rect(3, top - 1, 6, 3, cc); g.rect(3, top, 6, 1, k.jersey); g.rect(3, 2 + top, 7, 1, k.brim);
  } else {
    g.rect(3, top, 6, 2, cc); g.rect(3, 2 + top, 7, 1, k.brim);
  }
  if (l.lefty) g.mirror();
  g.outline();
  return g.runs();
}
