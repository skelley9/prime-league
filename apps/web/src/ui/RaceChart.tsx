import type { GameSummary } from "@prime/season";

interface Club { id: string; abbr: string; name: string }

/**
 * The pennant race: each club's games over .500 after every day it played.
 * Your clubs are drawn bold in red, the rest thin; each line ends in its abbreviation.
 */
export function RaceChart({ games, clubs, mine }: { games: GameSummary[]; clubs: Club[]; mine: Set<string> }) {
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
  const all = [...diff.values(), 0];
  const span = Math.max(4, ...all.map(Math.abs));
  const step = span > 40 ? 20 : span > 16 ? 10 : span > 8 ? 4 : 2;
  const top = Math.ceil(span / step) * step;
  const x = (d: number) => L + ((W - L - R) * d) / lastDay;
  const y = (v: number) => T + ((H - T - B) * (top - v)) / (2 * top);
  const ticks: number[] = [];
  for (let v = -top; v <= top; v += step) ticks.push(v);

  // End labels, nudged apart so they never sit on top of each other.
  const ends = clubs.map((c) => ({ c, v: diff.get(c.id) ?? 0, y: y(diff.get(c.id) ?? 0) })).sort((a, b) => a.y - b.y);
  const gap = Math.min(12, (H - T - B) / Math.max(1, clubs.length - 1));
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + gap);
  const over = ends.length ? ends[ends.length - 1]!.y - (H - B) : 0;
  if (over > 0) for (const e of ends) e.y -= over;
  for (let i = ends.length - 2; i >= 0; i--) ends[i]!.y = Math.min(ends[i]!.y, ends[i + 1]!.y - gap);

  const order = [...clubs].sort((a, b) => Number(mine.has(a.id)) - Number(mine.has(b.id)));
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
          <polyline key={c.id} className={mine.has(c.id) ? "mine" : "other"} points={pts.get(c.id)!.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />
        ))}
        {ends.map((e) => (
          <text key={e.c.id} x={W - R + 6} y={e.y + 4} className={mine.has(e.c.id) ? "end mine" : "end"}>{e.c.abbr.slice(0, 3)}</text>
        ))}
      </svg>
      <figcaption className="small muted">Games over .500 by day{mine.size ? "; yours in red" : ""}.</figcaption>
    </figure>
  );
}
