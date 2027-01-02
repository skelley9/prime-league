/**
 * Win probability through a game (D-135): the home club's chance to win
 * after every play, from the engine's win-expectancy table, and the plays
 * that swung it most.
 */
import type { PbpEvent } from "@prime/engine";
import { useId } from "react";
import { PENNANTS } from "../game/model.js";
import { say } from "../game/pbp.js";

interface Side { abbr: string; color: number }
const tint = (c: Side) => PENNANTS[c.color % PENNANTS.length]![0];
/** 100% is for a game that's over. */
const pc = (v: number) => (v > 0.995 && v < 1 ? ">99%" : `${Math.round(v * 100)}%`);

/** Events that carry win expectancy, with the chance before each. */
function swings(pbp: PbpEvent[], upto = pbp.length) {
  const out: { e: PbpEvent; before: number; after: number; i: number }[] = [];
  let before = 0.5;
  pbp.slice(0, upto).forEach((e, i) => {
    if (e.we === undefined) return;
    out.push({ e, before, after: e.we, i });
    before = e.we;
  });
  return out;
}

export function WinProb({ pbp, upto, away, home }: { pbp: PbpEvent[]; upto?: number; away: Side; home: Side }) {
  const clip = useId();
  if (!pbp.some((e) => e.we !== undefined)) return null;
  const shown = swings(pbp, upto);
  const W = 360, H = 132, L = 36, R = 74, T = 8, B = 18;
  // Across: innings and outs so far (never the whole game's length, so a live game gives nothing away).
  const lastInn = Math.max(9, ...shown.map((s) => s.e.inning));
  const pos = (e: PbpEvent) => (e.inning - 1) * 2 + (e.top ? 0 : 1) + Math.min(3, e.outsBefore) / 3;
  const x = (u: number) => L + ((W - L - R) * u) / (2 * lastInn);
  const y = (v: number) => T + (H - T - B) * (1 - v);
  // Each play lands where the next one starts; the last at the end of its half.
  const pts = [[x(0), y(0.5)], ...shown.map((s, k) => [x(k + 1 < shown.length ? pos(shown[k + 1]!.e) : Math.ceil(pos(s.e) + 1e-9)), y(s.after)])] as [number, number][];
  const line = pts.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
  const area = `${line}L${pts.at(-1)![0].toFixed(1)},${y(0.5)}L${x(0)},${y(0.5)}Z`;
  const marks = Array.from({ length: lastInn }, (_, i) => ({ k: i * 2, inn: i + 1 }));
  const now = shown.at(-1)?.after ?? 0.5;
  const lead = now >= 0.5 ? home : away;
  return (
    <figure className="form wp">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Win probability: ${lead.abbr} ${pc(Math.max(now, 1 - now))}`}>
        <defs>
          <clipPath id={`${clip}h`}><rect x={0} y={0} width={W} height={y(0.5)} /></clipPath>
          <clipPath id={`${clip}a`}><rect x={0} y={y(0.5)} width={W} height={H} /></clipPath>
        </defs>
        {[0, 0.25, 0.75, 1].map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.1} />)}
        {marks.map((m) => <g key={m.k}><line x1={x(m.k)} x2={x(m.k)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity={0.12} /><text x={x(m.k + 1)} y={H - 4} fontSize={11} textAnchor="middle" fill="currentColor" opacity={0.65}>{m.inn}</text></g>)}
        <path d={area} fill={tint(home)} opacity={0.35} clipPath={`url(#${clip}h)`} />
        <path d={area} fill={tint(away)} opacity={0.35} clipPath={`url(#${clip}a)`} />
        <line x1={L} x2={W - R} y1={y(0.5)} y2={y(0.5)} stroke="currentColor" strokeOpacity={0.5} />
        <path d={line} fill="none" stroke="var(--ink)" strokeWidth={1.6} strokeLinejoin="round" />
        <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r={3} fill="var(--amber)" stroke="var(--ink)" />
        <text x={L - 5} y={T + 8} textAnchor="end" fontSize={11} fill="currentColor">{home.abbr}</text>
        <text x={L - 5} y={H - B} textAnchor="end" fontSize={11} fill="currentColor">{away.abbr}</text>
        <text x={L - 5} y={y(0.5) + 4} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.6}>50%</text>
        <text x={W - R + 6} y={Math.min(H - B, Math.max(T + 9, pts.at(-1)![1] + 4))} fontSize={12} fill="currentColor" fontWeight={700}>{lead.abbr} {pc(Math.max(now, 1 - now))}</text>
      </svg>
      <figcaption className="help">Win probability after every play: up is {home.abbr}, down is {away.abbr}. From how often the sim's clubs score from each inning, out, base and score.</figcaption>
    </figure>
  );
}

/** The plays that moved win probability most, with what each was worth to the batting club. */
export function BigPlays({ pbp, name, away, home, count = 3 }: { pbp: PbpEvent[]; name: (id: string) => string; away: Side; home: Side; count?: number }) {
  const top = swings(pbp).filter((s) => !s.e.event.startsWith("SUB")).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)).slice(0, count);
  if (!top.length) return null;
  return (
    <div>
      <div className="groupname">Biggest plays</div>
      <ol className="bigplays">
        {top.map((s) => {
          const d = (s.after - s.before) * (s.e.top ? -1 : 1);
          return (
            <li key={s.i}>
              <span className="vt">{s.e.top ? "▲" : "▼"}{s.e.inning}</span> {say(s.e, name)}{" "}
              <b className={d >= 0 ? "pos" : "neg"}>{d >= 0 ? "+" : ""}{Math.round(d * 100)}%</b> <span className="muted small">for {(s.e.top ? away : home).abbr}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
