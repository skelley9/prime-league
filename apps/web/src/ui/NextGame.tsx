import { useMemo, useState } from "react";
import { useGame } from "../App.js";
import { placeLabel } from "../data/places.js";
import { kitFromUniform } from "../game/avatar.js";
import { playsAt } from "../game/clock.js";
import { siteNow } from "../game/version.js";
import { uniformOf } from "../game/identity.js";
import { whole } from "../game/format.js";
import { roundLabel } from "../game/league.js";
import { PENNANTS, type ClubSave, type LeagueSave } from "../game/model.js";
import { nextGame, type Starter } from "../game/nextgame.js";
import { parkName } from "../game/parks.js";
import { cardLabel, yearLong } from "../game/rules.js";
import { era } from "../game/stats.js";
import { Avatar } from "./Avatar.js";
import { Go } from "./Go.js";
import { Hand, Pennant, Sheet } from "./kit.js";
import { PlayerSeason } from "./PlayerSeason.js";
import { RivalTag } from "./Rivals.js";

/** The next game (D-199): a ticket with the matchup, the park, when it's played and the two pitchers. Until the first pitch of the season it's Opening Day, with what to do before then (`first`). */
export function NextGame({ save, boss, first }: { save: LeagueSave; boss: boolean; first: boolean }) {
  const g = useGame(), uid = g.account?.id, pool = g.pool!;
  const x = useMemo(() => nextGame(save, pool, uid), [save, pool, uid]);
  const [open, setOpen] = useState<Starter | null>(null);
  if (!x) return null;

  const { us, them, home, met, series } = x, host = home ? us : them, [bg, fg] = PENNANTS[host.color % PENNANTS.length]!;
  const opening = save.phase === "season" && !save.season!.games.length;
  const at = playsAt(save, x.wait, siteNow()), friend = save.online && them.uid && them.uid !== uid ? them.manager : "";
  const row = save.season?.standings.find((r) => r.club === them.id);
  const facts = [
    !opening && row ? `${row.w}-${row.l}${friend ? `, ${friend}'s club` : ""}` : friend ? `${friend}'s club` : "",
    parkName(host.park),
    series ? `Game ${series.game}, best of ${series.bestOf}` : "",
    series ? (met.w > met.l ? `you lead ${met.w}-${met.l}` : met.w < met.l ? `you trail ${met.l}-${met.w}` : met.w ? `tied ${met.w}-${met.l}` : "") : met.w + met.l ? `you're ${met.w}-${met.l} against them` : opening ? "" : "first meeting this season",
  ].filter(Boolean);
  // This season's line once he has pitched, his real one until then.
  const line = ({ who, card }: Starter) => {
    const p = save.season?.pit[who], r = card.pline;
    return p?.outs ? `${p.W}-${p.L}, ${era(p).toFixed(2)} ERA` : !card.dyn && r?.era !== undefined ? `${card.year}: ${r.w ?? 0}-${r.l ?? 0}, ${r.era.toFixed(2)}` : "First start";
  };
  const man = (s: Starter | null, club: ClubSave) => !s ? <div className="ng-sp"><b>To be named</b><small>{club.name}</small></div> : (
    <button className="ng-sp" onClick={() => setOpen(s)} aria-label={`${cardLabel(s.card)} starts for the ${club.name}: ${line(s)}. Open his season`}>
      <Avatar card={s.card} kit={kitFromUniform(uniformOf(club), club !== host)} size={60} mug title="" />
      <span><b><Hand est={s.card.handEst} bats={s.card.bats} throws={s.card.throws} role="pit" />{cardLabel(s.card)}</b><small>{line(s)}</small></span>
    </button>
  );
  return (
    <section className="nextgame" aria-label="Next game">
      <div className="ng-stub" style={{ background: bg, color: fg }}>
        <span className="px">{opening ? "Opening Day" : series ? roundLabel(save.settings.playoffs.rounds.length, series.round) : `Next game · Day ${x.day + 1}`}</span>
        {at && <span className="vt">{at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>}
      </div>
      <div className="ng-main">
        <div>
          <h2><Pennant color={them.color} abbr={them.abbr} logo={them.logo} /><span>{home ? "vs" : "at"} the {them.name}</span></h2>
          <p>{whole(facts.join(" · "))} <RivalTag save={save} away={home ? them.id : us.id} home={host.id} /></p>
        </div>
        <div className="ng-duel">{man(x.starters[0], us)}<i aria-hidden="true">vs</i>{man(x.starters[1], them)}</div>
      </div>
      {opening && first ? (
        <div className="ng-first">
          <span className="px">Before the first pitch</span>
          <ul>
            <li><Go to="manager">Set the lineup, the rotation and the bullpen</Go>, or leave it all on Recommended.</li>
            {us.home?.late === "dealt" && <li>The league found your club a home in {placeLabel(us.home)}. Keep it, or <Go to="studio">pick your own town</Go>.</li>}
            {(save.settings.moves.trades || save.settings.moves.freeAgency) && <li><Go to="moves">{save.settings.moves.trades ? save.online ? "Offer a friend a trade" : "Offer a club a trade" : "Sign a free agent"}</Go>{save.settings.moves.trades && save.settings.moves.freeAgency ? ", or sign a free agent." : "."}</li>}
            {save.online && save.settings.social.chat !== false && <li><Go to="chat">Say something to the league</Go>. They'll hear it wherever they are in the game.</li>}
            {boss && <li>Then press <b>Play a day</b> up top, or watch your first game live.</li>}
          </ul>
        </div>
      ) : null}
      {open && <Sheet title={`${open.card.name} · ${yearLong(open.card)}`} onClose={() => setOpen(null)}><PlayerSeason card={open.card} who={open.who} /></Sheet>}
    </section>
  );
}
