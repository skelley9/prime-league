/** Every player-season, outside any league: the full GM browser (Standard league prices). */
import { useEffect, useState } from "react";
import type { Card, Pool } from "@prime/draft";
import type { Scouting } from "@prime/league";
import { useGame } from "../App.js";
import { Loading, Seg, Sheet } from "../ui/kit.js";
import { PlayerBrowser } from "../ui/PlayerBrowser.js";
import { PlayerCard } from "../ui/PlayerCard.js";

export function Cards() {
  const g = useGame();
  const [pool, setPool] = useState<Pool | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [scouting, setScouting] = useState<Scouting>("stats");
  useEffect(() => { g.browsePool().then(setPool); }, []);
  if (!pool) return <Loading label="Pricing every player-season" />;
  return (
    <div className="wrap section">
      <h1>Players</h1>
      <p className="muted">{pool.cards.length.toLocaleString("en-US")} real player-seasons, 1871 to 2025, Negro Leagues included. Prices are the Standard league's. Tap a column to sort; Filters takes any stat.</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <Seg label="Scouting report" value={scouting} onChange={setScouting} options={[{ value: "stats", label: "Real stats" }, { value: "grades", label: "+ Grades" }, { value: "full", label: "+ Sim value" }]} />
        <span className="help" style={{ margin: 0 }}>Standard leagues show real stats only; a commissioner can turn on grades or the sim's value.</span>
      </div>
      <PlayerBrowser id="cards" pool={pool} scouting={scouting} onOpen={setCard} />
      {card && <Sheet title={`${card.name} · ${card.year}`} onClose={() => setCard(null)}><PlayerCard card={card} teams={g.data?.teams} scouting={scouting} pool={pool} onPick={setCard} /></Sheet>}
    </div>
  );
}
