/** A dense, sortable stat table: tap a header to sort, again to flip. Sticky header and name column. */
import { useMemo, useState, type ReactNode } from "react";

export interface StatCol<T> {
  key: string;
  label: string;
  title?: string;
  get: (r: T) => number | string | undefined;
  fmt?: (v: number, r: T) => string;
  /** Smaller is better: the first tap sorts up. */
  low?: boolean;
  left?: boolean;
  /** Cell class for heat (e.g. "hot" for a league-leading rate). */
  heat?: (v: number, r: T) => string;
}

export function StatTable<T>({ rows, cols, name, rowKey, rowClass, initial, onRow, empty, caption }: {
  rows: T[]; cols: StatCol<T>[]; name: (r: T) => ReactNode; rowKey: (r: T) => string; rowClass?: (r: T) => string;
  initial: { key: string; dir: "asc" | "desc" }; onRow?: (r: T) => void; empty?: string; caption?: string;
}) {
  const [sort, setSort] = useState(initial);
  const col = cols.find((c) => c.key === sort.key) ?? cols[0]!;
  const sorted = useMemo(() => {
    const s = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x === undefined || y === undefined) return x === undefined ? (y === undefined ? 0 : 1) : -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * s;
    });
  }, [rows, col, sort.dir]);
  const click = (c: StatCol<T>) => setSort((cur) => (cur.key === c.key ? { key: c.key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.low || c.left ? "asc" : "desc" }));
  return (
    <div className="results stat-table">
      <table className="t">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th className="l" style={{ width: 28 }}>#</th>
            <th className="l stick">Player</th>
            {cols.map((c) => (
              <th key={c.key} className={c.left ? "l" : ""} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                <button onClick={() => click(c)} title={c.title}>{c.label}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={rowKey(r)} className={rowClass?.(r) ?? ""} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: "pointer" } : undefined}>
              <td className="l muted">{i + 1}</td>
              <td className="name stick">{name(r)}</td>
              {cols.map((c) => {
                const v = c.get(r);
                const txt = v === undefined ? "" : typeof v === "number" ? (c.fmt ? c.fmt(v, r) : String(Math.round(v))) : v;
                return <td key={c.key} className={`${c.left ? "l" : ""} ${sort.key === c.key ? "srt" : ""} ${typeof v === "number" && c.heat ? c.heat(v, r) : ""}`}>{txt}</td>;
              })}
            </tr>
          ))}
          {!sorted.length && <tr><td colSpan={cols.length + 2} className="l" style={{ padding: 16, fontFamily: "var(--read)" }}>{empty ?? "Nothing yet."}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
