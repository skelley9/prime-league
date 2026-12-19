/**
 * A club's uniform, drawn (D-150): cap, jersey, pants and socks, in the club's
 * colors, with its pattern and chest lettering. Flat shapes with a hard ink
 * line, like a card-back illustration. Pure SVG, a few bytes in the save.
 */
import { useId } from "react";
import type { ClubLogo, Uniform } from "../game/model.js";
import { LogoGlyph } from "./Logo.js";

const INK = "#1B1D1A", PAPER = "#F3EEE2";

const BODY = "M50 34 L36 38 L32 46 L32 112 L88 112 L88 46 L84 38 L70 34 Q60 44 50 34 Z";
const mirror = (d: string) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${120 - Number(x)} ${y}`);
const SLEEVE_SHORT = "M36 38 L14 52 L22 70 L32 64 L32 46 Z";
const SLEEVE_LONG = "M36 38 L12 66 L6 98 L18 100 L24 74 L32 64 L32 46 Z";

/** Relative luminance, for a readable outline. */
function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

export function UniformArt({ u, word, cap, road = false, alt = false, logo, size = 120, title }: { u: Uniform; word: string; cap: string; road?: boolean; alt?: boolean; logo?: ClubLogo; size?: number; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const base = alt ? (u.alt ?? u.home) : road ? u.road : u.home;
  // Letters must read on the jersey: on a road gray or a dark home, fall back to the trim or paper.
  const letters = contrast(u.letters, base) >= 2.2 ? u.letters : contrast(u.trim, base) >= 2.2 ? u.trim : contrast(PAPER, base) > contrast(INK, base) ? PAPER : INK;
  const outline = letters === u.trim ? (contrast(u.letters, base) > 1.5 ? u.letters : INK) : u.trim;
  const sleeveD = u.sleeves === "long" ? SLEEVE_LONG : SLEEVE_SHORT;
  const sleeveFill = u.pattern === "vest" ? u.trim : base;
  const text = word.trim() || "Club";
  const upper = u.font !== "script";
  const shown = upper ? text.toUpperCase() : text;
  const family = u.font === "script" ? "Georgia, 'Times New Roman', serif" : u.font === "pixel" ? "'Silkscreen', 'VT323', monospace" : "'Big Shoulders Display', 'Arial Narrow', sans-serif";
  // Fit the word across the chest (about 50 units between the sleeves): shrink, then squeeze.
  const em = u.font === "script" ? 0.56 : u.font === "pixel" ? 0.78 : 0.5;
  const fs0 = u.font === "pixel" ? 9 : 14;
  const fs = Math.max(u.font === "pixel" ? 6 : 8, Math.min(fs0, 50 / Math.max(1, shown.length * em)));
  const squeeze = shown.length * em * fs > 50;
  const capLetter = cap.slice(0, 2).toUpperCase();
  const capText = contrast(u.letters, u.cap) >= 2 ? u.letters : contrast(u.trim, u.cap) >= 2 ? u.trim : contrast(PAPER, u.cap) > contrast(INK, u.cap) ? PAPER : INK;
  const sock = u.socks === "low" ? base : u.trim;
  const stripe = u.sleeves === "long" ? "M7 92 L19 94 L18 97 L6.5 95 Z" : "M14 52 L22 70 L26 67.5 L18 49.5 Z";

  const pins = [];
  if (u.pattern === "pinstripes") for (let x = 8; x < 116; x += 5) pins.push(<line key={x} x1={x} y1={30} x2={x} y2={114} stroke={u.trim} strokeWidth={0.7} strokeOpacity={0.85} />);

  return (
    <svg viewBox="0 0 120 150" width={size} height={size * 1.25} role="img" aria-label={title ?? `${alt ? "Alternate" : road ? "Road" : "Home"} uniform`} style={{ display: "block" }}>
      <defs>
        <clipPath id={`${id}j`}><path d={BODY} /><path d={sleeveD} /><path d={mirror(sleeveD)} /></clipPath>
        <path id={`${id}arc`} d="M36 74 Q60 56 84 74" fill="none" />
      </defs>
      {/* Cap, in profile. */}
      <path d="M44 24 Q44 6 61 6 Q78 6 78 24 Z" fill={u.cap} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <path d="M76 21 L96 23 Q98 26 92 27 L76 26 Z" fill={u.brim} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <rect x={59} y={4} width={4} height={3} fill={u.brim} stroke={INK} strokeWidth={1} />
      {u.capMark === "logo" && logo
        ? <g transform="translate(54.5 8.5) scale(0.2)"><LogoGlyph logo={logo} /></g>
        : <text x={63} y={20} textAnchor="middle" fontSize={capLetter.length > 1 ? 9 : 11} fontWeight={800} fontFamily={family} fill={capText}>{capLetter}</text>}
      {/* Pants, belt and socks. */}
      <path d="M34 114 L86 114 L84 136 L64 136 L60 124 L56 136 L36 136 Z" fill={base} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      {u.pantStripe && <><path d="M35 116 L36.6 135" stroke={u.trim} strokeWidth={2.2} /><path d="M85 116 L83.4 135" stroke={u.trim} strokeWidth={2.2} /></>}
      <rect x={34} y={112} width={52} height={4} fill={u.belt ?? INK} stroke={INK} strokeWidth={u.belt ? 0.8 : 0} />
      {u.pattern === "pinstripes" && [40, 46, 52, 68, 74, 80].map((x) => <line key={x} x1={x} y1={116} x2={x} y2={135} stroke={u.trim} strokeWidth={0.7} strokeOpacity={0.85} />)}
      {[[36, 56], [64, 84]].map(([a, b]) => (
        <g key={a}>
          <rect x={a! + 1} y={136} width={b! - a! - 2} height={10} fill={u.socks === "stirrups" ? PAPER : sock} stroke={INK} strokeWidth={1.5} />
          {u.socks === "stirrups" && <path d={`M${a! + 1} 136 H${b! - 1} V146 H${b! - 4} Q${(a! + b!) / 2} 138 ${a! + 4} 146 H${a! + 1} Z`} fill={u.trim} stroke={INK} strokeWidth={1.5} />}
          {u.socks === "high" && <rect x={a! + 1} y={140} width={b! - a! - 2} height={2} fill={u.letters} />}
        </g>
      ))}
      {/* Jersey. */}
      <path d={sleeveD} fill={sleeveFill} />
      <path d={mirror(sleeveD)} fill={sleeveFill} />
      <path d={BODY} fill={base} />
      <g clipPath={`url(#${id}j)`}>
        {pins}
        {u.pattern === "yoke" && <path d="M0 30 H120 V50 Q60 58 0 50 Z" fill={u.trim} />}
        {u.pattern === "chest" && <><rect x={0} y={44} width={120} height={4} fill={u.trim} /><rect x={0} y={50} width={120} height={2.5} fill={u.letters} /><rect x={0} y={100} width={120} height={3} fill={u.trim} /></>}
        {u.pattern === "sash" && <path d="M30 34 L42 34 L92 112 L80 112 Z" fill={u.trim} />}
        {u.sleeves === "striped" && <><path d={stripe} fill={u.trim} /><path d={mirror(stripe)} fill={u.trim} /></>}
      </g>
      {u.pattern === "piping" && <>
        <path d="M50 34 Q60 44 70 34" fill="none" stroke={u.trim} strokeWidth={2.4} />
        <line x1={60} y1={40} x2={60} y2={111} stroke={u.trim} strokeWidth={2} />
        <path d={u.sleeves === "long" ? "M6 98 L18 100" : "M14 52 L22 70"} stroke={u.trim} strokeWidth={2.4} />
        <path d={mirror(u.sleeves === "long" ? "M6 98 L18 100" : "M14 52 L22 70")} stroke={u.trim} strokeWidth={2.4} />
      </>}
      {u.pattern === "vest" && <><path d="M36 38 L32 46 L32 64" fill="none" stroke={u.letters} strokeWidth={2} /><path d={mirror("M36 38 L32 46 L32 64")} fill="none" stroke={u.letters} strokeWidth={2} /></>}
      {u.pattern !== "piping" && <line x1={60} y1={42} x2={60} y2={111} stroke={INK} strokeOpacity={0.35} strokeWidth={1} />}
      {[0, 1, 2, 3].map((k) => <circle key={k} cx={62.5} cy={52 + k * 15} r={1.2} fill={INK} fillOpacity={0.55} />)}
      <path d={sleeveD} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <path d={mirror(sleeveD)} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <path d={BODY} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      {u.patch && logo && <g transform={u.sleeves === "long" ? "translate(97 58) scale(0.17)" : "translate(91 50) scale(0.17)"}><LogoGlyph logo={logo} /></g>}
      {u.number !== undefined && <text x={45} y={101} textAnchor="middle" fontSize={11} fontWeight={800} fontFamily="'Big Shoulders Display', 'Arial Narrow', sans-serif" fill={letters} stroke={outline} strokeWidth={0.8} paintOrder="stroke">{u.number}</text>}
      {/* Chest lettering. */}
      {u.font === "arched" ? (
        <text fontSize={fs} fontWeight={800} fontFamily={family} fill={letters} stroke={outline} strokeWidth={0.9} paintOrder="stroke" letterSpacing={0.5}>
          <textPath href={`#${id}arc`} startOffset="50%" textAnchor="middle" {...(squeeze ? { textLength: 48, lengthAdjust: "spacingAndGlyphs" } : {})}>{shown}</textPath>
        </text>
      ) : (
        <>
          <text x={60} y={u.font === "script" ? 76 : 78} textAnchor="middle" fontSize={fs + (u.font === "script" ? 1 : 0)} fontWeight={u.font === "script" ? 700 : 800} fontStyle={u.font === "script" ? "italic" : "normal"} fontFamily={family} fill={letters} stroke={outline} strokeWidth={0.9} paintOrder="stroke" {...(squeeze ? { textLength: 50, lengthAdjust: "spacingAndGlyphs" } : {})}>{shown}</text>
          {u.font === "script" && <path d="M38 81 Q60 86 84 78 L86 80 Q62 90 38 83 Z" fill={letters} stroke={outline} strokeWidth={0.6} />}
        </>
      )}
    </svg>
  );
}
