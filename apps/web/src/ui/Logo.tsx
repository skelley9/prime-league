/**
 * Club logos (D-133, D-173): a built-in designer, not uploads. A logo is a
 * layout (badge, roundel, crest, script wordmark or crossed bats), a shape,
 * three colors, a monogram in one of three lettering styles, words for a
 * ring, ribbon or wordmark, and an optional pixel-art icon drawn here. Every
 * piece is original, so no real team's mark can be uploaded into a league
 * (the no-logos rule), and a logo is a few bytes in the save that every
 * member's device draws the same way.
 */
import { useId, useState } from "react";
import type { ClubLogo } from "../game/model.js";
import { PENNANTS } from "../game/model.js";
import { Seg } from "./kit.js";

const INK = "#1B1D1A", PAPER = "#F3EEE2";

const SHAPES: { value: ClubLogo["shape"]; label: string }[] = [
  { value: "circle", label: "Circle" }, { value: "shield", label: "Shield" }, { value: "diamond", label: "Diamond" },
  { value: "square", label: "Square" }, { value: "hex", label: "Hexagon" }, { value: "pennant", label: "Pennant" },
];
const FONTS: { value: ClubLogo["font"]; label: string }[] = [{ value: "block", label: "Block" }, { value: "serif", label: "Old style" }, { value: "pixel", label: "Pixel" }];
export const LAYOUTS: { value: NonNullable<ClubLogo["layout"]>; label: string; help: string }[] = [
  { value: "badge", label: "Badge", help: "A shape with the letters, and an icon if you like." },
  { value: "roundel", label: "Roundel", help: "A ring of words around the letters: the club's name on top, a year below." },
  { value: "crest", label: "Crest", help: "A shield with a ribbon across it." },
  { value: "script", label: "Script", help: "A flowing wordmark with a tail, like an old jersey." },
  { value: "bats", label: "Crossed bats", help: "The letters over two crossed bats and a ball." },
];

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
  sun: ["....##....", ".#..##..#.", "..######..", ".########.", "##########", "##########", ".########.", "..######..", ".#..##..#.", "....##...."],
  wave: ["..........", "..###.....", ".#...#....", "#..#..#...", "..###..#..", ".#####..##", "##########", "..........", "##########", "##########"],
  peak: ["....##....", "...####...", "..##..##..", "..######..", ".########.", ".########.", "##########", "##########", "..........", ".........."],
  wheat: ["....##....", "...#..#...", "...####...", "..#.##.#..", "...####...", "..#.##.#..", "...####...", "....##....", "....##....", "....##...."],
  fish: ["..........", "....###...", "..######.#", ".#.#######", "##########", ".#########", "..######.#", "....###...", "..........", ".........."],
  paw: ["..#....#..", ".###..###.", "..#....#..", "#...##...#", "#..####..#", "..######..", ".########.", ".########.", "..######..", ".........."],
  train: ["..........", "#......###", "##.....###", "#########.", "##########", "##########", "##########", ".#.#..#.#.", "#.#.##.#.#", ".........."],
};
const ICON_LABEL: Record<string, string> = { none: "None", ball: "Ball", bat: "Bat", star: "Star", crown: "Crown", bird: "Bird", anchor: "Anchor", bolt: "Bolt", cap: "Cap", pine: "Pine", sun: "Sun", wave: "Wave", peak: "Peak", wheat: "Wheat", fish: "Fish", paw: "Paw", train: "Train" };

/** The swatches every color picker in the club builder offers; any other color can be typed or picked. */
export const LOGO_COLORS = ["#1B1D1A", "#F3EEE2", "#E6DCC3", "#A9A9A2", "#6B6F73", "#B3362B", "#7A1F3D", "#8A3B2A", "#C8692F", "#F2B53A", "#2F6B3A", "#2A7A7A", "#1F4E8C", "#0F2A4A", "#4F8FBF", "#5B3F7F"];

export const isHex = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s);

export const defaultLogo = (abbr: string, color: number, colors?: [string, string, string]): ClubLogo => {
  const [bg, fg] = PENNANTS[color % PENNANTS.length]!;
  return { shape: "circle", bg: colors?.[0] ?? bg, fg: colors?.[1] ?? fg, accent: colors?.[2] ?? "#F2B53A", text: abbr.slice(0, 2), font: "block", icon: "none", layout: "badge" };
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

/** Relative luminance, for picking a readable color. */
function lum(hex: string): number {
  if (!isHex(hex)) return 0.5;
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** The first of `options` that reads on `ground`, else paper or ink, whichever reads better. */
export const readable = (ground: string, ...options: string[]) => options.find((o) => contrast(o, ground) >= 2.2) ?? (contrast(PAPER, ground) > contrast(INK, ground) ? PAPER : INK);

const familyOf = (font: ClubLogo["font"]) => font === "serif" ? "Georgia, 'Times New Roman', serif" : font === "pixel" ? "'Silkscreen', 'VT323', monospace" : "'Big Shoulders Display', 'Arial Narrow', sans-serif";

function Icon({ name, x, y, px, fill }: { name: string; x: number; y: number; px: number; fill: string }) {
  const icon = ICONS[name];
  if (!icon) return null;
  return <g>{icon.map((row, r) => [...row].map((ch, c) => (ch === "#" ? <rect key={`${c}-${r}`} x={x + c * px} y={y + r * px} width={px + 0.05} height={px + 0.05} fill={fill} /> : null)))}</g>;
}

/** The letters, sized to fit `w` units across. */
function Letters({ logo, x, y, size, w, fill }: { logo: ClubLogo; x: number; y: number; size: number; w: number; fill: string }) {
  const text = logo.text.slice(0, 3).toUpperCase();
  if (!text) return null;
  const em = logo.font === "pixel" ? 0.8 : logo.font === "serif" ? 0.62 : 0.5;
  const fs = Math.min(size, w / Math.max(1, text.length * em));
  return <text x={x} y={y + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={900} fontFamily={familyOf(logo.font)} fill={fill} stroke={INK} strokeWidth={logo.font === "pixel" ? 0 : 0.8} paintOrder="stroke">{text}</text>;
}

/**
 * A logo's drawing in a 64-unit square, as SVG elements: put it in any SVG
 * (a cap, a sleeve patch, a scoreboard) with a transform.
 */
export function LogoGlyph({ logo }: { logo: ClubLogo }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const layout = logo.layout ?? "badge";
  const icon = logo.icon && logo.icon !== "none" ? logo.icon : undefined;
  const words = (logo.words ?? "").trim().toUpperCase();
  const year = logo.year ? `EST. ${logo.year}` : "";
  const fam = familyOf(logo.font);

  if (layout === "roundel") {
    const ringText = readable(logo.fg, logo.bg, PAPER, INK);
    const fit = (s: string, room: number) => (s.length * 4.2 > room ? { textLength: room, lengthAdjust: "spacingAndGlyphs" as const } : {});
    return (
      <g>
        <defs>
          <path id={`${id}t`} d="M9.5 32 A22.5 22.5 0 0 1 54.5 32" />
          <path id={`${id}b`} d="M5.5 32 A26.5 26.5 0 0 0 58.5 32" />
        </defs>
        <circle cx={32} cy={32} r={30} fill={logo.fg} stroke={INK} strokeWidth={3} />
        <circle cx={32} cy={32} r={20} fill={logo.bg} stroke={INK} strokeWidth={1.5} />
        <circle cx={32} cy={32} r={17.5} fill="none" stroke={logo.accent} strokeWidth={1.2} />
        {words && <text fontSize={6.6} fontWeight={800} fontFamily="'Big Shoulders Display', 'Arial Narrow', sans-serif" fill={ringText} letterSpacing={0.6}><textPath href={`#${id}t`} startOffset="50%" textAnchor="middle" {...fit(words, 66)}>{words}</textPath></text>}
        {year && <text fontSize={5.6} fontWeight={800} fontFamily="'Big Shoulders Display', 'Arial Narrow', sans-serif" fill={ringText} letterSpacing={0.8}><textPath href={`#${id}b`} startOffset="50%" textAnchor="middle">{year}</textPath></text>}
        <circle cx={5.8} cy={32} r={1.6} fill={logo.accent} stroke={INK} strokeWidth={0.5} />
        <circle cx={58.2} cy={32} r={1.6} fill={logo.accent} stroke={INK} strokeWidth={0.5} />
        {icon && <Icon name={icon} x={25} y={icon && logo.text ? 17 : 25} px={1.4} fill={logo.accent} />}
        <Letters logo={logo} x={32} y={icon ? 38 : 32} size={icon ? 12 : 18} w={30} fill={readable(logo.bg, logo.fg, logo.accent)} />
      </g>
    );
  }

  if (layout === "crest") {
    const d = "M8 7H56V30C56 46 45 55 32 60C19 55 8 46 8 30Z";
    const ribbonText = readable(logo.accent, INK, PAPER, logo.bg);
    return (
      <g>
        <path d={d} fill={logo.bg} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        <path d="M13 11H51V30C51 43 42 50 32 54C22 50 13 43 13 30Z" fill="none" stroke={logo.accent} strokeWidth={1.4} />
        {year && <text x={32} y={17.5} textAnchor="middle" fontSize={5} fontWeight={800} fontFamily="'Big Shoulders Display', 'Arial Narrow', sans-serif" fill={readable(logo.bg, logo.accent, logo.fg)} letterSpacing={0.6}>{year}</text>}
        {icon && <Icon name={icon} x={26} y={year ? 19 : 14} px={1.2} fill={logo.accent} />}
        <Letters logo={logo} x={32} y={icon ? 36 : 29} size={icon ? 13 : 20} w={32} fill={readable(logo.bg, logo.fg, logo.accent)} />
        {words && <>
          <path d="M2 41L8 39V49L2 51L5 45Z" fill={logo.accent} stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
          <path d="M62 41L56 39V49L62 51L59 45Z" fill={logo.accent} stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
          <path d="M7 40Q32 34 57 40V49Q32 43 7 49Z" fill={logo.accent} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
          <text x={32} y={45.6} textAnchor="middle" fontSize={5.6} fontWeight={800} fontFamily="'Big Shoulders Display', 'Arial Narrow', sans-serif" fill={ribbonText} letterSpacing={0.4} {...(words.length * 3.4 > 44 ? { textLength: 44, lengthAdjust: "spacingAndGlyphs" as const } : {})}>{words}</text>
        </>}
      </g>
    );
  }

  if (layout === "script") {
    const word = (logo.words ?? "").trim() || logo.text || "Club";
    const fs = Math.min(17, 54 / Math.max(1, word.length * 0.5));
    return (
      <g>
        <rect x={2} y={14} width={60} height={36} rx={16} fill={logo.bg} stroke={INK} strokeWidth={3} />
        <rect x={5.5} y={17.5} width={53} height={29} rx={12.5} fill="none" stroke={logo.accent} strokeWidth={1.2} />
        <text x={32} y={34 + fs * 0.2} textAnchor="middle" fontSize={fs} fontWeight={700} fontStyle="italic" fontFamily="Georgia, 'Times New Roman', serif" fill={readable(logo.bg, logo.fg, logo.accent)} stroke={INK} strokeWidth={0.6} paintOrder="stroke" {...(word.length * 0.5 * fs > 50 ? { textLength: 50, lengthAdjust: "spacingAndGlyphs" as const } : {})}>{word}</text>
        <path d="M14 41Q34 46 54 37L55 39Q35 50 14 43Z" fill={readable(logo.bg, logo.fg, logo.accent)} stroke={INK} strokeWidth={0.6} />
      </g>
    );
  }

  if (layout === "bats") {
    const d = shapePath(logo.shape === "pennant" ? "circle" : logo.shape);
    const bat = (rot: number) => (
      <g transform={`rotate(${rot} 32 34)`}>
        <path d="M30.6 8 Q32 6.5 33.4 8 L34.2 46 Q32 48 29.8 46 Z" fill={logo.accent} stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
        <rect x={30.3} y={46} width={3.4} height={6} fill={logo.accent} stroke={INK} strokeWidth={1.2} />
        <rect x={29.5} y={52} width={5} height={2.2} rx={1} fill={logo.accent} stroke={INK} strokeWidth={1} />
      </g>
    );
    return (
      <g>
        <path d={d} fill={logo.bg} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        {bat(-38)}{bat(38)}
        <circle cx={32} cy={14.5} r={5.2} fill={PAPER} stroke={INK} strokeWidth={1.2} />
        <path d="M29 11.5Q31 14.5 29 17.5M35 11.5Q33 14.5 35 17.5" fill="none" stroke="#B3362B" strokeWidth={0.8} />
        <Letters logo={logo} x={32} y={36} size={22} w={34} fill={readable(logo.bg, logo.fg, PAPER)} />
      </g>
    );
  }

  // The badge: a shape, the letters, and an icon if one is set.
  const d = shapePath(logo.shape);
  const cx = logo.shape === "pennant" ? 24 : 32;
  return (
    <g>
      <path d={d} fill={logo.bg} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path d={d} fill="none" stroke={logo.accent} strokeWidth={2} transform="translate(32 32) scale(0.84) translate(-32 -32)" strokeLinejoin="round" />
      {icon && <Icon name={icon} x={cx - 10} y={12} px={2} fill={logo.accent} />}
      {logo.text && <Letters logo={logo} x={cx} y={icon ? 46 : 32} size={icon ? 15 : logo.text.length >= 3 ? 19 : logo.text.length === 2 ? 24 : 30} w={logo.shape === "pennant" ? 30 : 44} fill={logo.fg} />}
      {!logo.text && !icon && <text x={cx} y={38} textAnchor="middle" fontSize={18} fontFamily={fam} fill={logo.fg}>·</text>}
    </g>
  );
}

/** A logo as an SVG element, `size` px square. */
export function LogoMark({ logo, size = 34, title }: { logo: ClubLogo; size?: number; title?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ flex: "none", display: "block" }}>
      <LogoGlyph logo={logo} />
    </svg>
  );
}

/** A color picker: the club builder's swatches, and any other color. */
export function ColorPick({ label, value, onChange, colors = LOGO_COLORS, small }: { label: string; value: string; onChange: (hex: string) => void; colors?: readonly string[]; small?: boolean }) {
  const id = useId();
  const custom = !colors.some((c) => c.toLowerCase() === value.toLowerCase());
  return (
    <div>
      <span className="label" id={id}>{label}</span>
      <div className="swatches" role="radiogroup" aria-labelledby={id}>
        {colors.map((c) => <button key={c} type="button" role="radio" aria-checked={value.toLowerCase() === c.toLowerCase()} aria-label={c} title={c} className={`cswatch${small ? " sm" : ""}`} style={{ background: c }} onClick={() => onChange(c)} />)}
        <label className={`cswatch any${small ? " sm" : ""}`} aria-checked={custom} title="Any color">
          <input type="color" aria-label={`${label}: any color`} value={isHex(value) ? value : "#000000"} onChange={(e) => isHex(e.target.value) && onChange(e.target.value.toUpperCase())} />
          <span aria-hidden>+</span>
        </label>
      </div>
    </div>
  );
}

/** The designer: every choice previews at once, at the sizes it shows in the game. */
export function LogoMaker({ value, abbr, words, year, colors, onChange }: { value: ClubLogo; abbr: string; words?: string; year?: number; colors?: [string, string, string]; onChange: (l: ClubLogo) => void }) {
  const [l, setL] = useState(value);
  const set = (p: Partial<ClubLogo>) => { const n = { ...l, ...p }; setL(n); onChange(n); };
  const layout = l.layout ?? "badge";
  const wordy = layout === "roundel" || layout === "crest" || layout === "script";
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", gap: 16 }}>
        <LogoMark logo={l} size={132} title="Your logo" />
        <LogoMark logo={l} size={52} />
        <LogoMark logo={l} size={24} />
      </div>
      <div>
        <span className="label">Layout</span>
        <div className="logo-layouts" role="radiogroup" aria-label="Layout">
          {LAYOUTS.map((x) => (
            <button key={x.value} type="button" role="radio" aria-checked={layout === x.value} title={x.help} onClick={() => set({ layout: x.value, ...(x.value !== "badge" && !l.words && words ? { words } : {}), ...(x.value !== "badge" && !l.year && year ? { year } : {}) })}>
              <LogoMark logo={{ ...l, layout: x.value, words: l.words || words, year: l.year ?? year }} size={56} />
              <span>{x.label}</span>
            </button>
          ))}
        </div>
        <p className="help" style={{ margin: "4px 0 0" }}>{LAYOUTS.find((x) => x.value === layout)!.help}</p>
      </div>
      {colors && <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => set({ bg: colors[0], fg: colors[1], accent: colors[2] })}>Paint it in the club colors</button>}
      {(layout === "badge" || layout === "bats") && <div><span className="label">Shape</span><Seg label="Shape" value={l.shape} onChange={(v) => set({ shape: v })} options={layout === "bats" ? SHAPES.filter((s) => s.value !== "pennant") : SHAPES} /></div>}
      <div className="row">
        {layout !== "script" && <div style={{ flex: "1 1 110px" }}><label className="label" htmlFor="lg-t">Letters</label><input id="lg-t" type="text" maxLength={3} value={l.text} placeholder={abbr.slice(0, 2)} onChange={(e) => set({ text: e.target.value.toUpperCase().replace(/[^A-Z0-9&]/g, "") })} style={{ maxWidth: 120 }} /></div>}
        {wordy && <div style={{ flex: "2 1 180px" }}><label className="label" htmlFor="lg-w">{layout === "script" ? "Wordmark" : layout === "crest" ? "On the ribbon" : "Around the ring"}</label><input id="lg-w" type="text" maxLength={layout === "script" ? 14 : 22} value={l.words ?? ""} placeholder={words} onChange={(e) => set({ words: e.target.value.replace(/[<>]/g, "") || undefined })} /></div>}
        {(layout === "roundel" || layout === "crest") && <div style={{ flex: "0 1 100px" }}><label className="label" htmlFor="lg-y">Est.</label><input id="lg-y" type="number" inputMode="numeric" min={1800} max={2100} value={l.year ?? ""} placeholder={year ? String(year) : "1901"} onChange={(e) => { const v = Number(e.target.value); set({ year: e.target.value && v >= 1800 && v <= 2100 ? Math.round(v) : undefined }); }} /></div>}
      </div>
      {layout !== "script" && <div><span className="label">Lettering</span><Seg label="Lettering" value={l.font} onChange={(v) => set({ font: v })} options={FONTS} /></div>}
      {layout !== "script" && layout !== "bats" && <div><span className="label">Icon</span>
        <div className="logo-icons" role="radiogroup" aria-label="Icon">
          {Object.keys(ICON_LABEL).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={(l.icon ?? "none") === k} aria-label={ICON_LABEL[k]} title={ICON_LABEL[k]} onClick={() => set({ icon: k })}>
              {k === "none" ? <span className="small">None</span> : <svg viewBox="0 0 10 10" width={26} height={26} aria-hidden><Icon name={k} x={0} y={0} px={1} fill="currentColor" /></svg>}
            </button>
          ))}
        </div>
      </div>}
      <ColorPick label={layout === "roundel" ? "Center" : "Field"} value={l.bg} onChange={(c) => set({ bg: c })} />
      <ColorPick label={layout === "roundel" ? "Ring and letters" : layout === "script" ? "Wordmark" : "Letters"} value={l.fg} onChange={(c) => set({ fg: c })} />
      <ColorPick label={layout === "crest" ? "Trim and ribbon" : layout === "bats" ? "Bats and trim" : "Trim and icon"} value={l.accent} onChange={(c) => set({ accent: c })} />
      <p className="help">Make it yours: layouts, letters and pixel icons drawn for this game. Uploads aren't offered, so no real club's logo can end up in a league.</p>
    </div>
  );
}
