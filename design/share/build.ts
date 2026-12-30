/**
 * The picture a shared link shows, and the app's icons (D-192), drawn from the
 * game's own pixel art: the title screen's night park and seven little players,
 * one from each stretch of baseball history. None is a real person.
 *
 *   npx tsx --conditions @prime/source design/share/build.ts
 *
 * Writes apps/web/public/: share.png (1200 x 630), icon-512.png, icon-192.png,
 * apple-touch-icon.png and favicon.png. The share picture uses the page's web
 * fonts, so it needs Playwright with Chromium (NODE_PATH=$(npm root -g) finds a
 * global one); without it the icons are still written.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { SKINS, type Kit, type Look } from "../../apps/web/src/game/avatar.js";
import { dark, portrait, PORTRAIT, type Run } from "../../apps/web/src/game/sprite.js";
import { drawPark, NIGHT, type Brush } from "../../apps/web/src/ui/nightpark.js";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../../apps/web/public");
mkdirSync(out, { recursive: true });

// --- A small PNG writer ---------------------------------------------------------

class Pic {
  px: Uint8Array;
  constructor(public w: number, public h: number, bg = "#000000") { this.px = new Uint8Array(w * h * 3); this.rect(0, 0, w, h, bg); }
  rect(x: number, y: number, w: number, h: number, hex: string) {
    const n = parseInt(hex.slice(1), 16);
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) this.px.set([n >> 16, (n >> 8) & 255, n & 255], (j * this.w + i) * 3);
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) Buffer.from(this.px.buffer, y * this.w * 3, this.w * 3).copy(raw, y * (this.w * 3 + 1) + 1);
    const chunk = (type: string, body: Buffer) => {
      const b = Buffer.concat([Buffer.from(type, "latin1"), body]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
      len.writeUInt32BE(body.length);
      let c = 0xffffffff;
      for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
      crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
      return Buffer.concat([len, b, crc]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0); head.writeUInt32BE(this.h, 4); head.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  }
}

// --- The icon: a pennant on scoreboard green -------------------------------------

const INK = "#111512";
const COLORS: Record<string, string> = { k: INK, a: "#F2B53A", d: "#C98A1E", c: "#F3EEE2", r: "#B3362B" };
const ICON = [
  ".kkk............",
  ".kckkkkk........",
  ".kcrraakkk......",
  ".kcrraaaaakk....",
  ".kcrrakkkaaakk..",
  ".kcrrakaakaaaak.",
  ".kcrrakkkaaaaaak",
  ".kcrrakaaaaaadk.",
  ".kcrrakaaaadkk..",
  ".kcrraaaddkk....",
  ".kcrrddkkk......",
  ".kckkkkk........",
  ".kck............",
  ".kck............",
  ".kck............",
  ".kkk............",
];
function icon(size: number, cell: number): Buffer {
  const p = new Pic(size, size, "#1E3B2F");
  const wide = Math.max(...ICON.map((r) => r.replace(/\.+$/, "").length)), left = Math.round((size - (wide + 1) * cell) / 2), top = Math.round((size - ICON.length * cell) / 2);
  ICON.forEach((row, y) => [...row].forEach((c, x) => { if (COLORS[c]) p.rect(left + x * cell, top + y * cell, cell, cell, COLORS[c]!); }));
  return p.png();
}
writeFileSync(join(out, "favicon.png"), icon(48, 3));
writeFileSync(join(out, "apple-touch-icon.png"), icon(180, 9));
writeFileSync(join(out, "icon-192.png"), icon(192, 9));
writeFileSync(join(out, "icon-512.png"), icon(512, 23));

// --- The share picture --------------------------------------------------------------

const look = (l: Partial<Look> & Pick<Look, "era">): Look => ({
  role: "bat", lefty: false, skin: SKINS[1]!, shade: "#cf9b74", hair: "#2e1f16", hairStyle: "short", face: "none", build: "avg", cap: "classic", flap: 0,
  collar: "buttons", sleeves: "short", legs: "stirrups", items: [], notes: [], ...l,
});
const kit = (jersey: string, trim: string, k: Partial<Kit> = {}): Kit => ({ jersey, pants: jersey, trim, letters: trim, cap: trim, brim: trim, under: trim, ...k });
const TEAM: { year: string; look: Look; kit: Kit }[] = [
  { year: "1884", look: look({ era: "pioneer", role: "pitch", cap: "pillbox", collar: "bib", sleeves: "long", legs: "knickers", hairStyle: "slick", face: "handlebar" }), kit: kit("#efe5cc", "#8c2f24", { under: "#2a2724" }) },
  { year: "1911", look: look({ era: "deadball", cap: "deadball", collar: "laced", sleeves: "long", legs: "knickers", hairStyle: "slick", hair: "#7b4a24", skin: SKINS[0]!, shade: "#dcb393", lefty: true }), kit: kit("#efe5cc", "#22466b", { under: "#2a2724", pinstripes: true }) },
  { year: "1937", look: look({ era: "golden", sleeves: "long", legs: "knickers", skin: SKINS[4]!, shade: "#72452a", hair: "#17120e", hairStyle: "slick", build: "stocky", items: ["forearms", "pinetar", "star"] }), kit: kit("#efe5cc", "#2f5a3a", { under: "#2a2724" }) },
  { year: "1955", look: look({ era: "postwar", role: "catch", cap: "backwards", legs: "knickers", hairStyle: "crew", hair: "#a8742f" }), kit: kit("#f4f1e8", "#1f4e8c") },
  { year: "1976", look: look({ era: "seventies", role: "pitch", cap: "twotone", collar: "pullover", skin: SKINS[3]!, shade: "#9c633e", hair: "#17120e", hairStyle: "big", face: "mustache", items: ["whiteshoes"] }), kit: kit("#f2b53a", "#8c2f24", { brim: "#f2b53a" }) },
  { year: "1988", look: look({ era: "eighties", cap: "helmet", flap: 1, hairStyle: "mullet", hair: "#7b4a24", face: "mustache", items: ["eyeblack", "gloves", "wristbands"] }), kit: kit("#b4b3ab", "#5a3f7f") },
  { year: "2025", look: look({ era: "modern", role: "pitch", cap: "modern", legs: "long", hairStyle: "long", face: "bigbeard", skin: SKINS[2]!, shade: "#b98159", lefty: true, items: ["chain", "flame", "sleeve"] }), kit: kit("#f4f1e8", "#b3362b") },
];
const rects = (runs: Run[]) => runs.map(([x, y, w, c]) => `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${c}"/>`).join("");
const men = TEAM.map(({ year, look: l, kit: k }) => `<figure><svg viewBox="0 0 ${PORTRAIT.w} ${PORTRAIT.h}" shape-rendering="crispEdges"><ellipse cx="12" cy="30.4" rx="8" ry="1.3" fill="${dark("#2f7a3a", 0.5)}"/>${rects(portrait(l, k))}</svg><figcaption>${year}</figcaption></figure>`).join("");

const park = new Pic(NIGHT.w, NIGHT.h);
const brush = { fillStyle: "#000000", font: "", fillRect: (x: number, y: number, w: number, h: number) => park.rect(Math.round(x), Math.round(y), w, h, String(brush.fillStyle)), fillText: () => {} } as Brush;
drawPark(brush, 700, "");

const html = `<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&family=IBM+Plex+Sans+Condensed:wght@600;700&family=Silkscreen&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;background:#0b1320}
.park{position:absolute;left:0;top:-14px;width:1200px;height:675px;image-rendering:pixelated}
.shade{position:absolute;inset:0;background:rgba(11,19,32,.42)}
header{position:absolute;left:0;right:0;top:34px;text-align:center}
h1{font:900 176px/.86 "Big Shoulders Display";text-transform:uppercase;letter-spacing:.012em;color:#F3EEE2;text-shadow:5px 5px 0 #111512,10px 10px 0 #B3362B}
p{display:inline-block;margin-top:26px;padding:9px 18px 11px;background:#F2B53A;color:#1B1D1A;border:4px solid #111512;box-shadow:6px 6px 0 #111512;font:700 34px/1.1 "IBM Plex Sans Condensed"}
.team{position:absolute;left:26px;right:26px;bottom:18px;display:flex;justify-content:space-between}
figure{width:164px;position:relative;height:300px}
figure svg{position:absolute;left:-20px;bottom:36px;width:204px;height:272px}
figcaption{position:absolute;left:50%;bottom:0;transform:translateX(-50%);font:400 24px/1 Silkscreen;color:#F2B53A;background:#111512;padding:5px 9px 8px}
</style>
<img class="park" src="data:image/png;base64,${park.png().toString("base64")}" alt=""><div class="shade"></div>
<header><h1>Pennant Chase</h1><p>Draft any season since 1871. Play your friends.</p></header>
<div class="team">${men}</div>`;

async function shoot(): Promise<void> {
  try {
    const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: { launch(): Promise<any> } };
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, "share.png") });
    await browser.close();
    console.log("share.png and the icons are in apps/web/public");
  } catch (e) {
    console.log(`The icons are in apps/web/public. No share.png: ${(e as Error).message.split("\n")[0]}`);
  }
}
void shoot();
