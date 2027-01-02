/**
 * The almanac (D-186): every past season in full, one page each. The final
 * table (by division when there were divisions), the October bracket, the
 * awards, the leaders, the season's best moments and its rivalry, and every
 * day's log.
 */
import { useMemo, useState } from "react";
import { bestOf, onThisDate } from "../game/almanac.js";
import { RECORD_STATS, type SeasonRecord } from "../game/history.js";
import type { LeagueSave } from "../game/model.js";
import { Pennant } from "./kit.js";
import { RecapButton } from "./Recap.js";
import { mineIds } from "../online/merge.js";
import { AwardList } from "./Ceremony.js";
import { lineScore } from "../game/allstar.js";
import { whole } from "../game/format.js";
import { useGame } from "../App.js";

const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, "") : "–");
const fmtOf = (stat: string) => RECORD_STATS.find((s) => s.stat === stat)?.fmt ?? String;
const ROUND = (r: number, of: number) => (r === of - 1 ? "Final" : of - r === 2 ? "Semifinals" : `Round ${r + 1}`);

export function Almanac({ save, current }: { save: LeagueSave; current?: SeasonRecord }) {
  const me = mineIds(save, useGame().account?.id);
  const seasons = useMemo(() => [...(save.history ?? []), ...(current ? [current] : [])], [save.history, current]);
  const [n, setN] = useState(seasons.at(-1)?.n ?? 1);
  const rec = seasons.find((r) => r.n === n) ?? seasons.at(-1);
  if (!rec) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ fontSize: 24 }}>The almanac is empty</h2>
        <p className="help">Every finished season gets a page here: the final table, October, the awards, the leaders, the best games and the feats, day by day. Finish season {save.seasonNo ?? 1} to write the first one.</p>
      </div>
    );
  }
  const club = (id: string | undefined) => rec.standings.find((s) => s.club === id);
  const champ = club(rec.champion), runner = club(rec.runnerUp), pennant = club(rec.pennant);
  const divs = rec.divs ? [...new Set(Object.values(rec.divs))] : [];
  const groups = divs.length > 1 ? divs.map((d) => ({ name: d, rows: rec.standings.filter((s) => rec.divs![s.club] === d) })) : [{ name: "", rows: rec.standings }];
  const rounds = Math.max(0, ...(rec.meetings ?? []).map((m) => m.round + 1));
  // The rivalry of the year: the pair with the most close games, then the most games.
  const feud = Object.entries(rec.h2h ?? {}).map(([k, v]) => ({ ids: k.split("|") as [string, string], v })).sort((a, b) => b.v[2] - a.v[2] || b.v[0] + b.v[1] - (a.v[0] + a.v[1]))[0];
  const moments = bestOf(rec, 10);
  const days = rec.days ?? [];

  return (
    <div className="stack almanac" style={{ marginTop: 12 }}>
      {seasons.length > 1 && <div className="seg almanac-years" role="group" aria-label="Season">
        {seasons.map((r) => <button key={r.n} aria-pressed={r.n === rec.n} onClick={() => setN(r.n)}>Season {r.n}{r === current ? "*" : ""}</button>)}
      </div>}

      <section className="board almanac-head">
        <div className="px">Season {rec.n} · {rec.games.toLocaleString("en-US")} games · {new Date(rec.ended).toLocaleDateString()}</div>
        {champ ? (
          <div className="row" style={{ gap: 12, flexWrap: "nowrap", marginTop: 6 }}>
            <Pennant color={champ.color} abbr={champ.abbr} logo={champ.logo} />
            <div>
              <div className="almanac-champ">{champ.name}</div>
              <div className="muted">
                {champ.manager} · {champ.w}-{champ.l}
                {rec.final && runner ? ` · beat the ${runner.name} ${Math.max(rec.final.winsA, rec.final.winsB)}-${Math.min(rec.final.winsA, rec.final.winsB)} in the final` : ""}
              </div>
            </div>
          </div>
        ) : <div className="almanac-champ">No champion</div>}
        <div className="almanac-env">
          {pennant && <span><small>Best record</small>{pennant.abbr} {pennant.w}-{pennant.l}</span>}
          <span><small>Runs a game</small>{rec.lg.rpg.toFixed(2)}</span>
          <span><small>League AVG</small>{rec.lg.avg.toFixed(3).replace(/^0/, "")}</span>
          <span><small>League ERA</small>{rec.lg.era.toFixed(2)}</span>
        </div>
      </section>

      <div className="hub">
        <section>
          <h2 style={{ fontSize: 24 }}>Final table</h2>
          {groups.map((grp) => (
            <div key={grp.name} className="scroll" style={{ marginTop: 6 }}>
              <table className="t">
                {grp.name && <caption className="l" style={{ textAlign: "left", fontWeight: 700 }}>{grp.name}</caption>}
                <thead><tr><th className="l">Club</th><th>W</th><th>L</th><th>Pct</th><th>GB</th><th>RS</th><th>RA</th><th>Seed</th></tr></thead>
                <tbody>{grp.rows.map((s) => {
                  const top = grp.rows[0]!;
                  const gb = ((top.w - s.w) + (s.l - top.l)) / 2;
                  return <tr key={s.club} className={me.has(s.club) ? "me" : ""}><td className="name">{s.name}{s.club === rec.champion ? <span className="tag" style={{ marginLeft: 6 }}>Champions</span> : null}</td><td>{s.w}</td><td>{s.l}</td><td>{pct(s.w, s.l)}</td><td>{gb ? gb.toFixed(1).replace(/\.0$/, "") : "–"}</td><td>{s.rs}</td><td>{s.ra}</td><td>{s.seed ?? ""}</td></tr>;
                })}</tbody>
              </table>
            </div>
          ))}
        </section>

        <section>
          {rounds > 0 && <>
            <h2 style={{ fontSize: 24 }}>October</h2>
            <ul className="plain almanac-bracket">
              {[...(rec.meetings ?? [])].sort((a, b) => b.round - a.round).map((m) => {
                const w = club(m.winner), l = club(m.winner === m.a ? m.b : m.a);
                return <li key={`${m.round}-${m.a}-${m.b}`}><small>{ROUND(m.round, rounds)}</small> <b>{w?.name ?? m.winner}</b> over {l?.name ?? "?"}, {Math.max(m.winsA, m.winsB)}-{Math.min(m.winsA, m.winsB)}</li>;
              })}
            </ul>
          </>}
          <h2 style={{ fontSize: 24, marginTop: rounds ? 10 : 0 }}>Awards</h2>
          <ul className="plain">{rec.awards.map((a) => <li key={a.title}><b>{a.title}:</b> {a.list ? <AwardList save={save} list={a.list} /> : <>{a.who}{a.club ? ` (${a.club})` : ""}{a.line ? ` · ${a.line}` : ""}</>}</li>)}</ul>
          {rec.star && <>
            <h2 style={{ fontSize: 24, marginTop: 10 }}>The All-Star Game</h2>
            <p>
              <b>{lineScore(rec.star)}.</b>{club(rec.star.host) && <> In the home of the {club(rec.star.host)!.name}.</>}
              {rec.star.mvp && <> MVP: {rec.star.mvp.who}{club(rec.star.mvp.club) ? ` of the ${club(rec.star.mvp.club)!.name}` : ""}, {whole(rec.star.mvp.line)}.</>}
            </p>
            {[...me].map((id) => ({ id, went: rec.star!.men.filter((x) => x[1] === id).map((x) => x[0]) })).filter((x) => x.went.length).map((x) => <p key={x.id} className="help">From the {club(x.id)?.name ?? "club"}: {x.went.join(", ")}.</p>)}
          </>}
          {feud && feud.v[0] + feud.v[1] > 0 && <>
            <h2 style={{ fontSize: 24, marginTop: 10 }}>Rivalry of the year</h2>
            <p>{club(feud.ids[0])?.name ?? feud.ids[0]} {feud.v[0]}, {club(feud.ids[1])?.name ?? feud.ids[1]} {feud.v[1]}{feud.v[2] ? `, ${feud.v[2]} of them close` : ""}.</p>
          </>}
        </section>
      </div>

      <section>
        <h2 style={{ fontSize: 24 }}>Leaders</h2>
        <div className="almanac-leaders">
          {rec.leaders.filter((l) => l.rows.length).map((l) => (
            <div key={l.stat} className="card flat">
              <div className="px small">{l.label}</div>
              <ol>{l.rows.slice(0, 3).map((r, k) => <li key={k}><span>{r.who}</span><b>{fmtOf(l.stat)(r.value)}</b></li>)}</ol>
            </div>
          ))}
        </div>
      </section>

      {moments.length > 0 && (
        <section>
          <h2 style={{ fontSize: 24 }}>The year in moments</h2>
          <ul className="plain almanac-days">{moments.map((x, k) => <li key={k} className={x.k}><small>{x.k === "post" ? "October" : `Day ${x.d + 1}`}</small>{x.t}</li>)}</ul>
        </section>
      )}
      {days.length > 0 && (
        <details className="explain">
          <summary>Every day of season {rec.n} ({days.length} entries)</summary>
          <ul className="plain almanac-days">{days.map((x, k) => <li key={k} className={x.k}><small>{x.k === "post" ? "October" : `Day ${x.d + 1}`}</small>{x.t}</li>)}</ul>
        </details>
      )}
      {!days.length && <p className="muted small">Seasons played before the almanac (D-186) have no day-by-day log.</p>}
      <div><RecapButton save={save} rec={rec} mine={[...me][0]} /></div>
      {rec === current && <p className="muted small">{seasons.length > 1 ? "* " : ""}This season is finished but not yet archived; it goes in for good when the next season starts.</p>}
    </div>
  );
}

/** "On this date in your league" (D-186): the same day of the schedule in a past season. */
export function OnThisDate({ save, day }: { save: LeagueSave; day?: number }) {
  const x = onThisDate(save, day);
  if (!x) return null;
  return (
    <p className="otd">
      <span className="px">{x.day === 0 ? "On Opening Day" : "On this date"}, season {x.season}</span>
      {whole(x.text)}
    </p>
  );
}
