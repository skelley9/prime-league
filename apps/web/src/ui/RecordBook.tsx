/**
 * The league's record book (D-101): champions by season, each club's
 * all-time line, single-season records and every archived season's final
 * table, awards and leaders.
 */
import { useMemo } from "react";
import { recordBook, RECORD_STATS, type SeasonRecord } from "../game/history.js";
import type { LeagueSave } from "../game/model.js";
import { Pennant } from "./kit.js";
import { ballot, HALL_BAR } from "../game/hall.js";
import { RecapButton } from "./Recap.js";

const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, "") : "–");

export function RecordBook({ save, current }: { save: LeagueSave; current?: SeasonRecord }) {
  const book = useMemo(() => recordBook(save, current), [save, current]);
  if (!book.seasons.length) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ fontSize: 24 }}>The record book is empty</h2>
        <p className="help">When a season ends, its champion, final table, awards and leaders are written here, and every season after adds to the league's records. Finish season {save.seasonNo ?? 1} to start the book.</p>
      </div>
    );
  }
  const club = (id: string | undefined, rec: SeasonRecord) => rec.standings.find((s) => s.club === id);
  const award = (rec: SeasonRecord, title: string) => rec.awards.find((a) => a.title === title);
  const fmtOf = (stat: string) => RECORD_STATS.find((s) => s.stat === stat)!.fmt;

  const hall = save.settings.social.hallOfFame;
  const near = hall ? ballot(save, book.seasons) : [];

  return (
    <div className="stack book" style={{ marginTop: 12 }}>
      {hall && (
        <section>
          <h2 style={{ fontSize: 24 }}>Hall of Fame</h2>
          <p className="help">Careers in this league, with one club. A player goes in after {HALL_BAR.seasons}+ seasons and {HALL_BAR.war} WAR (scaled to 162 games), or {HALL_BAR.warWithAward} WAR with an MVP or Cy Young. A manager goes in with {HALL_BAR.titles} championships, or {HALL_BAR.longSeasons} seasons at .{String(HALL_BAR.longPct * 1000)}. Inductions happen when the next season starts.</p>
          {save.hall?.length ? (
            <div className="plaques">
              {[...save.hall].reverse().map((h) => (
                <article key={`${h.kind}|${h.key}`} className="plaque">
                  <div className="px">{h.kind === "manager" ? "Manager" : "Player"} · class of season {h.season}</div>
                  <h3>{h.name}</h3>
                  <div className="small"><b>{h.clubs.join(", ")}</b></div>
                  <p className="small">{h.line}</p>
                </article>
              ))}
            </div>
          ) : <p className="muted small">No one is in yet.</p>}
          {near.length > 0 && (
            <div className="scroll" style={{ marginTop: 10 }}>
              <table className="t">
                <caption className="px" style={{ textAlign: "left", padding: "4px 0" }}>On the ballot</caption>
                <thead><tr><th className="l">Player</th><th className="l">Club</th><th>Seasons</th><th>WAR</th><th>MVP</th><th>Cy</th><th className="l">Still</th></tr></thead>
                <tbody>{near.map((c) => <tr key={c.key}><td className="name">{c.name}</td><td className="txt">{save.clubs.find((x) => x.id === c.club)?.name ?? c.club}</td><td>{c.seasons}</td><td>{c.war.toFixed(1)}</td><td>{c.mvps || ""}</td><td>{c.cys || ""}</td><td className="txt">{c.need}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <section>
        <h2 style={{ fontSize: 24 }}>Champions</h2>
        <div className="scroll">
          <table className="t">
            <caption className="sr-only">Champions by season</caption>
            <thead><tr><th>Season</th><th className="l">Champion</th><th>Record</th><th className="l">Runner-up</th><th className="l">Best record</th><th className="l">MVP</th><th className="l">Cy Young</th><th>R/G</th></tr></thead>
            <tbody>
              {[...book.seasons].reverse().map((rec) => {
                const ch = club(rec.champion, rec), ru = club(rec.runnerUp, rec), pe = club(rec.pennant, rec);
                return (
                  <tr key={rec.n} className={ch?.human ? "me" : ""}>
                    <td>{rec.n}{rec === current ? "*" : ""}</td>
                    <td className="name">{ch ? <span className="row" style={{ flexWrap: "nowrap" }}><Pennant color={ch.color} abbr={ch.abbr} logo={ch.logo} />{ch.name}</span> : "–"}</td>
                    <td>{ch ? `${ch.w}-${ch.l}` : ""}</td>
                    <td className="txt">{ru?.name ?? "–"}</td>
                    <td className="txt">{pe ? `${pe.name} ${pe.w}-${pe.l}` : "–"}</td>
                    <td className="txt">{award(rec, "Most Valuable Player")?.who ?? "–"}</td>
                    <td className="txt">{award(rec, "Cy Young")?.who ?? "–"}</td>
                    <td>{rec.lg.rpg.toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {current && <p className="muted small">* This season is finished but not yet archived; it goes in for good when the next season starts.</p>}
      </section>

      <section>
        <h2 style={{ fontSize: 24 }}>All-time by club</h2>
        <div className="scroll">
          <table className="t">
            <caption className="sr-only">All-time club records</caption>
            <thead><tr><th className="l">Club</th><th>Seasons</th><th>W</th><th>L</th><th>Pct</th><th>Titles</th><th title="Best regular-season record">Best rec.</th><th>Playoffs</th><th>Most W</th></tr></thead>
            <tbody>
              {book.clubs.map((c) => (
                <tr key={c.club} className={c.human ? "me" : ""}>
                  <td className="name"><span className="row" style={{ flexWrap: "nowrap" }}><Pennant color={c.color} abbr={c.abbr} logo={c.logo} />{c.name}</span></td>
                  <td>{c.seasons}</td><td>{c.w}</td><td>{c.l}</td><td>{pct(c.w, c.l)}</td>
                  <td className={c.titles ? "srt" : ""}>{c.titles}</td><td>{c.pennants}</td><td>{c.playoffs}</td><td>{c.bestW}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: 24 }}>Single-season records</h2>
        <p className="help">The best seasons in this league's history, from its own games. Rate records need a qualified season.</p>
        <div className="recgrid">
          {book.records.map((r) => r.rows.length > 0 && (
            <div key={r.stat} className="reccard">
              <div className="px">{r.label}</div>
              <div className="recbig">{r.rows[0]!.value}</div>
              <div className="small"><b>{r.rows[0]!.who}</b> · {r.rows[0]!.club} · season {r.rows[0]!.season}</div>
              {r.rows.length > 1 && (
                <ol className="recrest" start={2}>
                  {r.rows.slice(1).map((x, i) => <li key={i}><span>{x.value}</span> {x.who} <span className="muted" title={`${x.club}, season ${x.season}`}>{x.abbr} S{x.season}</span></li>)}
                </ol>
              )}
            </div>
          ))}
        </div>
        <div className="scroll" style={{ marginTop: 12 }}>
          <table className="t">
            <caption className="sr-only">Club single-season records</caption>
            <thead><tr><th className="l">Club record</th><th className="l">Club</th><th>Season</th><th>Mark</th></tr></thead>
            <tbody>{book.teamRecords.map((r) => <tr key={r.label}><td className="txt">{r.label}</td><td className="name">{r.who}</td><td>{r.season}</td><td>{r.value}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: 24 }}>Season by season</h2>
        {[...book.seasons].reverse().map((rec) => (
          <details key={rec.n} className="card seasonrec">
            <summary><b>Season {rec.n}</b> <span className="muted">· {club(rec.champion, rec)?.name ?? "no champion"} · {rec.games.toLocaleString("en-US")} games · {new Date(rec.ended).toLocaleDateString()}</span></summary>
            <div className="hub" style={{ marginTop: 8 }}>
              <div className="scroll">
                <table className="t">
                  <thead><tr><th className="l">Club</th><th>W</th><th>L</th><th>Pct</th><th>RS</th><th>RA</th><th>Seed</th></tr></thead>
                  <tbody>{rec.standings.map((s) => <tr key={s.club} className={s.human ? "me" : ""}><td className="name">{s.name}{s.club === rec.champion ? " (champions)" : ""}</td><td>{s.w}</td><td>{s.l}</td><td>{pct(s.w, s.l)}</td><td>{s.rs}</td><td>{s.ra}</td><td>{s.seed ?? ""}</td></tr>)}</tbody>
                </table>
              </div>
              <div>
                <h3 style={{ fontSize: 18 }}>Awards</h3>
                <ul className="plain">{rec.awards.map((a) => <li key={a.title}><b>{a.title}:</b> {a.who}{a.club ? ` (${a.club})` : ""}{a.line ? ` · ${a.line}` : ""}</li>)}</ul>
                <h3 style={{ fontSize: 18, marginTop: 8 }}>Leaders</h3>
                <ul className="plain">{rec.leaders.filter((l) => l.rows.length).map((l) => <li key={l.stat}><b>{l.label}:</b> {l.rows[0]!.who} {fmtOf(l.stat)(l.rows[0]!.value)}</li>)}</ul>
                <div style={{ marginTop: 8 }}><RecapButton save={save} rec={rec} mine={save.clubs.find((c) => c.human)?.id} /></div>
              </div>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
