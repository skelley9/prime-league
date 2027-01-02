/**
 * Watch a game play by play, in the home club's park (D-107), with the ball
 * flying, bouncing and rolling, the runners on, the scoreboard, and a voice
 * on the radio (D-210). Each play is told as it happens: the first words as
 * the ball leaves the bat, the rest once it's down, and only then does the
 * scoreboard know.
 *
 * Two ways in (D-191). "Play a day and watch" plays the league's next day and
 * shows your game; only the person who runs the league gets it. Everything
 * else is a replay of a game already played: from a box score, or, when the
 * page is opened with nothing asked (a reload, a friend), the last game your
 * club played. So opening this page never moves the league by accident.
 */
import { whole } from "../game/format.js";
import { flagged, goingIn, rivalryOf } from "../game/rivals.js";
import { RivalTag } from "../ui/Rivals.js";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { PbpEvent } from "@prime/engine";
import { useGame } from "../App.js";
import { batLine, broadcast, dayOf, outsMade, pitLine, sideNames, underLights, whoCalls, type Call } from "../game/booth.js";
import { gateOf } from "../game/gate.js";
import type { GameData } from "../data/load.js";
import { nameOf, roundLabel, simPostDay, simulate, type StoredGame } from "../game/league.js";
import { isStarKey, seriesWords, sideWords, starGame, starKey, starPark, withStars } from "../game/allstar.js";
import { parseKey } from "../game/boxes.js";
import { gameAt } from "../online/games.js";
import { cardIdOf } from "@prime/season";
import { nicknameOf } from "@prime/league";
import { PENNANTS } from "../game/model.js";
import { parkSpecOf } from "../game/parks.js";
import { commissioner, mineIds } from "../online/merge.js";
import { fieldArt, LiveField } from "../ui/LiveField.js";
import { windWords } from "@prime/parks";
import { BoxScore } from "../ui/BoxScore.js";
import { say } from "../game/pbp.js";
import { WinProb } from "../ui/WinProb.js";
import { Seg } from "../ui/kit.js";
import { Avatar } from "../ui/Avatar.js";
import type { Card, Pool } from "@prime/draft";
import { kitFromUniform, lookOf, type Kit } from "../game/avatar.js";
import { uniformOf } from "../game/identity.js";
import { basesBefore, defense, glovesAt, isPA, matchup, movesOn } from "../game/runners.js";
import type { Cast, Member } from "../ui/LiveField.js";
import type { ClubSave, LeagueSave } from "../game/model.js";

/** What the live screen was asked for. Kept in memory only, so a reload never plays another day. */
let asked: { play: true; club?: string; stars?: true } | { key: string } | null = null;
/** Play the league's next day and watch this club's game (or your own). */
export const playAndWatch = (club?: string) => { asked = { play: true, ...(club ? { club } : {}) }; };
/** Play the day of the All-Star Game and watch it that night (D-208), before its score is on any page. */
export const playAndWatchStars = () => { asked = { play: true, stars: true }; };
/** Watch a game that has been played. */
export const watchReplay = (key: string) => { asked = { key }; };

/** Every game played this season with its key, oldest first: the regular season (the All-Star Game last on its night), then the playoffs. */
const playedKeys = (s: LeagueSave) => {
  const all = (s.season?.games ?? []).map((g, i) => ({ key: `${s.id}:r:${i}`, g })), star = starGame(s)?.g;
  if (star) all.splice(all.filter((x) => x.g.day <= star.day).length, 0, { key: starKey(s), g: star });
  return [...all, ...(s.post?.state.games ?? []).map((g, i) => ({ key: `${s.id}:p:${i}`, g }))];
};
/** The game one of these clubs played after this one (or their last game, with no key). The All-Star Game comes next for everybody, and is nobody's last game. */
export function clubGame(s: LeagueSave, clubs: Set<string>, after?: string): string | undefined {
  const all = playedKeys(s), theirs = (x: (typeof all)[number]) => !clubs.size || clubs.has(x.g.away) || clubs.has(x.g.home);
  if (!after) return all.filter((x) => !isStarKey(x.key) && theirs(x)).at(-1)?.key;
  const order = all.findIndex((x) => x.key === after);
  return order < 0 ? undefined : all.slice(order + 1).find((x) => isStarKey(x.key) || theirs(x))?.key;
}

interface SeriesNote { round: string; game: number; bestOf: number; a: number; b: number; winsA: number; winsB: number }
/** Where a playoff game sat in its series, before it was played. */
function seriesOf(s: LeagueSave, key: string): SeriesNote | null {
  const k = parseKey(key);
  if (k?.phase !== "p" || !s.post) return null;
  const x = s.post.series.find((y) => y.games.includes(k.i));
  if (!x) return null;
  const n = x.games.indexOf(k.i);
  let winsA = 0, winsB = 0;
  for (const i of x.games.slice(0, n)) { const g = s.post.state.games[i]!; if ((g.homeRuns > g.awayRuns ? g.home : g.away) === s.clubs[x.a]!.id) winsA++; else winsB++; }
  return { round: roundLabel(s.settings.playoffs.rounds.length, x.round), game: n + 1, bestOf: x.bestOf, a: x.a, b: x.b, winsA, winsB };
}

export function Live() {
  // Each "watch the next game" mounts a fresh game.
  const [n, setN] = useState(0);
  return <LiveGame key={n} onNext={() => { setN((x) => x + 1); window.scrollTo(0, 0); }} />;
}

function LiveGame({ onNext }: { onNext: () => void }) {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [game, setGame] = useState<StoredGame | null>(null);
  const [series, setSeries] = useState<SeriesNote | null>(null);
  const [none, setNone] = useState<string | null>(null);
  const started = useRef(false);
  const human = mineIds(save, g.account?.id);
  const boss = commissioner(save, g.account?.id);
  const canPlay = boss && (save.phase === "season" || save.phase === "post");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const want = asked;
    asked = null;
    const show = (x: StoredGame, s: LeagueSave) => { setSeries(seriesOf(s, x.key)); setGame(x); };
    (async () => {
      if (want && "play" in want && canPlay) {
        const cur = await g.fresh();
        if (!cur) { setNone("The league server isn't answering, so nothing was played. Check your connection and try again."); return; }
        if (cur.phase === "season" || cur.phase === "post") {
          const r = cur.phase === "post" ? simPostDay(cur, pool, data) : simulate(cur, pool, data, 1);
          const has = (x: StoredGame, id: string) => x.summary.away === id || x.summary.home === id;
          const mine = (want.stars ? r.games.find((x) => isStarKey(x.key)) : undefined) ?? (want.club ? r.games.find((x) => has(x, want.club!)) : undefined) ?? r.games.find((x) => [...human].some((id) => has(x, id))) ?? r.games[0];
          void g.commit(r.save, r.games);
          if (mine) { show(mine, r.save); return; }
        }
      }
      const key = want && "key" in want ? want.key : clubGame(save, human);
      const x = key ? await gameAt(g.store, save, g.account, key) : null;
      if (x?.pbp?.length) show(x, save);
      else setNone(!key ? "Your club hasn't played yet. Once it has, you can watch every game here." : "The play-by-play of that game isn't kept any more: the league keeps the last two weeks or so. Its box score is on the Scores page.");
    })().catch((e) => setNone(e instanceof Error ? e.message : String(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!game) return (
    <div className="wrap section stack">
      <h1>Live</h1>
      <p className="muted" role="status">{none ?? "Warming up…"}</p>
      {none && <div className="row"><button className="btn go" onClick={() => g.go("season")}>Back to the season</button></div>}
    </div>
  );

  // With the All-Star Game's two sides among the clubs (D-206).
  const clubs = withStars(save).clubs, stars = isStarKey(game.key) ? starGame(save) : undefined;
  const A = clubs.find((c) => c.id === game.summary.away)!, H = clubs.find((c) => c.id === game.summary.home)!;
  // The next game to watch: one already played (a friend catching up), else a new day, for the person who runs the league.
  const follow = new Set([game.summary.away, game.summary.home].filter((id) => human.has(id)));
  const later = clubGame(save, follow.size ? follow : human.size ? human : new Set(stars ? [] : [game.summary.home]), game.key);
  const pair = stars ? undefined : rivalryOf(save, A.id, H.id), rival = pair && flagged(save, pair) ? pair : undefined;
  const sideOf = (id: string) => sideWords(stars!, id as "old" | "new");
  return (
    <GameView game={game} save={save} pool={pool} data={data} mine={follow.has(H.id) ? "home" : follow.has(A.id) ? "away" : undefined} back={{ label: save.phase === "post" || series ? "Back to the playoffs" : "Back to the season", go: () => g.go("season") }}
      tag={series ? `${series.round} · Game ${series.game} · best of ${series.bestOf}` : stars ? `The All-Star Game · Season ${stars.season}` : undefined}
      note={(done) => stars ? (done && seriesWords(save, stars.by)) || `${sideOf(A.id).replace(/^./, (x) => x.toUpperCase())}, against ${sideOf(H.id)}. At ${starPark(save, stars)}.` : series ? seriesLine(series, done ? game : null, save.clubs) : ""}
      banner={rival && ((done) => {
        const { all, now } = goingIn(save, rival, game.key, done);
        return <div className="rvbanner"><RivalTag save={save} away={A.id} home={H.id} /> <b>{rival.name}</b> · {rival.tier ?? "Heated"}{whole(all.w + all.l ? ` · all time ${A.abbr} ${all.w}-${all.l}${now.w + now.l ? ` (${now.w}-${now.l} this season)` : ""}` : " · their first meeting")}</div>;
      })}
      next={later || canPlay ? { label: later || !save.online ? (save.phase === "post" ? "Watch the next playoff game" : "Watch the next game") : "Play the next day and watch", go: () => { if (later) watchReplay(later); else playAndWatch(); onNext(); } } : undefined}
      end={!later && !canPlay && save.phase !== "done" ? <span className="small muted">You're all caught up.</span> : undefined} />
  );
}

export interface GameViewProps {
  game: StoredGame;
  /** Whose clubs these are. An exhibition (D-208) brings two clubs and no league. */
  save: LeagueSave;
  pool: Pool;
  data: GameData;
  /** The side the person watching runs: its own voice calls the game. */
  mine?: "away" | "home";
  back: { label: string; go: () => void };
  /** What kind of game it is, in a few words over the title, and a line under it. */
  tag?: string;
  note?: (done: boolean) => string;
  banner?: (done: boolean) => ReactNode;
  /** What to do once it's over: the next game, and anything else. */
  next?: { label: string; go: () => void };
  end?: ReactNode;
  /** What to call a player, where it isn't his name and year, and what the box score calls the game. */
  name?: (id: string) => string;
  kind?: string;
}

/** How fast a game goes by: the ball in the air, then time enough to read what was said. Fast is for the score: the plays go by in a line each, and only the big ones are called. */
type Pace = "slow" | "normal" | "fast";
const PACE: Record<Exclude<Pace, "fast">, { fly: number; base: number; letter: number; least: number; big: [number, number, number] }> = {
  slow: { fly: 1.25, base: 900, letter: 42, least: 1600, big: [0, 700, 2000] }, normal: { fly: 1, base: 420, letter: 24, least: 850, big: [0, 450, 1400] },
};
/** How long a call stays up once it's been said (ms). */
const reading = (pace: Pace, words: string, big: 0 | 1 | 2 = 0) => pace === "fast" ? [360, 650, 1500][big]! : Math.max(PACE[pace].least, PACE[pace].base + PACE[pace].letter * words.length) + PACE[pace].big[big];
const flying = (pace: Pace, c: Call) => c.flight.ms * (pace === "fast" ? (c.big === 2 ? 0.6 : 0.4) : PACE[pace].fly);
const KEPT = "pl-pace";
const keptPace = (): Pace => { try { const p = localStorage.getItem(KEPT); return p === "slow" || p === "fast" ? p : "normal"; } catch { return "normal"; } };

/** A game played out on the field, play by play, with its box score at the end. */
export function GameView({ game, save, pool, data, mine, back, tag, note, banner, next: follow, end, name: called, kind }: GameViewProps) {
  const name = useMemo(() => called ?? nameOf(pool), [pool, called]);
  // On a phone the field needs the room the top bar takes, whichever page the game is on.
  useEffect(() => { document.documentElement.dataset.live = "1"; return () => { delete document.documentElement.dataset.live; }; }, []);
  const clubs = useMemo(() => withStars(save).clubs, [save]);
  const pbp = game.pbp ?? [], n = pbp.length;
  /** 0 before the first pitch, then the play on the field, and one past the last once it's over. */
  const [step, setStep] = useState(0);
  /** The last play whose end is known: the ball is down. */
  const [down, setDown] = useState(0);
  const [pace, setPace] = useState<Pace>(keptPace);
  const [paused, setPaused] = useState(false);
  const still = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // The little players (D-180).
  const onBase = useMemo(() => basesBefore(pbp), [pbp]);
  const cardOf = useMemo(() => (id: string) => pool.byId.get(cardIdOf(id)), [pool]);
  const looks = useMemo(() => new Map<string, Member["look"]>(), [game]); // eslint-disable-line react-hooks/exhaustive-deps
  const stars = isStarKey(game.key) ? starGame(save) : undefined;
  const kits = useMemo(() => {
    const A = clubs.find((c) => c.id === game.summary.away)!, H = clubs.find((c) => c.id === game.summary.home)!;
    return { away: kitFromUniform(uniformOf(A), true), home: kitFromUniform(uniformOf(H)), A, H };
  }, [game]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What a player wears: his side's uniform, or an All-Star his own club's. */
  const wears = useMemo(() => {
    const own = new Map<string, Kit>();
    return (id: string, side: "away" | "home"): Kit => {
      if (!stars) return kits[side];
      const c = save.clubs.find((x) => id.endsWith(`@${x.id}`));
      if (c && !own.has(id)) own.set(id, kitFromUniform(uniformOf(c), side === "away"));
      return own.get(id) ?? kits[side];
    };
  }, [kits]); // eslint-disable-line react-hooks/exhaustive-deps
  const gloves = useMemo(() => {
    const starters = (side: "away" | "home") => game.box[side].batting.filter((b) => b.slot !== undefined && !b.sub);
    return { away: defense(kits.A, starters("away"), cardOf), home: defense(kits.H, starters("home"), cardOf) };
  }, [game, kits, cardOf]);
  const hand = useMemo(() => (id: string) => pool.byId.get(cardIdOf(id))?.bats, [pool]);
  const homeClub = clubs.find((c) => c.id === game.summary.home);
  const spec = useMemo(() => (homeClub ? parkSpecOf(homeClub.park, data.parks) : null), [homeClub?.park, data.parks]); // eslint-disable-line react-hooks/exhaustive-deps
  const night = useMemo(() => underLights(game.key, kits.H, isStarKey(game.key)), [game.key, kits]);
  const art = useMemo(() => (spec ? fieldArt(spec, night) : null), [spec, night]);
  // On the radio (D-210).
  const air = useMemo(() => {
    if (!spec || !n) return null;
    const w = whoCalls(save, { away: kits.A, home: kits.H }, data.season, { ...(mine ? { mine } : {}), ...(stars ? { host: stars.host } : {}) });
    const crowd = gateOf(save, game.key)?.att;
    return { ...w, show: broadcast({ key: game.key, pbp, voice: w.voice, away: kits.A, home: kits.H, ...(w.own ? { own: w.own } : {}), gloves, spec, night, ...(crowd ? { crowd } : {}), card: cardOf }) };
  }, [game, kits, gloves, spec]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = Math.min(step, n), done = step >= (n ? n + 1 : 0);
  const call = at > 0 ? air?.show.calls[at - 1] : undefined, landed = done || down >= step;
  // The flight keeps the pace it started at.
  const ms = useMemo(() => (call && !still ? flying(pace, call) : 0), [step, call, still]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = () => { setStep(n + 1); setDown(n + 1); };
  // Put away, the game waits: nobody comes back to a phone in the seventh.
  const [away, setAway] = useState(false);
  useEffect(() => { const see = () => setAway(document.hidden); document.addEventListener("visibilitychange", see); return () => document.removeEventListener("visibilitychange", see); }, []);
  useEffect(() => {
    if (landed) return;
    const t = setTimeout(() => setDown(step), ms * (call?.flight.tell ?? 0));
    return () => clearTimeout(t);
  }, [step, landed, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (paused || away || done || !landed) return;
    const t = setTimeout(() => setStep((x) => x + 1), step ? reading(pace, call?.rest ?? "", call?.big) : pace === "fast" ? 900 : reading(pace, air?.show.open ?? ""));
    return () => clearTimeout(t);
  }, [game, step, landed, paused, away, pace, done]); // eslint-disable-line react-hooks/exhaustive-deps

  /** How much of the game the page knows: a play counts once its ball is down. */
  const seen = done ? n : landed ? at : at - 1;
  const said = (i: number) => { const c = air?.show.calls[i - 1]; return !i ? air?.show.open ?? "Play ball!" : !c || (pace === "fast" && c.big < 2) ? say(pbp[i - 1]!, name) : `${c.lead} ${c.rest}`.trim(); };
  // A pitch has nothing to say until it gets there, so the last words stay up.
  const words = done ? air?.show.close ?? "" : landed ? said(at) : pace === "fast" && call!.big < 2 ? said(at - 1) : call?.lead || said(at - 1);

  const shown = pbp.slice(0, seen);
  const cur = pbp[Math.min(seen, n - 1)];
  const A = clubs.find((c) => c.id === game.summary.away)!, H = clubs.find((c) => c.id === game.summary.home)!;
  const score = { away: 0, home: 0 };
  const lines: { away: number[]; home: number[] } = { away: [], home: [] };
  for (const e of shown) {
    const side = e.top ? "away" : "home";
    score[side] += e.runs;
    const arr = lines[side];
    while (arr.length < e.inning) arr.push(0);
    arr[e.inning - 1]! += e.runs;
  }
  // Base state after the last play seen is the next play's "before".
  const next = pbp[seen];
  const bases = done ? 0 : next?.basesBefore ?? 0;
  const outs = done ? 3 : next?.outsBefore ?? 0;
  const inning = done ? game.box.innings : next ? next.inning : 1;
  const top = done ? false : next?.top ?? true;
  const now = matchup(pbp, seen);
  const outsOn = useMemo(() => outsMade(pbp), [pbp]), day = useMemo(() => dayOf(pbp, seen, outsOn), [pbp, seen, outsOn]);

  // Who is on the field for the play on screen.
  let cast: Cast | undefined;
  if (pbp.length) {
    const member = (id: string | undefined, side: "away" | "home", bat = false): Member | undefined => {
      if (!id) return undefined;
      const c = cardOf(id);
      if (!c) return undefined;
      let l = looks.get(id);
      if (!l) { l = lookOf(c, pool.byPerson.get(c.person)); looks.set(id, l); }
      return { look: bat && l.role !== "bat" ? { ...l, role: "bat" } : l, kit: wears(id, side), helmet: bat && c.year >= 1956 };
    };
    const pi = at > 0 ? at - 1 : -1;
    const play = pbp[pi], up = pbp[at];
    const ref = play ?? up!;
    const fieldSide = ref.top ? "home" : "away", batSide = ref.top ? "away" : "home";
    const fielders: Cast["fielders"] = {};
    for (const [k, id] of Object.entries(glovesAt(gloves[fieldSide], pbp, at, fieldSide))) fielders[k] = member(id, fieldSide);
    fielders.P = member(ref.pitcher, fieldSide);
    const goesOn = !play || (up && up.top === ref.top && up.inning === ref.inning);
    cast = {
      fielders,
      batter: play ? member(isPA(play) ? play.batter : matchup(pbp, pi).batter, batSide, true) : undefined,
      next: goesOn ? member(matchup(pbp, at).batter, batSide, true) : undefined,
      moves: pi >= 0 ? movesOn(pbp, onBase, pi).map((mv) => ({ ...mv, m: member(mv.id, batSide, true) })) : [],
    };
  }

  // The plays so far, newest first, under their half innings.
  const halves: { key: string; label: string; runs: number; plays: [number, PbpEvent][] }[] = [];
  shown.forEach((e, i) => {
    const key = `${e.inning}${e.top ? "t" : "b"}`;
    if (halves[0]?.key !== key) halves.unshift({ key, label: `${e.top ? "Top" : "Bottom"} ${e.inning}`, runs: 0, plays: [] });
    halves[0]!.plays.unshift([i, e]);
    halves[0]!.runs += e.runs;
  });

  const under = note?.(done);
  return (
    <div className="wrap">
      <div className="live-head">
        <div>
          {tag && <div className="px live-series">{tag}</div>}
          <h1 style={{ fontSize: "clamp(22px,6.2vw,40px)" }}>{A.name} {stars ? "vs" : "at"} {H.name}</h1>
          {under && <div className="muted small">{under}</div>}
          {banner?.(done)}
        </div>
        <button className={`btn live-back${done ? " done" : ""}`} aria-label={back.label} title={back.label} onClick={back.go}><span>{back.label}</span><b aria-hidden="true">✕</b></button>
      </div>
      <div className="live" style={art ? { "--lf": (art.vb[2] / art.vb[3]).toFixed(3) } as CSSProperties : undefined}>
        <div className="board scroll live-board">
          <table className="linescore">
            <thead><tr><th />{Array.from({ length: Math.max(9, inning) }, (_, i) => <th key={i}>{i + 1}</th>)}<th>R</th></tr></thead>
            <tbody>
              {(["away", "home"] as const).map((sd) => (
                <tr key={sd}><td className="team">{(sd === "away" ? A : H).abbr}</td>{Array.from({ length: Math.max(9, inning) }, (_, i) => <td key={i}>{lines[sd][i] ?? ""}</td>)}<td style={{ borderLeftWidth: 2 }}>{score[sd]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="live-field">
          <div className="lf-wrap">
            {spec && art && <LiveField spec={spec} art={art} play={at > 0 ? pbp[at - 1] : undefined} playKey={`${game.key}:${at}`} bases={bases} duration={ms} still={still}
              hand={hand} cast={cast} field={PENNANTS[((top ? H : A).color) % PENNANTS.length]![0]} bat={PENNANTS[((top ? A : H).color) % PENNANTS.length]![0]} />}
            <div className="lf-hud" role="img" aria-label={done ? "Final" : `${top ? "Top" : "Bottom"} of the ${inning}, ${outs} out`}>
              {done ? <span className="px">Final{inning === 9 ? "" : ` · ${inning}`}</span> : <><span className="vt">{top ? "▲" : "▼"} {inning}</span>
              <span className="px">Out</span>{[0, 1, 2].map((i) => <i key={i} className={i < outs ? "on" : ""} />)}</>}
              <span className="vt">{A.abbr} {score.away} · {H.abbr} {score.home}</span>
            </div>
            <div className="lf-park-name px">{spec ? `${spec.name}${spec.roof === "dome" ? " · dome" : spec.wind.mph >= 0.5 ? ` · wind ${Math.round(spec.wind.mph)} mph ${windWords(spec.wind.toward)}` : ""}` : ""}</div>
          </div>
          {!!n && (
            <div className={`lf-call${landed && !done && at > 0 && pbp[at - 1]!.runs ? " run" : ""}`}>
              {air && <div className="lf-air"><span className={`onair${paused || done ? "" : " lit"}`}>On the air</span><b>{air.voice.name}</b><span>{radioName(air.club, kits)}</span></div>}
              <p className={words.length > 118 ? "long" : ""} aria-hidden="true">{words}</p>
              <p className="sr-only" aria-live="polite">{done || (landed && (pace !== "fast" || !at || call!.big > 0)) ? words : ""}</p>
            </div>
          )}
        </div>
        <div className="row live-tools">
          {!done ? <>
            <Seg label="Speed" value={pace} onChange={(p) => { setPace(p); try { localStorage.setItem(KEPT, p); } catch { /* this game only */ } }} options={[{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }]} />
            <button className="btn lv-hold" onClick={() => setPaused(!paused)}>{paused ? "Play" : "Pause"}</button>
            <button className="btn" onClick={over} aria-label="Skip to the end"><span>Skip<span className="skip-more"> to the end</span></span></button>
          </> : <>
            {follow && <button className="btn go" onClick={follow.go}>{follow.label}</button>}
            <button className={`btn${follow ? "" : " go"}`} onClick={back.go}>{back.label}</button>
            {end}
          </>}
        </div>
        {cur && !done && <Matchup batter={now.batter ?? cur.batter} pitcher={now.pitcher ?? cur.pitcher} name={name} cardOf={cardOf} wears={wears} top={top} today={[batLine(day.bat.get(now.batter ?? cur.batter)), pitLine(day.pit.get(now.pitcher ?? cur.pitcher))]} from={stars ? (id) => save.clubs.find((c) => id.endsWith(`@${c.id}`))?.abbr : undefined} />}
        <div className="stack live-plays">
          {pbp.length ? (
            <div className="pbp scroll" role="group" aria-label="Every play so far, newest first" tabIndex={0}>
              {halves.map((h) => (
                <section key={h.key}>
                  <h3>{h.label}{h.runs ? <b>{h.runs} {h.runs === 1 ? "run" : "runs"}</b> : null}</h3>
                  <ol>{h.plays.map(([i, e]) => <li key={i} className={e.runs ? "run" : ""}>{say(e, name)}</li>)}</ol>
                </section>
              ))}
            </div>
          ) : <p className="muted">No play-by-play was kept for this game.</p>}
          <WinProb pbp={pbp} upto={seen} away={A} home={H} />
        </div>
      </div>
      {done && <div className="section"><h2 style={{ fontSize: 26 }}>Final</h2><BoxScore game={game} save={save} name={name} kind={kind} chart={false} /></div>}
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

/** "Streetcars Radio". Two clubs with one nickname go by their whole names. */
const radioName = (club: ClubSave, kits: { A: ClubSave; H: ClubSave }) => { const [a, h] = sideNames(kits.A, kits.H); return `${club.id === kits.A.id ? a : club.id === kits.H.id ? h : nicknameOf(club.name)} Radio`; };

/** The batter and the pitcher, as their little players (D-180), with what each has done so far today. */
function Matchup({ batter, pitcher, name, cardOf, wears, top, today, from }: { batter: string; pitcher: string; name: (id: string) => string; cardOf: (id: string) => Card | undefined; wears?: (id: string, side: "away" | "home") => Kit; top: boolean; today: [string, string]; /** An All-Star's own club. */ from?: (id: string) => string | undefined }) {
  const b = cardOf(batter), p = cardOf(pitcher);
  const bk = wears?.(batter, top ? "away" : "home"), pk = wears?.(pitcher, top ? "home" : "away");
  const line = (c?: Card) => (!c ? "" : c.pos === "P" && c.pline ? `${c.year} · ${c.pline.era?.toFixed(2) ?? "–"} ERA, ${c.pline.so ?? 0} SO` : c.line ? `${c.year} · ${[c.line.avg, c.line.obp, c.line.slg].map((x) => (x ?? 0).toFixed(3).replace(/^0/, "")).join("/")}, ${c.line.hr ?? 0} HR` : String(c.year));
  return (
    <div className="board matchup" role="group" aria-label={`At bat: ${name(batter)} against ${name(pitcher)}`}>
      <div className="mu-side">{b && <Avatar card={b} kit={bk} size={56} title="" />}<div><span className="px">At bat{from && <i> {from(batter)}</i>}</span><b>{name(batter)}</b><small>{line(b)}</small></div><span className="mu-day">{today[0]}</span></div>
      <span className="mu-vs vt">vs</span>
      <div className="mu-side right"><div><span className="px">Pitching{from && <i> {from(pitcher)}</i>}</span><b>{name(pitcher)}</b><small>{line(p)}</small></div><span className="mu-day">{today[1]}</span>{p && <Avatar card={p} kit={pk} size={56} title="" />}</div>
    </div>
  );
}
