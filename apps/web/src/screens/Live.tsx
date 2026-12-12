/**
 * Watch your club's next game play by play: the day is simmed, then your game
 * is replayed from its play-by-play in the home club's park (D-107), with the
 * ball flying, bouncing and rolling, the runners on, and the scoreboard.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { PbpEvent } from "@prime/engine";
import { useGame } from "../App.js";
import { nameOf, simPostDay, simulate, type StoredGame } from "../game/league.js";
import { cardIdOf } from "@prime/season";
import { PENNANTS } from "../game/model.js";
import { parkSpecOf } from "../game/parks.js";
import { runs } from "../online/merge.js";
import { LiveField } from "../ui/LiveField.js";
import { windWords } from "@prime/parks";
import { BoxScore } from "../ui/BoxScore.js";
import { Seg } from "../ui/kit.js";

const SAY: Record<string, string> = {
  K: "strikes out", BB: "walks", IBB: "is walked intentionally", HBP: "is hit by a pitch", "1B": "singles", "2B": "doubles", "3B": "triples", HR: "homers!",
  "OUT:GB": "grounds out", "OUT:FB": "flies out", "OUT:LD": "lines out", "OUT:PU": "pops up", DP: "grounds into a double play", ROE: "reaches on an error",
  SH: "lays down a sacrifice bunt", SF: "hits a sacrifice fly", FC: "reaches on a fielder's choice", WP: "Wild pitch", PB: "Passed ball", BK: "Balk",
};
function say(e: PbpEvent, name: (id: string) => string): string {
  if (e.event.startsWith("SUB:")) return `Pitching change: ${name(e.pitcher)} comes in.`;
  if (e.event.startsWith("SB")) return `${name(e.batter)} steals ${e.event === "SB2" ? "second" : e.event === "SB3" ? "third" : "home"}.`;
  if (e.event.startsWith("CS")) return `${name(e.batter)} is caught stealing.`;
  if (e.event === "WP" || e.event === "PB" || e.event === "BK") return `${SAY[e.event]}.${e.runs ? ` ${e.runs} scores.` : ""}`;
  const verb = SAY[e.event] ?? (e.event.startsWith("OUT") ? "is out" : e.event.toLowerCase());
  return `${name(e.batter)} ${verb}${e.runs ? ` (${e.runs} run${e.runs > 1 ? "s" : ""} score${e.runs > 1 ? "" : "s"})` : ""}.`;
}

export function Live() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const name = useMemo(() => nameOf(pool), [pool]);
  const [game, setGame] = useState<StoredGame | null>(null);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(900);
  const [paused, setPaused] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const human = new Set(save.clubs.filter((c) => runs(save, c, g.account?.id)).map((c) => c.id));
    const r = save.phase === "post" ? simPostDay(save, pool, data) : simulate(save, pool, data, 1);
    const mine = r.games.find((x) => human.has(x.summary.away) || human.has(x.summary.home)) ?? r.games[0];
    g.commit(r.save, r.games);
    if (mine) setGame(mine);
  }, []);

  const pbp = game?.pbp ?? [];
  const hand = useMemo(() => (id: string) => pool.byId.get(cardIdOf(id))?.bats, [pool]);
  const homeClub = game ? save.clubs.find((c) => c.id === game.summary.home) : undefined;
  const spec = useMemo(() => (homeClub ? parkSpecOf(homeClub.park, data.parks) : null), [homeClub?.park, data.parks]); // eslint-disable-line react-hooks/exhaustive-deps
  const night = useMemo(() => !!game && [...game.key].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 3 !== 0, [game?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!game || paused || at >= pbp.length) return;
    const t = setTimeout(() => setAt((x) => x + 1), speed);
    return () => clearTimeout(t);
  }, [game, at, paused, speed, pbp.length]);

  if (save.phase !== "season" && save.phase !== "post") return <div className="wrap section"><h1>Live</h1><p className="muted">No games to watch right now.</p></div>;
  if (!game) return <div className="wrap section"><h1>Live</h1><p className="muted">Playing today's games…</p></div>;

  const shown = pbp.slice(0, at);
  const cur = pbp[Math.min(at, pbp.length - 1)];
  const done = at >= pbp.length;
  const A = save.clubs.find((c) => c.id === game.summary.away)!, H = save.clubs.find((c) => c.id === game.summary.home)!;
  const score = { away: 0, home: 0 };
  const lines: { away: number[]; home: number[] } = { away: [], home: [] };
  for (const e of shown) {
    const side = e.top ? "away" : "home";
    score[side] += e.runs;
    const arr = lines[side];
    while (arr.length < e.inning) arr.push(0);
    arr[e.inning - 1]! += e.runs;
  }
  // Base state after the last shown event is the next event's "before".
  const next = pbp[at];
  const bases = done ? 0 : next?.basesBefore ?? 0;
  const outs = done ? 3 : next?.outsBefore ?? 0;
  const inning = done ? game.box.innings : next ? next.inning : 1;
  const top = done ? false : next?.top ?? true;

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <h1 style={{ fontSize: "clamp(26px,5vw,40px)" }}>{A.name} at {H.name}</h1>
        <div className="row">
          <Seg label="Speed" value={speed} onChange={setSpeed} options={[{ value: 1600, label: "Slow" }, { value: 900, label: "Normal" }, { value: 300, label: "Fast" }]} />
          <button className="btn" onClick={() => setPaused(!paused)} disabled={done}>{paused ? "Resume" : "Pause"}</button>
          <button className="btn" onClick={() => setAt(pbp.length)} disabled={done}>Skip to the end</button>
          <button className="btn go" onClick={() => g.go("season")}>Back to the season</button>
        </div>
      </div>
      <div className="live">
        <div className="stack">
          <div className="board scroll" style={{ padding: "8px 10px" }}>
            <table className="linescore">
              <thead><tr><th />{Array.from({ length: Math.max(9, inning) }, (_, i) => <th key={i}>{i + 1}</th>)}<th>R</th></tr></thead>
              <tbody>
                {(["away", "home"] as const).map((sd) => (
                  <tr key={sd}><td className="team">{(sd === "away" ? A : H).abbr}</td>{Array.from({ length: Math.max(9, inning) }, (_, i) => <td key={i}>{lines[sd][i] ?? ""}</td>)}<td style={{ borderLeftWidth: 2 }}>{score[sd]}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lf-wrap">
            {spec && <LiveField spec={spec} night={night} play={at > 0 ? pbp[at - 1] : undefined} playKey={`${game.key}:${at}`} bases={bases} duration={Math.min(speed * 0.85, 1500)}
              hand={hand} field={PENNANTS[((top ? H : A).color) % PENNANTS.length]![0]} bat={PENNANTS[((top ? A : H).color) % PENNANTS.length]![0]} />}
            <div className="lf-hud" role="status" aria-label={`${top ? "Top" : "Bottom"} of the ${inning}, ${outs} out`}>
              <span className="vt">{top ? "▲" : "▼"} {inning}</span>
              <span className="px">Out</span>{[0, 1, 2].map((i) => <i key={i} className={i < outs ? "on" : ""} />)}
              <span className="vt">{A.abbr} {score.away} · {H.abbr} {score.home}</span>
            </div>
            <div className="lf-park-name px">{spec ? `${spec.name}${spec.roof === "dome" ? " · dome" : spec.wind.mph >= 0.5 ? ` · wind ${Math.round(spec.wind.mph)} mph ${windWords(spec.wind.toward)}` : ""}` : ""}</div>
          </div>
          {cur && !done && <p className="board" style={{ margin: 0 }}><span className="px">At bat</span><br />{name(next?.batter ?? cur.batter)} vs. {name(next?.pitcher ?? cur.pitcher)}</p>}
        </div>
        <div>
          <ol className="pbp" aria-live="polite">
            {shown.map((e, i) => {
              const newHalf = i === 0 || shown[i - 1]!.inning !== e.inning || shown[i - 1]!.top !== e.top;
              return (
                <li key={i} className={e.runs ? "run" : ""}>
                  {newHalf && <div className="px muted" style={{ fontSize: 11 }}>{e.top ? "Top" : "Bottom"} {e.inning}</div>}
                  {say(e, name)}
                </li>
              );
            })}
          </ol>
          {!pbp.length && <p className="muted">No play-by-play was kept for this game.</p>}
        </div>
      </div>
      {done && <div className="section"><h2 style={{ fontSize: 26 }}>Final</h2><BoxScore game={game} save={g.league!} name={name} /></div>}
    </div>
  );
}
