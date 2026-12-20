/**
 * Watch your club's next game play by play: the day is simmed, then your game
 * is replayed from its play-by-play in the home club's park (D-107), with the
 * ball flying, bouncing and rolling, the runners on, and the scoreboard.
 */
import { rivalryOf } from "../game/rivals.js";
import { RivalTag } from "../ui/Rivals.js";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PbpEvent } from "@prime/engine";
import { useGame } from "../App.js";
import { nameOf, nextPostGames, roundLabel, simPostDay, simulate, type StoredGame } from "../game/league.js";
import { cardIdOf } from "@prime/season";
import { PENNANTS } from "../game/model.js";
import { parkSpecOf } from "../game/parks.js";
import { commissioner, runs } from "../online/merge.js";
import { LiveField } from "../ui/LiveField.js";
import { windWords } from "@prime/parks";
import { BoxScore } from "../ui/BoxScore.js";
import { say } from "../game/pbp.js";
import { WinProb } from "../ui/WinProb.js";
import { Seg } from "../ui/kit.js";
import { Avatar } from "../ui/Avatar.js";
import type { Card } from "@prime/draft";
import { kitFromUniform, lookOf, type Kit } from "../game/avatar.js";
import { uniformOf } from "../game/identity.js";
import { basesBefore, movesOn } from "../game/runners.js";
import type { Cast, Member } from "../ui/LiveField.js";
import type { ClubSave } from "../game/model.js";

const FIELD_POS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];

/** The eight behind the pitcher: the starters from the box score, placed by the club's depth chart, then by their own position. */
function defense(club: ClubSave, starters: string[], cardOf: (id: string) => Card | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const left: string[] = [];
  for (const id of starters) {
    const cid = id.slice(0, id.indexOf("@") >= 0 ? id.indexOf("@") : undefined);
    const slot = Object.entries(club.slots).find(([k, v]) => v === cid && FIELD_POS.includes(k))?.[0];
    if (slot && !out[slot]) out[slot] = id; else left.push(id);
  }
  const rest: string[] = [];
  for (const id of left) {
    const p = cardOf(id)?.pos;
    if (p && FIELD_POS.includes(p) && !out[p]) out[p] = id; else rest.push(id);
  }
  for (const k of FIELD_POS) if (!out[k] && rest.length) out[k] = rest.shift()!;
  return out;
}

/** Ask the live screen to follow this club's game next (the bracket's "Watch" buttons). */
export const watchClub = (id: string) => { try { sessionStorage.setItem("pc.watch", id); } catch { /* private mode */ } };

export function Live() {
  // Each "watch the next game" mounts a fresh game.
  const [n, setN] = useState(0);
  return <LiveGame key={n} onNext={() => { setN((x) => x + 1); window.scrollTo(0, 0); }} />;
}

function LiveGame({ onNext }: { onNext: () => void }) {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const name = useMemo(() => nameOf(pool), [pool]);
  const [game, setGame] = useState<StoredGame | null>(null);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(900);
  const [paused, setPaused] = useState(false);
  const [series, setSeries] = useState<{ round: string; game: number; bestOf: number; a: number; b: number; winsA: number; winsB: number } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let want = "";
    try { want = sessionStorage.getItem("pc.watch") ?? ""; sessionStorage.removeItem("pc.watch"); } catch { /* private mode */ }
    const human = new Set(save.clubs.filter((c) => runs(save, c, g.account?.id)).map((c) => c.id));
    const post = save.phase === "post";
    // The playoff series this game belongs to, before the day is played.
    const before = post ? nextPostGames(save) : [];
    const r = post ? simPostDay(save, pool, data) : simulate(save, pool, data, 1);
    const has = (x: StoredGame, id: string) => x.summary.away === id || x.summary.home === id;
    const mine = (want ? r.games.find((x) => has(x, want)) : undefined) ?? r.games.find((x) => [...human].some((id) => has(x, id))) ?? r.games[0];
    g.commit(r.save, r.games);
    if (mine) {
      setGame(mine);
      const ai = save.clubs.findIndex((c) => c.id === mine.summary.away), hi = save.clubs.findIndex((c) => c.id === mine.summary.home);
      const x = before.find((b) => b.away === ai && b.home === hi);
      if (x) setSeries({ round: roundLabel(save.settings.playoffs.rounds.length, x.series.round), game: x.game, bestOf: x.series.bestOf, a: x.series.a, b: x.series.b, winsA: x.series.winsA, winsB: x.series.winsB });
    }
  }, []);

  const pbp = game?.pbp ?? [];
  // The little players (D-180).
  const onBase = useMemo(() => basesBefore(pbp), [pbp]);
  const cardOf = useMemo(() => (id: string) => pool.byId.get(cardIdOf(id)), [pool]);
  const looks = useMemo(() => new Map<string, Member["look"]>(), [game]); // eslint-disable-line react-hooks/exhaustive-deps
  const kits = useMemo(() => {
    if (!game) return null;
    const A = save.clubs.find((c) => c.id === game.summary.away)!, H = save.clubs.find((c) => c.id === game.summary.home)!;
    return { away: kitFromUniform(uniformOf(A), true), home: kitFromUniform(uniformOf(H)), A, H };
  }, [game]); // eslint-disable-line react-hooks/exhaustive-deps
  const gloves = useMemo(() => {
    if (!game || !kits) return null;
    const starters = (side: "away" | "home") => game.box[side].batting.filter((b) => b.slot !== undefined && !b.sub).map((b) => b.id);
    return { away: defense(kits.A, starters("away"), cardOf), home: defense(kits.H, starters("home"), cardOf) };
  }, [game, kits, cardOf]);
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

  // Is there another game to watch (the season or the playoffs go on, and this device may play the day)?
  const more = (save.phase === "season" || save.phase === "post") && (commissioner(save, g.account?.id) || save.phase === "season");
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

  // Who is on the field for the play on screen.
  let cast: Cast | undefined;
  if (kits && gloves && pbp.length) {
    const member = (id: string | undefined, kit: Kit, bat = false): Member | undefined => {
      if (!id) return undefined;
      const c = cardOf(id);
      if (!c) return undefined;
      let l = looks.get(id);
      if (!l) { l = lookOf(c, pool.byPerson.get(c.person)); looks.set(id, l); }
      return { look: bat && l.role !== "bat" ? { ...l, role: "bat" } : l, kit, helmet: bat && c.year >= 1956 };
    };
    const pi = at > 0 ? at - 1 : -1;
    const play = pbp[pi], up = pbp[at];
    const ref = play ?? up!;
    const fieldSide = ref.top ? "home" : "away", batSide = ref.top ? "away" : "home";
    const fk = kits[fieldSide], bk = kits[batSide];
    const fielders: Cast["fielders"] = {};
    for (const [k, id] of Object.entries(gloves[fieldSide])) fielders[k] = member(id, fk);
    fielders.P = member(ref.pitcher, fk);
    const nextUp = up && up.top === ref.top && up.inning === ref.inning ? up.batter : undefined;
    cast = {
      fielders,
      batter: play ? member(play.batter, bk, true) : undefined,
      next: member(nextUp ?? (pi < 0 ? up?.batter : undefined), bk, true),
      moves: pi >= 0 ? movesOn(pbp, onBase, pi).map((mv) => ({ ...mv, m: member(mv.id, bk, true) })) : [],
    };
  }

  const rival = rivalryOf(save, A.id, H.id);
  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div>
          {series && <div className="px live-series">{series.round} · Game {series.game} · best of {series.bestOf}</div>}
          <h1 style={{ fontSize: "clamp(26px,5vw,40px)" }}>{A.name} at {H.name}</h1>
          {series && <div className="muted small">{seriesLine(series, done ? game : null, save.clubs)}</div>}
          {rival && <div className="rvbanner"><RivalTag save={save} away={A.id} home={H.id} /> <b>{rival.name}</b> · {rival.tier ?? "Heated"} · all time {A.abbr} {rival.all.w}-{rival.all.l}{rival.now.w + rival.now.l ? ` (${rival.now.w}-${rival.now.l} this season)` : ""}</div>}
        </div>
        <div className="row live-tools">
          <Seg label="Speed" value={speed} onChange={setSpeed} options={[{ value: 1600, label: "Slow" }, { value: 900, label: "Normal" }, { value: 300, label: "Fast" }]} />
          <button className="btn" onClick={() => setPaused(!paused)} disabled={done}>{paused ? "Resume" : "Pause"}</button>
          <button className="btn" onClick={() => setAt(pbp.length)} disabled={done}>Skip to the end</button>
          {done && more && <button className="btn go" onClick={onNext}>{save.phase === "post" ? "Watch the next playoff game" : "Watch the next game"}</button>}
          <button className={`btn${done && more ? "" : " go"}`} onClick={() => g.go("season")}>{save.phase === "post" || series ? "Back to the playoffs" : "Back to the season"}</button>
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
              hand={hand} cast={cast} field={PENNANTS[((top ? H : A).color) % PENNANTS.length]![0]} bat={PENNANTS[((top ? A : H).color) % PENNANTS.length]![0]} />}
            <div className="lf-hud" role="status" aria-label={`${top ? "Top" : "Bottom"} of the ${inning}, ${outs} out`}>
              <span className="vt">{top ? "▲" : "▼"} {inning}</span>
              <span className="px">Out</span>{[0, 1, 2].map((i) => <i key={i} className={i < outs ? "on" : ""} />)}
              <span className="vt">{A.abbr} {score.away} · {H.abbr} {score.home}</span>
            </div>
            <div className="lf-park-name px">{spec ? `${spec.name}${spec.roof === "dome" ? " · dome" : spec.wind.mph >= 0.5 ? ` · wind ${Math.round(spec.wind.mph)} mph ${windWords(spec.wind.toward)}` : ""}` : ""}</div>
          </div>
          <WinProb pbp={pbp} upto={at} away={A} home={H} />
          {cur && !done && <Matchup batter={next?.batter ?? cur.batter} pitcher={next?.pitcher ?? cur.pitcher} name={name} cardOf={cardOf} kits={kits} top={top} />}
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

/** "Series tied 1-1", "Owls lead 2-1", and after the game the new count. */
function seriesLine(x: { a: number; b: number; winsA: number; winsB: number; bestOf: number }, final: StoredGame | null, clubs: { id: string; name: string }[]): string {
  let wa = x.winsA, wb = x.winsB;
  if (final && final.summary.homeRuns !== final.summary.awayRuns) {
    const w = final.summary.homeRuns > final.summary.awayRuns ? final.summary.home : final.summary.away;
    if (w === clubs[x.a]!.id) wa++; else wb++;
  }
  const need = Math.ceil(x.bestOf / 2);
  const A = clubs[x.a]!.name, B = clubs[x.b]!.name;
  if (wa >= need) return `The ${A} win the series ${wa}-${wb}.`;
  if (wb >= need) return `The ${B} win the series ${wb}-${wa}.`;
  if (wa === wb) return wa === 0 ? "The series opens." : `Series tied ${wa}-${wb}.`;
  return wa > wb ? `The ${A} lead the series ${wa}-${wb}.` : `The ${B} lead the series ${wb}-${wa}.`;
}

/** The batter and the pitcher, as their little players (D-180). */
function Matchup({ batter, pitcher, name, cardOf, kits, top }: { batter: string; pitcher: string; name: (id: string) => string; cardOf: (id: string) => Card | undefined; kits: { away: Kit; home: Kit } | null; top: boolean }) {
  const b = cardOf(batter), p = cardOf(pitcher);
  const bk = kits ? (top ? kits.away : kits.home) : undefined, pk = kits ? (top ? kits.home : kits.away) : undefined;
  const line = (c?: Card) => (!c ? "" : c.pos === "P" && c.pline ? `${c.year} · ${c.pline.era?.toFixed(2) ?? "–"} ERA, ${c.pline.so ?? 0} SO` : c.line ? `${c.year} · ${[c.line.avg, c.line.obp, c.line.slg].map((x) => (x ?? 0).toFixed(3).replace(/^0/, "")).join("/")}, ${c.line.hr ?? 0} HR` : String(c.year));
  return (
    <div className="board matchup" role="group" aria-label={`At bat: ${name(batter)} against ${name(pitcher)}`}>
      <div className="mu-side">{b && <Avatar card={b} kit={bk} size={56} title="" />}<div><span className="px">At bat</span><b>{name(batter)}</b><small>{line(b)}</small></div></div>
      <span className="mu-vs vt">vs</span>
      <div className="mu-side right"><div><span className="px">Pitching</span><b>{name(pitcher)}</b><small>{line(p)}</small></div>{p && <Avatar card={p} kit={pk} size={56} title="" />}</div>
    </div>
  );
}
