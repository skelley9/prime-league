/** The scout's one line on a player (D-184), and once a season has settled it, whether he was right. */
import type { Card } from "@prime/draft";
import { useGame } from "../App.js";
import { attrsOf } from "../game/attrs.js";
import { potentialOf } from "../game/dynasty.js";
import { scoutTake } from "../game/scouts.js";

export function ScoutNote({ card, reveal }: { card: Card; reveal?: boolean }) {
  const g = useGame();
  // A made-up prospect is judged on his ceiling until he's a regular (D-185).
  const young = g.league && card.dyn?.gen && (card.age ?? 99) <= 24 ? potentialOf(g.league, card.id) : undefined;
  const take = scoutTake(card, attrsOf(card), g.league?.seed ?? "open", young ?? undefined);
  if (!take) return null;
  const { scout } = take;
  return (
    <figure className="scout">
      <blockquote>“{take.text}”</blockquote>
      <figcaption>
        <b>{scout.name}</b>, {scout.beat} · right about {Math.round(scout.hits * 10)} times in 10
        {reveal && <span className={`scout-call ${take.wrong ? "miss" : "hit"}`}>{take.wrong ? `Missed: ${take.miss}` : "Called it"}</span>}
      </figcaption>
    </figure>
  );
}
