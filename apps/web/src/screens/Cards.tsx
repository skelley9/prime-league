/** Every player-season, outside any league: search, sort and read the cards (Standard league prices). */
import { useEffect, useMemo, useState } from "react";
import type { Card, Pool, SlotPos, SortKey } from "@prime/draft";
import { useGame } from "../App.js";
import { Grade, Loading, Seg, Sheet, money } from "../ui/kit.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { line } from "./Draft.js";

const POS: (SlotPos | "any")[] = ["any", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "SP", "RP"];

export function Cards() {
  const g = useGame();
  const [pool, setPool] = useState<Pool | null>(null);
  const [text, setText] = useState("");
  const [pos, setPos] = useState<SlotPos | "any">("any");
  const [sort, setSort] = useState<SortKey>("war");
  const [card, setCard] = useState<Card | null>(null);
  useEffect(() => { g.browsePool().then(setPool); }, []);
  const res = useMemo(() => pool?.search({ text: text.trim() || undefined, positions: pos === "any" ? undefined : [pos] }, sort, 300), [pool, text, pos, sort]);
  if (!pool || !res) return <Loading label="Pricing every player-season" />;
  return (
    <div className="wrap section">
      <h1>Players</h1>
      <p className="muted">{pool.cards.length.toLocaleString("en-US")} real player-seasons, 1871 to 2025, Negro Leagues included. Prices are the Standard league's.</p>
      <div className="stack">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder='Try "1986 red sox", "Satchel Paige", "1968", "Yankees 1998"' aria-label="Search players" />
        <div className="row" role="group" aria-label="Position">{POS.map((p) => <button key={p} className="chip" aria-pressed={pos === p} onClick={() => setPos(p)}>{p === "any" ? "All" : p}</button>)}</div>
        <Seg label="Sort" value={sort} onChange={setSort} options={[{ value: "war", label: "Best" }, { value: "ovr", label: "OVR" }, { value: "value", label: "Bargains" }, { value: "salary", label: "Price" }, { value: "year", label: "Year" }, { value: "name", label: "Name" }]} />
        {res.understood && <p className="help" style={{ margin: 0 }}>{res.understood}</p>}
      </div>
      <div className="results" style={{ marginTop: 10 }}>
        <table className="t">
          <thead><tr><th className="l">Player</th><th>Pos</th><th>OVR</th><th>Value</th><th>Salary</th><th className="l">Real season</th></tr></thead>
          <tbody>
            {res.cards.map((c) => (
              <tr key={c.id} onClick={() => setCard(c)} style={{ cursor: "pointer" }}>
                <td className="name"><button style={{ all: "unset", cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setCard(c); }}>{c.name}</button> <span className="muted" style={{ fontWeight: 400 }}>{c.year} {c.team ?? c.stints[0]?.[0]}</span></td>
                <td>{c.pos}{c.twoWay ? "/P" : ""}</td><td><Grade g={c.ovr} /></td><td>{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)}</td><td className="price">{money(c.salary)}</td><td className="l">{line(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {card && <Sheet title={`${card.name} · ${card.year}`} onClose={() => setCard(null)}><PlayerCard card={card} teams={g.data?.teams} /></Sheet>}
    </div>
  );
}
