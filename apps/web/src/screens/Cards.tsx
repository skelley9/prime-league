/** Every player-season, outside any league: the full GM browser (Standard league prices). */
import { useEffect, useState } from "react";
import type { Card, Pool } from "@prime/draft";
import { SCOUTING, type Scouting } from "@prime/league";
import { useGame } from "../App.js";
import { Loading, Seg, Sheet } from "../ui/kit.js";
import { PlayerBrowser } from "../ui/PlayerBrowser.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { yearLong } from "../game/rules.js";

export function Cards() {
  const g = useGame();
  const [pool, setPool] = useState<Pool | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [scouting, setScouting] = useState<Scouting>("stats");
  const [ratings, setRatings] = useState(false);
  useEffect(() => { g.browsePool().then(setPool); }, []);
  if (!pool) return <Loading label="Pricing every player-season" />;
  return (
    <div className="wrap section">
      <h1>Players</h1>
      <p className="muted">{pool.cards.length.toLocaleString("en-US")} real player-seasons, 1871 to 2025, Negro Leagues included. Prices are the Standard league's. Tap a column to sort; Filters takes any stat.</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <Seg label="Scouting report" value={scouting} onChange={setScouting} options={SCOUTING.map((x) => ({ value: x.value, label: x.label }))} />
        <span className="help" style={{ margin: 0 }}>See the pool at any scouting level. Standard leagues use the Stat sheet; a commissioner picks the level for a league.</span>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <Seg label="0-100 ratings" value={ratings ? "on" : "off"} onChange={(v) => setRatings(v === "on")} options={[{ value: "off", label: "Off" }, { value: "on", label: "0-100 ratings" }]} />
        <span className="help" style={{ margin: 0 }}>Video-game ratings for every skill, as percentiles against regulars in history. A league shows them only if its commissioner turns them on.</span>
      </div>
      <PlayerBrowser id="cards" pool={pool} scouting={scouting} ratings={ratings} onOpen={setCard} />
      {card && <Sheet bare title={`${card.name} · ${yearLong(card)}`} onClose={() => setCard(null)}><PlayerCard card={card} teams={g.data?.teams} scouting={scouting} ratings={ratings} pool={pool} onPick={setCard} /></Sheet>}
    </div>
  );
}
