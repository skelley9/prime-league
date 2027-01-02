import { useState } from "react";
import type { GameSummary } from "@prime/season";

interface Club { id: string; abbr: string; name: string }

/**
 * The pennant race: each club's games over .500 after every day it played.
 * Your clubs are drawn bold in red, your friends' in the ink of the page, the rest thin; each line ends in its abbreviation.
 * Tap a club (its chip or its line's label) to light its line and read its high and low.
 */
export function RaceChart({ games, clubs, mine, friends }: { games: GameSummary[]; clubs: Club[]; mine: Set<string>; friends?: Set<string> }) {
  const [pick, setPick] = useState<string | null>(null);
  const ids = new Set(clubs.map((c) => c.id));
  const diff = new Map<string, number>();
  const pts = new Map<string, [number, number][]>(clubs.map((c) => [c.id, [[0, 0]]]));
  let lastDay = 0;
  for (const g of games) {
    if (g.awayRuns === g.homeRuns) continue;
    const winner = g.homeRuns > g.awayRuns ? g.home : g.away;
    for (const id of [g.away, g.home]) {
      if (!ids.has(id)) continue;
      const v = (diff.get(id) ?? 0) + (id === winner ? 1 : -1);
      diff.set(id, v);
      pts.get(id)!.push([g.day + 1, v]);
      lastDay = Math.max(lastDay, g.day + 1);
    }
  }
  if (lastDay < 5) return null;

  const W = 360, H = 170, L = 26, R = 34, T = 8, B = 20;
  // The scale holds every line at its highest and its lowest, not only where the clubs stand today.
  let best = 2, worst = -2;
  for (const line of pts.values()) for (const [, v] of line) { best = Math.max(best, v); worst = Math.min(worst, v); }
  const span = best - worst, step = span > 80 ? 20 : span > 32 ? 10 : span > 16 ? 4 : 2;
  const top = Math.ceil(best / step) * step, bottom = Math.floor(worst / step) * step;
  const x = (d: number) => L + ((W - L - R) * d) / lastDay;
  const y = (v: number) => T + ((H - T - B) * (top - v)) / (top - bottom);
  const ticks: number[] = [];
  for (let v = bottom; v <= top; v += step) ticks.push(v);

  // End labels, nudged apart so they never sit on top of each other.
  const ends = clubs.map((c) => ({ c, v: diff.get(c.id) ?? 0, y: y(diff.get(c.id) ?? 0) })).sort((a, b) => a.y - b.y);
  const gap = Math.min(12, (H - T - B) / Math.max(1, clubs.length - 1));
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + gap);
  const over = ends.length ? ends[ends.length - 1]!.y - (H - B) : 0;
  if (over > 0) for (const e of ends) e.y -= over;
  for (let i = ends.length - 2; i >= 0; i--) ends[i]!.y = Math.min(ends[i]!.y, ends[i + 1]!.y - gap);

  const kind = (id: string) => (mine.has(id) ? "mine" : friends?.has(id) ? "pal" : "other"), rank = (id: string) => ["other", "pal", "mine"].indexOf(kind(id));
  // Only what this chart shows: a division may hold none of yours (D-205).
  const ours = [clubs.some((c) => kind(c.id) === "mine") && "yours in red", clubs.some((c) => kind(c.id) === "pal") && "friends' in bold"].filter(Boolean).join(", ");
  const order = [...clubs].sort((a, b) => rank(a.id) - rank(b.id) || Number(a.id === pick) - Number(b.id === pick));
  const toggle = (id: string) => setPick((p) => (p === id ? null : id));
  const picked = pick ? clubs.find((c) => c.id === pick) : undefined;
  const pp = pick ? pts.get(pick) ?? [] : [];
  const hi = pp.reduce((m, q) => (q[1] > m[1] ? q : m), [0, -Infinity] as [number, number]);
  const lo = pp.reduce((m, q) => (q[1] < m[1] ? q : m), [0, Infinity] as [number, number]);
  const sg = (v: number) => (v > 0 ? `+${v}` : String(v));
  const lead = ends[0];
  const label = lead ? `Games over .500 by day. ${lead.c.name} lead at ${lead.v >= 0 ? "+" : ""}${lead.v} after day ${lastDay}.` : "Games over .500 by day.";
  return (
    <figure className="race">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "zero" : "grid"} />
            <text x={L - 5} y={y(v) + 4} textAnchor="end" className="tick">{v > 0 ? `+${v}` : v}</text>
          </g>
        ))}
        <text x={L} y={H - 5} className="tick">Day 1</text>
        <text x={W - R} y={H - 5} textAnchor="end" className="tick">Day {lastDay}</text>
        {order.map((c) => (
          <polyline key={c.id} className={`${kind(c.id)}${c.id === pick ? " pick" : pick ? " dim" : ""}`} points={pts.get(c.id)!.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />
        ))}
        {ends.map((e) => (
          <text key={e.c.id} x={W - R + 6} y={e.y + 4} className={`end ${kind(e.c.id)}${e.c.id === pick ? " pick" : ""}`} onClick={() => toggle(e.c.id)} style={{ cursor: "pointer" }}>{e.c.abbr.slice(0, 3)}</text>
        ))}
        {picked && pp.length > 1 && [hi, lo].map(([d, v], k) => (
          <g key={k}><circle cx={x(d)} cy={y(v)} r={3.5} className="mark" /><text x={x(d)} y={y(v) + (k && y(v) < H - B - 12 ? 14 : -7)} textAnchor="middle" className="tick">{sg(v)}</text></g>
        ))}
      </svg>
      <div className="racechips" role="group" aria-label="Light a club's line">
        {clubs.map((c) => <button key={c.id} className="chip" aria-pressed={c.id === pick} onClick={() => toggle(c.id)}>{c.abbr}</button>)}
      </div>
      <figcaption className="small muted">
        {picked && pp.length > 1 ? <>{picked.name}: {(diff.get(picked.id) ?? 0) === 0 ? "at .500" : `${sg(diff.get(picked.id)!)}`} now; best {sg(hi[1])} on day {hi[0]}, low {sg(lo[1])} on day {lo[0]}.</> : <>Games over .500 by day{ours ? `; ${ours}` : ""}. Tap a club to follow its line.</>}
      </figcaption>
    </figure>
  );
}
