/** A box score: line score on the scoreboard, then batting and pitching lines. */
import type { BatLine, PitLine, TeamBox } from "@prime/engine";
import { nicknameOf } from "@prime/league";
import type { LeagueSave } from "../game/model.js";
import type { StoredGame } from "../game/league.js";
import { isStarKey, starGame, starPark, withStars } from "../game/allstar.js";
import { gameStar } from "../game/boxes.js";
import { whole } from "../game/format.js";
import { fmtIp } from "../game/stats.js";
import { lastSeasonPct, seasonGate } from "../game/gate.js";
import { parkName } from "../game/parks.js";
import { placeLabel } from "../game/place.js";
import { BigPlays, WinProb } from "./WinProb.js";
import type { GameSummary } from "@prime/season";
import { Pennant } from "./kit.js";

export function LineScore({ box, save }: { box: StoredGame["box"]; save: LeagueSave }) {
  const n = Math.max(9, box.innings);
  const name = (id: string) => save.clubs.find((c) => c.id === id)?.abbr ?? id;
  const num = (v: number) => (Number.isFinite(v) ? v : "–");
  const row = (t: TeamBox) => (
    <tr>
      <td className="team">{name(t.id)}</td>
      {Array.from({ length: n }, (_, i) => { const v = t.lineScore[i]; return <td key={i}>{v != null && Number.isFinite(v) ? v : !t.lineScore.length ? "–" : i < box.innings ? "x" : ""}</td>; })}
      <td style={{ borderLeftWidth: 2 }}>{t.runs}</td><td>{num(t.hits)}</td><td>{num(t.errors)}</td>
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

/** Each club's record after this game, from the season's results. */
function recordsAfter(games: GameSummary[] | undefined, upto: number): Map<string, string> {
  const wl = new Map<string, [number, number]>();
  for (const g of (games ?? []).slice(0, upto + 1)) {
    const hw = g.homeRuns > g.awayRuns;
    for (const [id, won] of [[g.home, hw], [g.away, !hw]] as const) { const r = wl.get(id) ?? [0, 0]; r[won ? 0 : 1]++; wl.set(id, r); }
  }
  return new Map([...wl].map(([k, [w, l]]) => [k, `${w}-${l}`]));
}

/** The classic notes under a box score: "2B: Honus Wagner 1908, Tris Speaker 1912 (2)." */
function notes(t: TeamBox, name: (id: string) => string): [string, string][] {
  const list = (pick: (b: BatLine) => number) => t.batting.filter((b) => pick(b) > 0).map((b) => `${name(b.id)}${pick(b) > 1 ? ` (${pick(b)})` : ""}`).join(", ");
  const rows: [string, string][] = [["2B", list((b) => b["2B"])], ["3B", list((b) => b["3B"])], ["HR", list((b) => b.HR)], ["RBI", list((b) => b.RBI)], ["SB", list((b) => b.SB)], ["CS", list((b) => b.CS)], ["SF", list((b) => b.SF)], ["SH", list((b) => b.SH)], ["GIDP", list((b) => b.GIDP)], ["HBP", list((b) => b.HBP)], ["Reached on error", list((b) => b.ROE)]];
  return rows.filter(([, v]) => v);
}

export function BoxScore({ game, save: league, name, onWatch, kind = "Playoffs", chart = true }: { game: StoredGame; save: LeagueSave; name: (id: string) => string; onWatch?: () => void; /** What a game outside the season is called. */ kind?: string; /** Off under a live game, whose page already shows the win probability. */ chart?: boolean }) {
  const { box } = game;
  // The All-Star Game (D-206): its two sides aren't clubs in the standings, and everyone comes with the club he's from.
  const stars = isStarKey(game.key) ? starGame(league) : undefined, save = stars ? withStars(league) : league;
  const from = (id: string) => (stars ? nicknameOf(league.clubs.find((c) => id.endsWith(`@${c.id}`))?.name ?? "") : undefined);
  const club = (id: string) => save.clubs.find((c) => c.id === id)!;
  // The crowd (D-131): from the season's games up to this one.
  const m = /:(r|p):(\d+)$/.exec(game.key);
  const games = m ? (m[1] === "r" ? save.season?.games : save.post?.state.games) : undefined;
  const idx = m ? Number(m[2]) : -1;
  const gate = m && games && games[idx] ? seasonGate(save, games.slice(0, idx + 1), { post: m[1] === "p", lastPct: lastSeasonPct(save) }).at(-1) : undefined;
  const recs = m?.[1] === "r" ? recordsAfter(games, idx) : new Map<string, string>();
  const away = club(box.away.id), home = club(box.home.id);
  const homeWon = box.home.runs > box.away.runs;
  const star = stars?.mvp ?? gameStar(box);
  const final = box.innings !== 9 ? `Final/${box.innings}` : "Final";
  const side = (c: typeof away, t: TeamBox, won: boolean) => (
    <div className={`bx-side${won ? " won" : ""}`}>
      <Pennant color={c.color} abbr={c.abbr} logo={c.logo} />
      <div><b>{c.name}</b>{recs.get(c.id) && <small>{recs.get(c.id)}</small>}</div>
      <span className="bx-r">{t.runs}</span>
    </div>
  );
  return (
    <div className="stack">
      <div className="board bx-head">
        <div className="px">{final}{stars ? ` · All-Star Game · Day ${game.summary.day + 1}` : m?.[1] === "p" ? ` · ${kind}` : games?.[idx] ? ` · Day ${games[idx]!.day + 1}` : ""}</div>
        {side(away, box.away, !homeWon)}
        {side(home, box.home, homeWon)}
        {gate && <div className="muted small">{parkName(home.park)}{home.home ? `, ${placeLabel(home.home)}` : ""} · Attendance {gate.att.toLocaleString("en-US")}{gate.sellout ? " (sellout)" : ""}</div>}
        {stars && <div className="muted small">At {starPark(league, stars)}</div>}
      </div>
      <LineScore box={box} save={save} />
      <div className="bx-dec">
        {box.winningPitcher && <span><b>W</b> {name(box.winningPitcher)}</span>}
        {box.losingPitcher && <span><b>L</b> {name(box.losingPitcher)}</span>}
        {box.savePitcher && <span><b>SV</b> {name(box.savePitcher)}</span>}
      </div>
      {onWatch && !!game.pbp?.length && <button className="btn go" style={{ alignSelf: "flex-start" }} onClick={onWatch}>Watch this game</button>}
      {star && <div className="bx-star"><span className="px">{stars ? "Most valuable player" : "Star of the game"}</span><b>{name(star.id)}</b><span>{from(star.id) ? `of the ${from(star.id)}: ` : ""}{whole(star.line)}</span></div>}
      {game.pbp && <div className="bx-flow">{chart && <WinProb pbp={game.pbp} away={away} home={home} />}<BigPlays pbp={game.pbp} name={name} away={away} home={home} /></div>}
      {!game.pbp && <p className="help" style={{ margin: 0 }}>{save.online ? "Play-by-play and the win-probability chart are kept for the last two weeks or so of managers' games, and for the playoffs." : "Play-by-play and the win-probability chart are kept for your own club's games and the playoffs."}</p>}
      {[box.away, box.home].map((t) => {
        const ns = notes(t, name);
        return (
          <div key={t.id} className="stack bx-team">
            <h3><Pennant color={club(t.id).color} abbr={club(t.id).abbr} logo={club(t.id).logo} /> {club(t.id).name}</h3>
            <div className="scroll"><Batting rows={t.batting} name={name} from={from} /></div>
            {ns.length > 0 && <p className="bx-notes">{ns.map(([k, v]) => <span key={k}><b>{k}:</b> {v}. </span>)}</p>}
            <div className="scroll"><Pitching rows={t.pitching} name={name} from={from} /></div>
          </div>
        );
      })}
    </div>
  );
}

const wpa = (v?: number) => (v === undefined ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}`);

const SPOT = ["", "P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];
/** How a box score has always said where a man played: "SS", "PH", or "PH-LF" for one who stayed in. */
const spotOf = (b: BatLine) => [b.sub === "DEF" ? (b.pos ? null : "DEF") : b.sub, b.pos ? SPOT[b.pos] : null].filter(Boolean).join("-");
/** The batting order, a substitute under the man he came in for, and no reliever who never came to bat (D-200). */
export function battingRows(rows: BatLine[]): BatLine[] {
  const seen = new Set<number>();
  return rows.filter((b) => {
    const first = b.slot !== undefined && !seen.has(b.slot);
    if (first) seen.add(b.slot!);
    return first || b.sub || b.PA > 0 || b.R > 0 || b.SB + b.CS > 0;
  }).sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99));
}

const BAT = ["AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "SO", "SB"] as const;
/** The notes under the table name who hit these, so a phone leaves the columns out. */
const NOTED = new Set<string>(["2B", "3B", "SB"]);

function Batting({ rows: all, name, from }: { rows: BatLine[]; name: (id: string) => string; from: (id: string) => string | undefined }) {
  const rows = battingRows(all), w = rows.some((r) => r.wpa !== undefined);
  return (
    <table className="t bx-bat">
      <thead><tr><th className="l">Batting</th>{BAT.map((k) => <th key={k} className={NOTED.has(k) ? "noted" : undefined}>{k}</th>)}{w && <th title="Win probability added">WPA</th>}</tr></thead>
      <tbody>{rows.map((b) => (
        <tr key={b.id} className={b.sub ? "sub" : ""}>
          <td className="name"><small className="bx-spot">{spotOf(b)}</small>{name(b.id)}{from(b.id) && <small className="bx-from">{from(b.id)}</small>}</td>
          {BAT.map((k) => <td key={k} className={NOTED.has(k) ? "noted" : undefined}>{b[k]}</td>)}
          {w && <td>{wpa(b.wpa)}</td>}
        </tr>
      ))}</tbody>
      <tfoot><tr><td className="name">Totals</td>{BAT.map((k) => <td key={k} className={NOTED.has(k) ? "noted" : undefined}>{rows.reduce((t, b) => t + b[k], 0)}</td>)}{w && <td />}</tr></tfoot>
    </table>
  );
}

function Pitching({ rows, name, from }: { rows: PitLine[]; name: (id: string) => string; from: (id: string) => string | undefined }) {
  const w = rows.some((r) => r.wpa !== undefined);
  return (
    <table className="t">
      <thead><tr><th className="l">Pitching</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>SO</th><th>HR</th><th>PC</th>{w && <th title="Win probability added">WPA</th>}</tr></thead>
      <tbody>{rows.map((p) => <tr key={p.id}><td className="name">{name(p.id)}{p.W ? " (W)" : p.L ? " (L)" : p.SV ? " (S)" : ""}{from(p.id) && <small className="bx-from">{from(p.id)}</small>}</td><td>{fmtIp(p.outs)}</td><td>{p.H}</td><td>{p.R}</td><td>{p.ER}</td><td>{p.BB}</td><td>{p.SO}</td><td>{p.HR}</td><td>{p.pitches}</td>{w && <td>{wpa(p.wpa)}</td>}</tr>)}</tbody>
      <tfoot><tr><td className="name">Totals</td><td>{fmtIp(rows.reduce((t, p) => t + p.outs, 0))}</td>{(["H", "R", "ER", "BB", "SO", "HR", "pitches"] as const).map((k) => <td key={k}>{rows.reduce((t, p) => t + p[k], 0)}</td>)}{w && <td />}</tr></tfoot>
    </table>
  );
}
