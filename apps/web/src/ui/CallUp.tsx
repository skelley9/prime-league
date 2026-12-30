/** The call-up card (D-185): a prospect's big day, with fanfare. */
import { overallOf, type Card } from "@prime/draft";
import type { LeagueSave } from "../game/model.js";
import { potentialOf } from "../game/dynasty.js";
import { Avatar, kitFor } from "./Avatar.js";
import { ScoutNote } from "./Scout.js";
import { useBack } from "./back.js";

export function CallUpCard({ save, card, club, onClose }: { save: LeagueSave; card: Card; club: string; onClose: () => void }) {
  const c = save.clubs.find((x) => x.id === club);
  const pot = potentialOf(save, card.id);
  useBack(onClose);
  return (
    <div className="scrim callup-scrim" role="dialog" aria-modal="true" aria-label={`${card.name} is called up`} onClick={onClose}>
      <div className="callup" onClick={(e) => e.stopPropagation()}>
        <div className="px callup-kicker">Called up to the {c?.name ?? "club"}</div>
        <div className="callup-face">
          <Avatar card={card} kit={kitFor(save, card)} size={150} title={card.name} />
          <div>
            <h2>{card.name}</h2>
            <div className="callup-meta">{card.pos}{card.age ? ` · age ${card.age}` : ""} · overall {overallOf(card.war)}{pot ? ` · ceiling ${pot}` : ""}</div>
          </div>
        </div>
        <ScoutNote card={card} />
        <p className="help">His firsts (hit, home run, win, strikeout) go to your trophy room as they happen.</p>
        <button className="btn go big" onClick={onClose} autoFocus>Welcome to the show</button>
      </div>
    </div>
  );
}
