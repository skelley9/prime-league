/**
 * The All-Star Game on screen (D-206): the card on the Season page while it's
 * news, and the pieces of its own page: the two sides, a team photo with every
 * man in his own club's uniform, and how each one's season is going.
 */
import { useId, useMemo } from "react";
import { nicknameOf } from "@prime/league";
import { cardIdOf } from "@prime/season";
import { useGame } from "../App.js";
import { homeSide, isStarter, seriesWords, sideWords, starClubs, starDays, starFresh, starGame, starKey, starPark, type SoFar, type StarSide } from "../game/allstar.js";
import { kitFromUniform } from "../game/avatar.js";
import { whole } from "../game/format.js";
import { uniformOf } from "../game/identity.js";
import type { LeagueSave, StarGame, StarSpot } from "../game/model.js";
import { cardLabel } from "../game/rules.js";
import { mineIds } from "../online/merge.js";
import { Avatar } from "./Avatar.js";
import { Pennant } from "./kit.js";
import { LogoMark } from "./Logo.js";

const clubAt = (save: LeagueSave, id: string) => save.clubs.find((c) => id.endsWith(`@${c.id}`));

/** Bunting, a pixel at a time. */
export function Bunting() {
  const id = useId(), w = 24, h = 12, rects: React.ReactNode[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - 11.5, y + 0.5);
    if (d <= 11.6) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={d <= 4.6 ? "#1F4E8C" : d <= 7.8 ? "#F3EEE2" : "#B3362B"} />);
  }
  return (
    <svg className="bunting" width="100%" height={h * 2} aria-hidden="true" shapeRendering="crispEdges">
      <defs><pattern id={id} width={w} height={h} patternUnits="userSpaceOnUse" patternTransform="scale(2)">{rects}</pattern></defs>
      <rect width="100%" height={h * 2} fill={`url(#${id})`} />
    </svg>
  );
}

/** The two sides, and the score once there is one. */
export function StarSides({ save, star }: { save: LeagueSave; star: StarGame }) {
  const clubs = starClubs(save, star), g = star.g;
  const runs = (id: StarSide) => (!g ? undefined : g.home === id ? g.homeRuns : g.awayRuns);
  const side = (id: StarSide) => {
    const c = clubs.find((x) => x.id === id)!, r = runs(id), lost = r !== undefined && r < runs(id === "old" ? "new" : "old")!;
    return (
      <div className={`as-side${lost ? " lost" : ""}`}>
        <LogoMark logo={c.logo!} size={60} />
        <b>{c.name}</b>
        <small>{sideWords(star, id)}</small>
        {r !== undefined && <span className="as-r">{r}</span>}
      </div>
    );
  };
  return <div className="as-sides">{side("old")}<i className="px">{g ? (g.innings > 9 ? `Final/${g.innings}` : "Final") : "vs"}</i>{side("new")}</div>;
}

/** The most valuable player, at the plate he earned it from. */
export function StarMvp({ save, star, onPick }: { save: LeagueSave; star: StarGame; onPick?: (id: string) => void }) {
  const g = useGame(), m = star.mvp, card = m ? g.pool?.byId.get(cardIdOf(m.id)) : undefined, club = m ? clubAt(save, m.id) : undefined;
  if (!m || !card || !club) return null;
  return (
    <div className="as-mvp">
      <Avatar card={card} kit={kitFromUniform(uniformOf(club))} size={58} mug title="" />
      <p><span className="px">Most valuable player</span><b>{onPick ? <button className="rowname" onClick={() => onPick(m.id)}>{cardLabel(card)}</button> : cardLabel(card)}</b> of the {nicknameOf(club.name)}: {whole(m.line)}</p>
    </div>
  );
}

/** Everyone on a side in one picture: the nine in front (the most votes in the middle), the pitchers, and the reserves at the back. */
export function StarPhoto({ save, star, side, onPick }: { save: LeagueSave; star: StarGame; side: StarSide; onPick: (id: string) => void }) {
  const g = useGame(), pool = g.pool!, all = star[side];
  const arms = all.filter((x) => x.slot === "SP" || x.slot === "RP"), nine = all.filter((x) => isStarter(x.slot));
  const rows = [all.filter((x) => !isStarter(x.slot) && !arms.includes(x)), arms, nine];
  const middle = (xs: StarSpot[]) => xs.reduce<StarSpot[]>((out, x, i) => (i % 2 ? [...out, x] : [x, ...out]), []);
  return (
    <div className={`as-photo${star.by === "year" && side === "old" ? " faded" : ""}`} role="group" aria-label={`The ${starClubs(save, star).find((c) => c.id === side)!.name}, in their own clubs' uniforms`}>
      {rows.map((row, i) => (
        <div key={i} className="as-row">
          {middle(row).map((x) => {
            const card = pool.byId.get(cardIdOf(x.id)), club = clubAt(save, x.id);
            if (!card || !club) return null;
            const who = `${cardLabel(card)}, ${club.name}`;
            return <button key={x.id} className="as-man" title={who} aria-label={who} onClick={() => onPick(x.id)}><Avatar card={card} kit={kitFromUniform(uniformOf(club), side !== homeSide(star))} backdrop={false} title="" /></button>;
          })}
        </div>
      ))}
      <span className="as-plate" aria-hidden="true">Season {star.season}</span>
    </div>
  );
}

const r3 = (h: number, ab: number) => (ab ? (h / ab).toFixed(3).replace(/^0/, "") : "–");
const SCORECARD = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];

/** A side's players and their seasons: the nine, the reserves, the pitchers. */
export function StarTable({ save, star, side, line, onPick }: { save: LeagueSave; star: StarGame; side: StarSide; line: (id: string) => SoFar; onPick: (id: string) => void }) {
  const g = useGame(), pool = g.pool!, mine = mineIds(save, g.account?.id), all = star[side];
  const nine = all.filter((x) => isStarter(x.slot)).sort((a, b) => SCORECARD.indexOf(a.slot) - SCORECARD.indexOf(b.slot));
  const arms = all.filter((x) => x.slot === "SP" || x.slot === "RP"), subs = all.filter((x) => !isStarter(x.slot) && !arms.includes(x));
  const row = (x: StarSpot, pos: string, cells: (string | number)[], tag?: string) => {
    const card = pool.byId.get(cardIdOf(x.id)), club = clubAt(save, x.id);
    if (!card || !club) return null;
    return (
      <tr key={x.id} className={mine.has(club.id) ? "me" : ""}>
        <td className="pos">{pos}</td>
        <td className="name"><span className="as-who"><Pennant color={club.color} abbr={club.abbr} logo={club.logo} /><span><button className="rowname" onClick={() => onPick(x.id)}>{cardLabel(card)}</button>{(tag || x.guest) && <small>{tag ?? "On loan from the other side"}</small>}</span></span></td>
        {cells.map((c, i) => <td key={i}>{c}</td>)}
      </tr>
    );
  };
  const bat = (x: StarSpot, pos: string, tag?: string) => { const s = line(x.id); return row(x, pos, [r3(s.h, s.ab), s.hr, s.rbi, s.war.toFixed(1)], tag); };
  return (
    <div className="as-tables">
      <table className="t as-t">
        <thead><tr><th className="l"><span className="sr-only">Position</span></th><th className="l">The nine</th><th>AVG</th><th>HR</th><th>RBI</th><th>WAR</th></tr></thead>
        <tbody>{nine.map((x) => bat(x, x.slot, x.id === all[0]!.id ? "Most votes" : undefined))}</tbody>
        {subs.length > 0 && <>
          <thead><tr><th /><th className="l">Reserves</th><th>AVG</th><th>HR</th><th>RBI</th><th>WAR</th></tr></thead>
          <tbody>{subs.map((x) => bat(x, pool.byId.get(cardIdOf(x.id))?.pos ?? ""))}</tbody>
        </>}
      </table>
      <table className="t as-t">
        <thead><tr><th className="l"><span className="sr-only">Role</span></th><th className="l">Pitchers</th><th>W-L</th><th>ERA</th><th>K</th><th>WAR</th></tr></thead>
        <tbody>{arms.map((x, i) => { const s = line(x.id); return row(x, x.slot, [s.sv > s.w + s.l ? `${s.sv} SV` : `${s.w}-${s.l}`, s.outs ? ((27 * s.er) / s.outs).toFixed(2) : "–", s.so, s.war.toFixed(1)], i === 0 ? "Starts the game" : undefined); })}</tbody>
      </table>
    </div>
  );
}

/** The card on the Season page, from the day the sides are named until a week of games after it's played. */
export function AllStarCard({ save, onBox, onWatch, onTonight }: { save: LeagueSave; onBox: (key: string) => void; onWatch: (key: string) => void; /** Play the day and watch it, for whoever plays the days. */ onTonight?: () => void }) {
  const g = useGame(), star = starGame(save), when = useMemo(() => starDays(save), [save]), fresh = useMemo(() => starFresh(save), [save]);
  if (!star || !when || !fresh) return null;
  const mine = mineIds(save, g.account?.id), own = [...star.old, ...star.new].filter((x) => mine.has(clubAt(save, x.id)?.id ?? ""));
  const tally = star.g ? seriesWords(save, star.by) : "", tonight = !!onTonight && !star.g && save.season?.schedule[save.season.next]?.day === when.game;
  return (
    <section className="board allstar" aria-label="The All-Star Game">
      <Bunting />
      <div className="spread"><span className="px">The All-Star Game</span><span className="vt" style={{ fontSize: 24 }}>{star.g ? `Day ${star.g.day + 1}` : `Night of day ${when.game + 1}`}</span></div>
      <StarSides save={save} star={star} />
      <p className="as-where">{whole(`At ${starPark(save, star)}.${tally ? ` ${tally}` : ""}`)}</p>
      <StarMvp save={save} star={star} />
      {own.length > 0 && !star.g && (
        <div className="as-own">
          <span className="px">{own.length === 1 ? "Your All-Star" : `Your ${own.length} All-Stars`}</span>
          <ul>
            {own.map((x) => {
              const card = g.pool?.byId.get(cardIdOf(x.id)), club = clubAt(save, x.id);
              return card && club ? <li key={x.id}><Avatar card={card} kit={kitFromUniform(uniformOf(club))} size={40} mug title="" /><span>{cardLabel(card)}{isStarter(x.slot) && <small>Voted in</small>}</span></li> : null;
            })}
          </ul>
        </div>
      )}
      <div className="row">
        {star.g && <button className="btn go" onClick={() => onWatch(starKey(save))}>Watch it</button>}
        {star.g && <button className="btn" onClick={() => onBox(starKey(save))}>Box score</button>}
        {tonight && <button className="btn go" onClick={onTonight}>Play the day and watch it</button>}
        <button className={`btn${star.g || tonight ? "" : " go"}`} onClick={() => g.go("stars")}>{star.g ? "The teams" : "See the teams"}</button>
      </div>
    </section>
  );
}
