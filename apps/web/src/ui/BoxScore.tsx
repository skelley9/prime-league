/** A box score: line score on the scoreboard, then batting and pitching lines. */
import type { BatLine, PitLine, TeamBox } from "@prime/engine";
import type { LeagueSave } from "../game/model.js";
import type { StoredGame } from "../game/league.js";
import { fmtIp } from "../game/stats.js";
import { lastSeasonPct, seasonGate } from "../game/gate.js";
import { parkName } from "../game/parks.js";
import { placeLabel } from "../game/place.js";
import { BigPlays, WinProb } from "./WinProb.js";

export function LineScore({ box, save }: { box: StoredGame["box"]; save: LeagueSave }) {
  const n = Math.max(9, box.innings);
  const name = (id: string) => save.clubs.find((c) => c.id === id)?.abbr ?? id;
  const row = (t: TeamBox) => (
    <tr>
      <td className="team">{name(t.id)}</td>
      {Array.from({ length: n }, (_, i) => { const v = t.lineScore[i]; return <td key={i}>{v != null && Number.isFinite(v) ? v : i < box.innings ? "x" : ""}</td>; })}
      <td style={{ borderLeftWidth: 2 }}>{t.runs}</td><td>{t.hits}</td><td>{t.errors}</td>
    </tr>
  );
  return (
    <div className="board scroll" style={{ padding: "8px 10px" }}>
      <table className="linescore">
        <thead><tr><th />{Array.from({ length: n }, (_, i) => <th key={i}>{i + 1}</th>)}<th>R</th><th>H</th><th>E</th></tr></thead>
        <tbody>{row(box.away)}{row(box.home)}</tbody>
      </table>
    </div>
  );
}

export function BoxScore({ game, save, name }: { game: StoredGame; save: LeagueSave; name: (id: string) => string }) {
  const { box } = game;
  const club = (id: string) => save.clubs.find((c) => c.id === id)!;
  const dec = (id: string | null, tag: string) => (id ? <span key={tag}><b>{tag}</b> {name(id)} </span> : null);
  // The crowd (D-131): from the season's games up to this one.
  const m = /:(r|p):(\d+)$/.exec(game.key);
  const games = m ? (m[1] === "r" ? save.season?.games : save.post?.state.games) : undefined;
  const gate = m && games && games[Number(m[2])] ? seasonGate(save, games.slice(0, Number(m[2]) + 1), { post: m[1] === "p", lastPct: lastSeasonPct(save) }).at(-1) : undefined;
  const home = club(box.home.id);
  return (
    <div className="stack">
      <LineScore box={box} save={save} />
      {game.pbp && <WinProb pbp={game.pbp} away={club(box.away.id)} home={home} />}
      {game.pbp && <BigPlays pbp={game.pbp} name={name} away={club(box.away.id)} home={home} />}
      <p className="small" style={{ margin: 0 }}>{dec(box.winningPitcher, "W")}{dec(box.losingPitcher, "L")}{dec(box.savePitcher, "SV")}</p>
      {gate && <p className="small muted" style={{ margin: 0 }}>At {parkName(home.park)}{home.home ? `, ${placeLabel(home.home)}` : ""} · Att: {gate.att.toLocaleString("en-US")}{gate.sellout ? " (sellout)" : ""}</p>}
      {[box.away, box.home].map((t) => (
        <div key={t.id} className="stack">
          <h3>{club(t.id).name}</h3>
          <div className="scroll"><Batting rows={t.batting} name={name} /></div>
          <div className="scroll"><Pitching rows={t.pitching} name={name} /></div>
        </div>
      ))}
    </div>
  );
}

const wpa = (v?: number) => (v === undefined ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}`);

function Batting({ rows, name }: { rows: BatLine[]; name: (id: string) => string }) {
  const w = rows.some((r) => r.wpa !== undefined);
  return (
    <table className="t">
      <thead><tr><th className="l">Batting</th><th>AB</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>RBI</th><th>BB</th><th>SO</th><th>SB</th>{w && <th title="Win probability added">WPA</th>}</tr></thead>
      <tbody>{rows.map((b) => <tr key={b.id}><td className="name">{name(b.id)}</td><td>{b.AB}</td><td>{b.R}</td><td>{b.H}</td><td>{b["2B"]}</td><td>{b["3B"]}</td><td>{b.HR}</td><td>{b.RBI}</td><td>{b.BB}</td><td>{b.SO}</td><td>{b.SB}</td>{w && <td>{wpa(b.wpa)}</td>}</tr>)}</tbody>
    </table>
  );
}

function Pitching({ rows, name }: { rows: PitLine[]; name: (id: string) => string }) {
  const w = rows.some((r) => r.wpa !== undefined);
  return (
    <table className="t">
      <thead><tr><th className="l">Pitching</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>SO</th><th>HR</th><th>PC</th>{w && <th title="Win probability added">WPA</th>}</tr></thead>
      <tbody>{rows.map((p) => <tr key={p.id}><td className="name">{name(p.id)}{p.W ? " (W)" : p.L ? " (L)" : p.SV ? " (S)" : ""}</td><td>{fmtIp(p.outs)}</td><td>{p.H}</td><td>{p.R}</td><td>{p.ER}</td><td>{p.BB}</td><td>{p.SO}</td><td>{p.HR}</td><td>{p.pitches}</td>{w && <td>{wpa(p.wpa)}</td>}</tr>)}</tbody>
    </table>
  );
}
