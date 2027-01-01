/**
 * Pomp (D-143): Awards Night when the regular season ends, and a
 * championship celebration when the title is won. Each opens by itself once
 * per season on each device, and can be replayed from the Season page.
 * Pixel trophies, the scoreboard palette, no emoji, and still under reduced motion.
 */
import { useEffect, useMemo, useState } from "react";
import type { Pool } from "@prime/draft";
import type { LeagueSave } from "../game/model.js";
import { analyze, races } from "../game/analytics.js";
import { whole } from "../game/format.js";
import { awards, playoffMvp, type Award } from "../game/stats.js";
import { Pennant } from "./kit.js";
import { useBack } from "./back.js";
import { Trophy, trophyFor } from "./Trophy.js";
import { cardLabel } from "../game/rules.js";
import { runBy } from "../game/skippers.js";
import { useGame } from "../App.js";
import { mineIds } from "../online/merge.js";

const seenKey = (save: LeagueSave, what: string) => `pl-seen:${save.id}:${save.seasonNo ?? 1}:${what}`;
export function seen(save: LeagueSave, what: string): boolean {
  try { return localStorage.getItem(seenKey(save, what)) === "1"; } catch { return true; }
}
function markSeen(save: LeagueSave, what: string) { try { localStorage.setItem(seenKey(save, what), "1"); } catch { /* ignore */ } }

function Stage({ children, onClose, label }: { children: React.ReactNode; onClose: () => void; label: string }) {
  useBack(onClose);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose]);
  return <div className="stage-x" role="dialog" aria-modal="true" aria-label={label}><div className="stage-in">{children}</div></div>;
}

/** An award with a winner at every position (D-205), one row each; your own players stand out. */
export function AwardList({ save, list }: { save: LeagueSave; list: NonNullable<Award["list"]> }) {
  const g = useGame();
  const mine = mineIds(save, g.account?.id), own = new Set(save.clubs.filter((c) => mine.has(c.id)).map((c) => c.name));
  return (
    <ol className="award-list">
      {list.map(([pos, who, club]) => <li key={pos} className={own.has(club) ? "own" : ""}><span className="px">{pos}</span><span><b>{who}</b> <small>{club}</small></span></li>)}
    </ol>
  );
}

/** Awards Night: one award at a time, with the ballot behind it. */
export function AwardsNight({ save, pool, onClose }: { save: LeagueSave; pool: Pool; onClose: () => void }) {
  const list = useMemo<Award[]>(() => awards(save, pool), [save, pool]);
  const ballots = useMemo(() => {
    if (!save.season?.games.length) return new Map<string, { who: string; score: string; team?: string }[]>();
    const a = analyze(save, save.season, pool);
    const name = (id: string) => { const c = pool.byId.get(id.slice(0, id.lastIndexOf("@"))); return c ? `${cardLabel(c)}` : id; };
    return new Map(races(a, 3).map((r) => [r.title, r.rows.slice(1).map((x) => ({ who: name(x.id), score: x.scoreLabel, team: x.team }))]));
  }, [save, pool]);
  const [i, setI] = useState(0);
  const close = () => { markSeen(save, "awards"); onClose(); };
  if (!list.length) return null;
  const a = list[Math.min(i, list.length - 1)]!;
  const club = save.clubs.find((c) => c.name === a.club);
  const others = ballots.get(a.title) ?? [];
  return (
    <Stage onClose={close} label="Awards night">
      <div className="cer-top"><span className="px">Awards night · Season {save.seasonNo ?? 1}</span><button className="btn small" onClick={close}>Close</button></div>
      <div className="cer-card" key={a.title}>
        <div className="cer-trophy"><Trophy kind={trophyFor(a.title)} size={112} /></div>
        <div className="px cer-award">{a.title}</div>
        {a.list ? <AwardList save={save} list={a.list} /> : <div className="cer-name">{a.who}</div>}
        {a.club && <div className="cer-club">{club && <Pennant color={club.color} abbr={club.abbr} logo={club.logo} />}{a.club}</div>}
        {a.line && <div className="cer-line">{whole(a.line)}</div>}
        <p className="cer-why">{whole(a.why)}</p>
        {others.length > 0 && (
          <div className="cer-ballot">
            <span className="px">Also on the ballot</span>
            {others.map((o, k) => <div key={k}><Trophy kind={trophyFor(a.title)} size={20} silver /> <span>{o.who}<br /><span className="muted small">{o.score}{o.team ? ` · ${o.team}` : ""}</span></span></div>)}
          </div>
        )}
      </div>
      <div className="cer-nav">
        <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
        <span className="px">{i + 1} of {list.length}</span>
        {i < list.length - 1 ? <button className="btn go" onClick={() => setI(i + 1)}>Next award</button> : <button className="btn go" onClick={close}>{save.phase === "post" ? "On to the playoffs" : "Done"}</button>}
      </div>
    </Stage>
  );
}

/** The title: the cup, confetti, the champions and the playoffs' MVP. */
export function Champions({ save, pool, onClose }: { save: LeagueSave; pool: Pool; onClose: () => void }) {
  const post = save.post;
  const champ = post?.champion !== undefined ? save.clubs[post.champion] : undefined;
  const mvp = useMemo(() => playoffMvp(save, pool), [save, pool]);
  const close = () => { markSeen(save, "title"); onClose(); };
  if (!post || !champ) return null;
  const last = post.series.filter((s) => s.winner !== undefined).at(-1);
  const loser = last ? save.clubs[last.winner === last.a ? last.b : last.a] : undefined;
  const wins = last ? [Math.max(last.winsA, last.winsB), Math.min(last.winsA, last.winsB)] : null;
  const st = save.season?.standings.find((x) => x.club === champ.id);
  const titles = (save.history ?? []).filter((h) => h.champion === champ.id).length + 1;
  return (
    <Stage onClose={close} label={`${champ.name} are champions`}>
      <div className="confetti" aria-hidden="true">{Array.from({ length: 36 }, (_, k) => <i key={k} style={{ left: `${(k * 37) % 100}%`, animationDelay: `${(k % 9) * 0.35}s`, animationDuration: `${3 + (k % 5) * 0.6}s` }} />)}</div>
      <div className="cer-top"><span className="px">Season {save.seasonNo ?? 1} · {save.name}</span><button className="btn small" onClick={close}>Close</button></div>
      <div className="cer-card champ">
        <div className="cer-trophy"><Trophy kind="cup" size={144} label="The championship cup" /></div>
        <div className="px cer-award">World champions</div>
        <div className="cer-club big"><Pennant color={champ.color} abbr={champ.abbr} logo={champ.logo} /></div>
        <div className="cer-name">{champ.name}</div>
        <div className="cer-line">{runBy(save, champ, pool)}{st ? ` · ${st.w}-${st.l} in the regular season` : ""}{titles > 1 ? ` · title number ${titles}` : " · the club's first title"}</div>
        {last && loser && wins && <p className="cer-why">Beat the {loser.name} {wins[0]} games to {wins[1]} in the final.</p>}
        {mvp && (
          <div className="cer-ballot">
            <span className="px">Playoffs MVP</span>
            <div><Trophy kind="star" size={24} /> <b>{mvp.who}</b></div>
            <div className="muted small">{mvp.line}</div>
          </div>
        )}
      </div>
      <div className="cer-nav"><span /><button className="btn go" onClick={close}>Raise the flag</button></div>
    </Stage>
  );
}
