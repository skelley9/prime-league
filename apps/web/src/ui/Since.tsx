import { useEffect, useMemo, useReducer, useState } from "react";
import { cardIdOf } from "@prime/season";
import { useGame } from "../App.js";
import { whole } from "../game/format.js";
import type { LeagueSave } from "../game/model.js";
import { missed, saw, starOf, startFrom, visitOf, type Star } from "../game/since.js";
import { gameAt } from "../online/games.js";
import { Avatar, kitFor } from "./Avatar.js";

const WEEK = 7;

/** What this person missed (D-195): the first thing on the Season page when their club has played since they last looked. */
export function Since({ save, name, onBox }: { save: LeagueSave; name: (id: string) => string; onBox: (key: string) => void }) {
  const g = useGame(), uid = g.account?.id;
  const [read, done] = useReducer((n: number) => n + 1, 0);
  const visit = visitOf(save);
  const x = useMemo(() => missed(save, uid, visit.mark, name), [save, uid, visit, name, read]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { saw(save); }, [save]);
  // The best of the stretch comes from the box scores, when they can be had: the last week's games at most, and a longer stretch says so.
  const [star, setStar] = useState<Star | null>(null);
  const mine = x ? save.clubs.find((c) => c.name === x.club)!.id : "", keys = x?.games.slice(-WEEK).map((y) => y.key).join() ?? "";
  useEffect(() => {
    let on = true;
    setStar(null);
    if (keys) void Promise.all(keys.split(",").map((k) => gameAt(g.store, save, g.account, k).catch(() => null))).then((all) => { const got = all.filter((y) => !!y); if (on && got.length === all.length) setStar(starOf(got, mine)); });
    return () => { on = false; };
  }, [keys, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!x) return null;

  const vs = (id: string) => { const c = save.clubs.find((y) => y.id === id)!; return { name: c.name, who: save.online && c.uid && c.uid !== uid ? c.manager : "" }; };
  const one = x.games.length === 1 ? x.games[0]! : null, foe = one ? vs(one.vs).name : "";
  const head = one ? (one.us > one.them ? `beat the ${foe} ${one.us}-${one.them}` : one.us < one.them ? `lost to the ${foe}, ${one.them}-${one.us}` : `tied the ${foe}, ${one.us}-${one.them}`) : `went ${x.w}-${x.l}`;
  const shown = x.games.slice(-8).reverse(), card = star ? g.pool?.byId.get(cardIdOf(star.id)) : undefined;
  const good = x.w >= x.l;
  return (
    <section className="board since" aria-label="What you missed">
      <div className="spread"><span className="px">{visit.how === "played" ? "Just played" : "Since your last look"}</span><span className="muted small">{x.days[0] === x.days[1] ? `Day ${x.days[0] + 1}` : `Days ${x.days[0] + 1} to ${x.days[1] + 1}`}</span></div>
      <h2>The {x.club} {whole(head)}</h2>
      <p>{whole(x.stand)}</p>
      <div className="gms">
        {shown.map((y) => {
          const f = vs(y.vs), r = y.us > y.them ? "W" : y.us < y.them ? "L" : "T";
          return (
            <button key={y.key} className="gm" onClick={() => onBox(y.key)} aria-label={`${r === "W" ? "Beat" : r === "L" ? "Lost to" : "Tied"} the ${f.name}${f.who ? ` (${f.who})` : ""}, ${Math.max(y.us, y.them)}-${Math.min(y.us, y.them)}: box score`}>
              <b className={r}>{r}</b><span className="sc">{y.us}-{y.them}</span><span className="op">{y.home ? "vs" : "at"} {f.name}{f.who && <i>{f.who}</i>}{y.note && <small>{y.note}</small>}</span>
            </button>
          );
        })}
        {x.games.length > shown.length && <button className="gm more" onClick={() => g.go("scores")}>All {x.games.length} games</button>}
      </div>
      {star && card && (
        <div className="best"><Avatar card={card} kit={kitFor(save, card)} size={54} mug title="" /><p><span className="px">{x.games.length > WEEK ? "Star of the last week" : good ? "Star of the stretch" : "One bright spot"}</span><b>{name(star.id)}</b> {star.line}</p></div>
      )}
      {x.friends.length > 0 && <p className="fr"><span className="px">Friends</span>{x.friends.map((y) => <span key={y.who}><b>{y.who}</b> {y.w}-{y.l}</span>)}</p>}
      {x.lines.length > 0 && <ul>{x.lines.slice(0, 4).map((y) => <li key={y}>{whole(y)}</li>)}</ul>}
      <button className="btn small" onClick={() => { startFrom(save, "away"); saw(save); done(); }}>Got it</button>
    </section>
  );
}
