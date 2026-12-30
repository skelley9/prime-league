/**
 * The night ballpark behind the title: crowd, light towers, scoreboard, mowed
 * outfield. Drawn from code on a small canvas, for the front door and for the
 * picture a shared link shows (design/share/build.ts, D-192).
 */
export const NIGHT = { w: 192, h: 108 };
const W = NIGHT.w, H = NIGHT.h;

/** Seeded pixel noise, so the crowd is the same crowd every visit. */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** What the drawing needs of a canvas. */
export type Brush = Pick<CanvasRenderingContext2D, "fillStyle" | "font" | "fillRect" | "fillText">;

export function drawPark(ctx: Brush, t: number, line: string) {
  const r = rng(7);
  const px = (x: number, y: number, c: string, w = 1, h = 1) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  // Sky in flat bands (no gradients).
  const sky = ["#0b1320", "#0e1828", "#111d30", "#142238", "#172840"];
  for (let i = 0; i < 5; i++) px(0, i * 8, sky[i]!, W, 8);
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(r() * W), y = Math.floor(r() * 34), tw = Math.sin(t / 600 + i) > 0.6;
    px(x, y, tw ? "#f3eee2" : "#6f7d93");
  }
  // Skyline behind the stands.
  let x = 0;
  while (x < W) {
    const w = 6 + Math.floor(r() * 12), h = 6 + Math.floor(r() * 16);
    px(x, 40 - h, "#0a0f17", w, h);
    for (let wy = 40 - h + 2; wy < 38; wy += 3) for (let wx = x + 1; wx < x + w - 1; wx += 3) if (r() > 0.55) px(wx, wy, "#d9a63a");
    x += w + 1;
  }
  // Upper deck and crowd.
  px(0, 38, "#2b2f36", W, 24);
  const shirts = ["#B3362B", "#F3EEE2", "#1F4E8C", "#F2B53A", "#C8692F", "#6E97CB", "#EDE6D3", "#4A4A42"];
  for (let y = 40; y < 60; y += 2) for (let cx = 0; cx < W; cx += 2) {
    if (r() > 0.18) {
      const c = shirts[Math.floor(r() * shirts.length)]!;
      const bob = Math.sin(t / 300 + cx * 0.7 + y) > 0.92 ? -1 : 0;
      px(cx, y + bob, c);
      px(cx, y + 1 + bob, "#d8b08c");
    }
  }
  // Light towers.
  for (const lx of [14, W - 22]) {
    px(lx + 3, 8, "#3a3f47", 2, 54);
    px(lx, 4, "#3a3f47", 9, 6);
    for (let by = 5; by < 9; by += 2) for (let bx = lx + 1; bx < lx + 8; bx += 2) px(bx, by, Math.sin(t / 900 + bx) > -0.9 ? "#fff6d6" : "#d9c27a");
  }
  // Outfield wall with the scoreboard.
  px(0, 62, "#1E3B2F", W, 8);
  px(0, 61, "#0d1714", W, 1);
  const sbx = 70, sbw = 52;
  px(sbx - 2, 44, "#0d1714", sbw + 4, 20);
  px(sbx, 46, "#163126", sbw, 16);
  ctx.fillStyle = "#F2B53A";
  ctx.font = "7px monospace";
  ctx.fillText(line.slice(0, 12), sbx + 2, 53);
  ctx.fillStyle = "#EDE6D3";
  ctx.fillText(new Date().getFullYear() > 2000 ? "1871-2025" : "", sbx + 2, 60);
  // Grass with mowing stripes, and the dirt.
  for (let y = 70; y < H; y++) px(0, y, (Math.floor((y - 70) / 4) % 2) ? "#2f7a3a" : "#348343", W, 1);
  const cx = W / 2;
  for (let y = 80; y < H; y++) {
    const half = (y - 80) * 2.2 + 6;
    px(Math.round(cx - half), y, "#a8693b", Math.round(half * 2), 1);
    const inner = (y - 86) * 1.5;
    if (y > 88 && inner > 0) px(Math.round(cx - inner), y, (Math.floor((y - 70) / 4) % 2) ? "#2f7a3a" : "#348343", Math.round(inner * 2), 1);
  }
  // Bases and mound.
  px(cx - 2, 89, "#c38150", 5, 3);
  px(cx - 1, 82, "#f3eee2", 2, 2);
  px(cx - 26, 93, "#f3eee2", 2, 2);
  px(cx + 24, 93, "#f3eee2", 2, 2);
  px(cx - 1, 104, "#f3eee2", 3, 2);
  // Pitcher and batter.
  px(cx, 86, "#f3eee2", 1, 3); px(cx, 85, "#d8b08c");
  px(cx + 4, 101, "#f3eee2", 1, 3); px(cx + 4, 100, "#d8b08c"); px(cx + 5, 99, "#8a5a2b", 1, 3);
  // A pitch on its way, now and then.
  const phase = (t / 1400) % 1;
  if (phase < 0.5) px(cx + Math.round(phase * 8), 88 + Math.round(phase * 26), "#ffffff");
}
