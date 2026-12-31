/**
 * Real players picked by name (D-200): the ones a league leaves out. The
 * player file is only fetched once someone starts to look, and it loads right
 * here, so the page they're filling in stays put.
 */
import { useMemo, useState } from "react";
import { fold } from "@prime/draft";
import { loadGame, type GameData } from "../data/load.js";
import { useGame } from "../App.js";

interface Person { id: string; name: string; hay: string; from: number; to: number; games: number }

function peopleOf(d: GameData): Map<string, Person> {
  const out = new Map<string, Person>();
  for (const c of d.season) {
    const p = out.get(c.person);
    if (!p) out.set(c.person, { id: c.person, name: c.name, hay: fold(c.name), from: c.year, to: c.year, games: c.careerG162 ?? 0 });
    else { p.from = Math.min(p.from, c.year); p.to = Math.max(p.to, c.year); }
  }
  return out;
}

export function PeoplePicker({ id, ids, onChange }: { id: string; ids: string[]; onChange: (ids: string[]) => void }) {
  const g = useGame();
  const [file, setFile] = useState<GameData | null>(g.data);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [q, setQ] = useState("");
  const people = useMemo(() => (file ? peopleOf(file) : null), [file]);
  const load = () => {
    if (file || state === "loading") return;
    setState("loading");
    loadGame().then((d) => { setFile(d); setState("idle"); }, () => setState("failed"));
  };
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  const found = useMemo(() => (people && words.length ? [...people.values()].filter((p) => !ids.includes(p.id) && words.every((w) => p.hay.includes(w))).sort((a, b) => b.games - a.games).slice(0, 6) : []), [people, words.join(" "), ids]);
  const years = (p: Person) => (p.from === p.to ? `${p.from}` : `${p.from}-${p.to}`);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {ids.length > 0 && (
        <div className="row" aria-label="Left out">
          {ids.map((x) => { const p = people?.get(x); return <button key={x} type="button" className="chip" onClick={() => onChange(ids.filter((y) => y !== x))}>{p ? `${p.name}, ${years(p)}` : x} <b aria-hidden="true">×</b><span className="sr-only">, let him back in</span></button>; })}
        </div>
      )}
      <input id={id} type="search" autoComplete="off" placeholder="Search by name" value={q} onFocus={load} onChange={(e) => { load(); setQ(e.target.value); }} />
      {state === "loading" && words.length > 0 && <p className="help" role="status">Opening the record book…</p>}
      {state === "failed" && <p className="help" role="status">The player file didn't load. <button type="button" className="btn small" onClick={load}>Try again</button></p>}
      {found.length > 0 && <div className="acts">{found.map((p) => <button key={p.id} type="button" className="act" onClick={() => { onChange([...ids, p.id]); setQ(""); }}><b>{p.name}</b><small>{years(p)}</small></button>)}</div>}
      {people && words.length > 0 && !found.length && <p className="help" role="status">Nobody by that name.</p>}
    </div>
  );
}
