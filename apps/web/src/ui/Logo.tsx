/**
 * Club logos (D-133): a built-in designer, not uploads. A logo is a shape,
 * two or three colors, a monogram in one of three lettering styles, and an
 * optional pixel-art icon drawn here. Every piece is original, so no real
 * team's mark can be uploaded into a league (the no-logos rule), and a logo
 * is a few bytes in the save that every member's device draws the same way.
 */
import { useState } from "react";
import type { ClubLogo } from "../game/model.js";
import { PENNANTS } from "../game/model.js";
import { Seg } from "./kit.js";

const SHAPES: { value: ClubLogo["shape"]; label: string }[] = [
  { value: "circle", label: "Circle" }, { value: "shield", label: "Shield" }, { value: "diamond", label: "Diamond" },
  { value: "square", label: "Square" }, { value: "hex", label: "Hexagon" }, { value: "pennant", label: "Pennant" },
];
const FONTS: { value: ClubLogo["font"]; label: string }[] = [{ value: "block", label: "Block" }, { value: "serif", label: "Old style" }, { value: "pixel", label: "Pixel" }];

/** Pixel icons on a 10x10 grid, drawn for this game. */
const ICONS: Record<string, string[]> = {
  ball: ["...####...", "..#....#..", ".#.#..#.#.", "#..#..#..#", "#.#....#.#", "#.#....#.#", "#..#..#..#", ".#.#..#.#.", "..#....#..", "...####..."],
  bat: [".........#", "........##", ".......##.", "......##..", ".....##...", "....##....", "...##.....", "..##......", ".##.......", "##........"],
  star: ["....##....", "....##....", "...####...", "##########", ".########.", "..######..", "..######..", ".###..###.", ".##....##.", "##......##"],
  crown: ["#...##...#", "##..##..##", "##.####.##", "##########", "##########", "##########", ".########.", "..........", "##########", "##########"],
  bird: ["..........", "...###....", "..#####...", ".##.####..", "########..", "..######..", "..#######.", "...#######", "....##.###", "....#....#"],
  anchor: ["....##....", "...#..#...", "....##....", "..######..", "....##....", "....##....", "#...##...#", "##..##..##", ".########.", "..######.."],
  bolt: [".....####.", "....####..", "...####...", "..######..", ".######...", "....###...", "...###....", "..###.....", ".##.......", "#........."],
  cap: ["..........", "...####...", "..######..", ".########.", ".########.", ".########.", "##########", "######....", "..........", ".........."],
  pine: ["....##....", "...####...", "..######..", "...####...", "..######..", ".########.", "..######..", ".########.", "##########", "....##...."],
};
const ICON_LABEL: Record<string, string> = { none: "None", ball: "Ball", bat: "Bat", star: "Star", crown: "Crown", bird: "Bird", anchor: "Anchor", bolt: "Bolt", cap: "Cap", pine: "Pine" };

const COLORS = ["#1B1D1A", "#F3EEE2", "#B3362B", "#1F4E8C", "#2F6B3A", "#F2B53A", "#C8692F", "#5B3F7F", "#2A7A7A", "#8A3B2A", "#6B6F73", "#4F8FBF"];

export const defaultLogo = (abbr: string, color: number): ClubLogo => {
  const [bg, fg] = PENNANTS[color % PENNANTS.length]!;
  return { shape: "circle", bg, fg, accent: "#F2B53A", text: abbr.slice(0, 2), font: "block", icon: "none" };
};

function shapePath(s: ClubLogo["shape"]): string {
  switch (s) {
    case "circle": return "M32 3a29 29 0 1 0 0.01 0Z";
    case "shield": return "M6 6H58V30C58 46 46 56 32 61C18 56 6 46 6 30Z";
    case "diamond": return "M32 2L62 32L32 62L2 32Z";
    case "square": return "M5 5H59V59H5Z";
    case "hex": return "M32 3L57 17.5V46.5L32 61L7 46.5V17.5Z";
    case "pennant": return "M3 8L61 32L3 56Z";
  }
}

/** A logo as an SVG element, `size` px square. */
export function LogoMark({ logo, size = 34, title }: { logo: ClubLogo; size?: number; title?: string }) {
  const d = shapePath(logo.shape);
  const text = logo.text.slice(0, 3).toUpperCase();
  const icon = logo.icon && logo.icon !== "none" ? ICONS[logo.icon] : undefined;
  const fs = text.length >= 3 ? 19 : text.length === 2 ? 24 : 30;
  const family = logo.font === "serif" ? "Georgia, 'Times New Roman', serif" : logo.font === "pixel" ? "'Silkscreen', 'VT323', monospace" : "'Big Shoulders Display', 'Arial Narrow', sans-serif";
  const cx = logo.shape === "pennant" ? 24 : 32;
  const ty = icon ? 50 : 32 + fs * 0.36;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ flex: "none", display: "block" }}>
      <path d={d} fill={logo.bg} stroke="#1B1D1A" strokeWidth={3} strokeLinejoin="round" />
      <path d={d} fill="none" stroke={logo.accent} strokeWidth={2} transform="translate(32 32) scale(0.84) translate(-32 -32)" strokeLinejoin="round" />
      {icon && icon.map((row, y) => [...row].map((ch, x) => (ch === "#" ? <rect key={`${x}-${y}`} x={cx - 10 + x * 2} y={12 + y * 2} width={2.05} height={2.05} fill={logo.accent} /> : null)))}
      {text && <text x={cx} y={ty} textAnchor="middle" fontSize={icon ? fs * 0.6 : fs} fontWeight={900} fontFamily={family} fill={logo.fg} stroke="#1B1D1A" strokeWidth={logo.font === "pixel" ? 0 : 0.8} paintOrder="stroke">{text}</text>}
    </svg>
  );
}

/** The designer: every choice previews at once, at the sizes it shows in the game. */
export function LogoMaker({ value, abbr, onChange }: { value: ClubLogo; abbr: string; onChange: (l: ClubLogo) => void }) {
  const [l, setL] = useState(value);
  const set = (p: Partial<ClubLogo>) => { const n = { ...l, ...p }; setL(n); onChange(n); };
  const swatches = (key: "bg" | "fg" | "accent", label: string) => (
    <div>
      <span className="label" id={`lg-${key}`}>{label}</span>
      <div className="row" role="radiogroup" aria-labelledby={`lg-${key}`} style={{ gap: 6, flexWrap: "wrap" }}>
        {COLORS.map((c) => <button key={c} role="radio" aria-checked={l[key] === c} aria-label={c} className="cswatch" style={{ background: c }} onClick={() => set({ [key]: c })} />)}
      </div>
    </div>
  );
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", gap: 16 }}>
        <LogoMark logo={l} size={120} title="Your logo" />
        <LogoMark logo={l} size={48} />
        <LogoMark logo={l} size={24} />
      </div>
      <div><span className="label">Shape</span><Seg label="Shape" value={l.shape} onChange={(v) => set({ shape: v })} options={SHAPES} /></div>
      <div className="row">
        <div style={{ flex: "1 1 120px" }}><label className="label" htmlFor="lg-t">Letters</label><input id="lg-t" type="text" maxLength={3} value={l.text} placeholder={abbr.slice(0, 2)} onChange={(e) => set({ text: e.target.value.toUpperCase().replace(/[^A-Z0-9&]/g, "") })} style={{ maxWidth: 120 }} /></div>
        <div style={{ flex: "2 1 200px" }}><span className="label">Lettering</span><Seg label="Lettering" value={l.font} onChange={(v) => set({ font: v })} options={FONTS} /></div>
      </div>
      <div><span className="label">Icon</span><Seg label="Icon" value={l.icon ?? "none"} onChange={(v) => set({ icon: v })} options={Object.keys(ICON_LABEL).map((k) => ({ value: k, label: ICON_LABEL[k]! }))} /></div>
      {swatches("bg", "Field")}
      {swatches("fg", "Letters")}
      {swatches("accent", "Trim and icon")}
      <p className="help">Make it yours: shapes, letters and pixel icons drawn for this game. Uploads aren't offered, so no real club's logo can end up in a league.</p>
    </div>
  );
}
