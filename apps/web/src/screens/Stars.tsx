/**
 * The All-Star Game's own page (D-206). Until the sides are named it's the
 * ballot as it stands; from then on both teams, who was left out, and after
 * the game the score and its most valuable player. Every game the league has
 * played so far is at the bottom.
 */
import { useMemo, useState } from "react";
import { ALL_STAR, nicknameOf } from "@prime/league";
import { cardIdOf } from "@prime/season";
import { useGame } from "../App.js";
import { lineScore, seriesWords, sideWords, soFar, starClubs, starDays, starGame, starHost, starKey, starPark, STAR_SIDES, theVote, type StarSide } from "../game/allstar.js";
import { kitFromUniform } from "../game/avatar.js";
import { whole } from "../game/format.js";
import { uniformOf } from "../game/identity.js";
import { nameOf, seasonClubs, type StoredGame } from "../game/league.js";
import { cardLabel, yearLong } from "../game/rules.js";
import { gameAt } from "../online/games.js";
import { mineIds } from "../online/merge.js";
import { Bunting, StarMvp, StarPhoto, StarSides, StarTable } from "../ui/AllStars.js";
import { Avatar } from "../ui/Avatar.js";
import { BoxScore } from "../ui/BoxScore.js";
import { Pennant, Sheet } from "../ui/kit.js";
import { PlayerSeason } from "../ui/PlayerSeason.js";
import { watchReplay } from "./Live.js";

export function Stars() {
  const g = useGame(), save = g.league!, pool = g.pool!, st = save.season;
  const star = starGame(save), when = useMemo(() => starDays(save), [save]), name = useMemo(() => nameOf(pool), [pool]);
  const [who, setWho] = useState<string | null>(null), [box, setBox] = useState<StoredGame | null>(null);
  const line = useMemo(() => (st && star ? soFar(save, pool) : null), [save, pool, star, st]);
  const card = who ? pool.byId.get(cardIdOf(who)) : undefined, clubAt = (id: string) => save.clubs.find((c) => id.endsWith(`@${c.id}`));
  const past = [...(save.history ?? [])].filter((r) => r.star).reverse(), tally = star ? seriesWords(save, star.by) : "";
  const watch = () => { watchReplay(starKey(save)); g.go("live"); };
  const openBox = async () => { const x = await gameAt(g.store, save, g.account, starKey(save)); if (x) setBox(x); else g.toast(save.online && !g.account ? "That game was played on another device. Sign in to open it." : "That box score wasn't kept."); };

  return (
    <div className="wrap section stars">
      <h1>The All-Star Game</h1>
      {star && line ? <>
        <section className="board allstar" aria-label="The game">
          <Bunting />
          <div className="spread"><span className="px">Season {star.season}</span><span className="vt" style={{ fontSize: 24 }}>{star.g ? `Day ${star.g.day + 1}` : when ? `Night of day ${when.game + 1}` : ""}</span></div>
          <StarSides save={save} star={star} />
          <p className="as-where">{whole(`At ${starPark(save, star)}.${tally ? ` ${tally}` : ""}`)}</p>
          <StarMvp save={save} star={star} onPick={setWho} />
          {star.g && <div className="row"><button className="btn go" onClick={watch}>Watch it</button><button className="btn" onClick={() => void openBox()}>Box score</button></div>}
        </section>
        <div className="as-teams">
          {(["old", "new"] as const).map((side) => (
            <section key={side}>
              <h2>{STAR_SIDES[star.by][side].name}<small>{sideWords(star, side)}</small></h2>
              <StarPhoto save={save} star={star} side={side} onPick={setWho} />
              <StarTable save={save} star={star} side={side} line={line} onPick={setWho} />
            </section>
          ))}
        </div>
        {!!star.out?.length && (
          <section>
            <h2>Left out</h2>
            <p className="help">The best seasons that weren't picked. Every club sends at least one player, so somebody always has a case.</p>
            <ul className="as-out">
              {star.out.map((x) => {
                const c = pool.byId.get(cardIdOf(x.id)), club = clubAt(x.id);
                return c && club ? (
                  <li key={x.id}>
                    <Avatar card={c} kit={kitFromUniform(uniformOf(club))} size={48} mug title="" />
                    <span><button className="rowname" onClick={() => setWho(x.id)}>{cardLabel(c)}</button><small>{nicknameOf(club.name)} · {x.war.toFixed(1)} WAR when the teams were named</small></span>
                  </li>
                ) : null;
              })}
            </ul>
          </section>
        )}
      </> : <Ballot onPick={setWho} />}
      {past.length > 0 && (
        <section>
          <h2>Every All-Star Game</h2>
          <ul className="plain as-past">
            {past.map((r) => {
              const s = r.star!, club = r.standings.find((x) => x.club === s.mvp?.club)?.name, host = r.standings.find((x) => x.club === s.host)?.name;
              return <li key={r.n}><small>Season {r.n}</small><b>{lineScore(s)}</b>{s.mvp && <> MVP: {s.mvp.who}{club ? ` of the ${nicknameOf(club)}` : ""}, {whole(s.mvp.line)}.</>}{host && <> Played in the home of the {nicknameOf(host)}.</>}</li>;
            })}
          </ul>
        </section>
      )}
      {who && card && <Sheet title={`${card.name} · ${yearLong(card)}`} onClose={() => setWho(null)}><PlayerSeason card={card} who={who} /></Sheet>}
      {box && <Sheet title="The All-Star Game" onClose={() => setBox(null)} wide><BoxScore game={box} save={save} name={name} onWatch={watch} /></Sheet>}
    </div>
  );
}

/** Before the sides are named: when that is, where the game will be, and who leads the vote. */
function Ballot({ onPick }: { onPick: (id: string) => void }) {
  const g = useGame(), save = g.league!, pool = g.pool!, st = save.season, mine = mineIds(save, g.account?.id);
  const when = useMemo(() => starDays(save), [save]);
  // A tenth of the season says enough to count votes.
  const next = st?.schedule[st.next]?.day ?? Infinity, ahead = !!when && save.phase === "season" && next <= when.game;
  const open = !!st && ahead && st.games.length >= st.schedule.length / 10;
  const vote = useMemo(() => (open ? theVote(save, pool, seasonClubs(save, pool, g.data!), when!.game) : null), [open, save, pool, g.data, when]);
  const s = save.settings, host = starHost(save);
  if (!when && (!st || s.social.allStar === false || save.clubs.length < ALL_STAR.clubs || s.season.games < ALL_STAR.games)) {
    return <p className="muted">{s.social.allStar === false ? "This league plays without one: the commissioner can turn it on when making a league, under League life." : save.clubs.length < ALL_STAR.clubs || s.season.games < ALL_STAR.games ? `It takes ${ALL_STAR.clubs} clubs and a season of ${ALL_STAR.games} games to have one.` : "It's played halfway through the season. The vote opens once the season is under way."}</p>;
  }
  const who = (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? cardLabel(c) : "a player"; }, club = (id: string) => save.clubs.find((c) => id.endsWith(`@${c.id}`));
  const sides = vote ? starClubs(save, { season: save.seasonNo ?? 1, by: vote.by, at: vote.at, host: host.id, old: [], new: [] }) : [];
  return <>
    <section className="board allstar" aria-label="The game">
      <Bunting />
      {when && ahead ? <>
        <div className="spread"><span className="px">Halfway through</span><span className="vt" style={{ fontSize: 24 }}>Night of day {when.game + 1}</span></div>
        <p className="as-where left">The teams are named after day {when.named + 1}, and play at {starPark(save, { host: host.id })}. Fans pick the nine, half on this season and half on the name. Every club sends at least one player, and nothing in the game counts.</p>
      </> : <p className="as-where left">There's no All-Star Game this season: the league was past the halfway point when they began. The next one is next season's.</p>}
    </section>
    {vote && (
      <section>
        <h2>The vote so far</h2>
        <p className="help">How it would come out today, with the next two behind each leader. The bar is how close they are.</p>
        <div className="as-teams">
          {(["old", "new"] as const).map((side) => (
            <section key={side}>
              <h2>{sides.find((c) => c.id === side)?.name}<small>{sideWords(vote, side)}</small></h2>
              <table className="t as-vote">
                <thead><tr><th className="l"><span className="sr-only">Position</span></th><th className="l">In front</th><th className="l">Behind him</th></tr></thead>
                <tbody>
                  {vote[side].map(({ slot, top }) => {
                    const c = club(top[0]!.id);
                    return (
                      <tr key={slot} className={c && mine.has(c.id) ? "me" : ""}>
                        <td className="pos">{slot}</td>
                        <td className="name"><span className="as-who">{c && <Pennant color={c.color} abbr={c.abbr} logo={c.logo} />}<button className="rowname" onClick={() => onPick(top[0]!.id)}>{who(top[0]!.id)}</button></span></td>
                        <td className="next">{top.slice(1).map((x) => <button key={x.id} className={`rowname${mine.has(club(x.id)?.id ?? "") ? " own" : ""}`} onClick={() => onPick(x.id)}><i style={{ width: `${Math.round(x.share * 100)}%` }} /><span>{who(x.id)}</span></button>)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </section>
    )}
    {ahead && !vote && <p className="muted">{open ? "The vote is still too close to call: come back in a few days." : "The vote opens once a tenth of the season is played."}</p>}
  </>;
}
