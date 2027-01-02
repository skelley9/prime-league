/**
 * The exhibition (D-208): two real clubs on a fight card, one tap from the
 * first pitch, no account and nothing to set up. It's the fastest way to see
 * what the game is, so the page draws at once and the players come in behind it.
 * A game can be sent: the link plays the same one for a friend, pitch for pitch.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { TeamIndex, type Card, type TeamSeason } from "@prime/draft";
import { hadDh, leagueName } from "@prime/league";
import { useGame } from "../App.js";
import { loadGame, loadTeams, type GameData } from "../data/load.js";
import { kitFromUniform } from "../game/avatar.js";
import { gameStar } from "../game/boxes.js";
import { again, begin, billing, canPlay, clubAt, clubKey, colors, DREAMS, fixture, honors, lineups, matchOf, newSeed, nick, pct, placeOf, play, readMatch, record, shortName, starters, surprise, tonight, writeMatch, type Fixture, type Match, type Nine } from "../game/exhibition.js";
import { rate3, surname, whole } from "../game/format.js";
import { uniformOf } from "../game/identity.js";
import { nameOf, type StoredGame } from "../game/league.js";
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { parkOfClub, parkWords } from "../game/parks.js";
import { playoffMvp } from "../game/stats.js";
import { Avatar } from "../ui/Avatar.js";
import { useBack } from "../ui/back.js";
import { BoxScore } from "../ui/BoxScore.js";
import { Pennant, Seg, Sheet } from "../ui/kit.js";
import { GameView } from "./Live.js";

/** The game in the address (`?vs=`): one a friend sent, or the one this page is on. */
export const linkedGame = () => new URLSearchParams(location.search).get("vs") ?? "";
/** The last game this tab put in its own address, so a reload isn't taken for a game from a friend. */
const MINE = "pl-vs";
const mine = () => { try { return sessionStorage.getItem(MINE); } catch { return null; } };

/** A man's real season in a breath: ".356, 60 HR" or "22-7, 2.63". */
function real(c: Card, bat: boolean): string {
  if (!bat) return c.pline?.era !== undefined ? `${c.pline.w ?? 0}-${c.pline.l ?? 0}, ${c.pline.era.toFixed(2)}` : "";
  const l = c.line;
  if (!l?.ab) return "";
  const extra = (l.hr ?? 0) >= 10 ? `${l.hr} HR` : (l.sb ?? 0) >= 15 ? `${l.sb} SB` : l.hr ? `${l.hr} HR` : "";
  return [rate3((l.h ?? 0) / l.ab), extra].filter(Boolean).join(", ");
}

export function Exhibition() {
  const g = useGame();
  const [teams, setTeams] = useState<TeamIndex | null>(g.data?.teams ?? null);
  const [data, setData] = useState<GameData | null>(g.data);
  const [got, setGot] = useState(0), [err, setErr] = useState("");
  const [sent, setSent] = useState(() => linkedGame() !== mine() && !!readMatch(linkedGame()));
  const [m, setM] = useState<Match>(() => readMatch(linkedGame()) ?? tonight().match);
  /** The game or series under way, each game played so far, and the one on screen. */
  const [run, setRun] = useState<LeagueSave | null>(null), [games, setGames] = useState<StoredGame[]>([]);
  const [on, setOn] = useState<number | null>(null), [box, setBox] = useState<number | null>(null);
  const [pick, setPick] = useState<"away" | "home" | null>(null);
  /** The button was pressed before the players were here. */
  const [wait, setWait] = useState(false);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    let here = true;
    const fail = (e: unknown) => { if (here) setErr(e instanceof Error ? e.message : String(e)); };
    if (!teams) loadTeams().then((t) => { if (here) setTeams((was) => was ?? new TeamIndex(t)); }).catch(fail);
    if (!data) loadGame((p) => { if (here) setGot(p.total ? Math.min(1, p.loaded / p.total) : 0); }).then((d) => { if (!here) return; setTeams(d.teams); setData(d); void g.ensureData(); }).catch(fail);
    return () => { here = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const away = teams && clubAt(teams, m.away), home = teams && clubAt(teams, m.home);
  // A link to a club that isn't there (typed by hand, or from another version) falls back to tonight's game.
  useEffect(() => { if (teams && (!away || !home || !canPlay(away) || !canPlay(home))) { setSent(false); setM(tonight().match); } }, [teams, away, home]);
  // The address always names the game on the page: a reload keeps it, and copying it sends it.
  useEffect(() => {
    const text = writeMatch(m);
    if (!sent) try { sessionStorage.setItem(MINE, text); } catch { /* the page works without it */ }
    history.replaceState(history.state, "", `${location.pathname}?vs=${text}#exhibition`);
  }, [m, sent]);

  const f = useMemo(() => (data && away && home && canPlay(away) && canPlay(home) ? fixture(data, away, home) : null), [data, away, home]);
  const nines = useMemo(() => (f && data ? lineups(f, m, data) : null), [f, data, m]);
  const names = useMemo(() => (f ? plainNames(f) : undefined), [f]);

  const change = (next: Match) => { setM(next); setRun(null); setGames([]); setOn(null); setWait(false); setSent(false); };
  /** Play the next game of the series (or the first), and put it on screen. */
  const next = (from: LeagueSave | null = run, past: StoredGame[] = games, match = m) => {
    if (!f || !data) { setWait(true); return; }
    const r = play(from ?? begin(f, match, data), f, data);
    if (!r.game) return;
    setRun(r.save); setGames([...past, r.game]); setOn(past.length); setWait(false);
    window.scrollTo(0, 0);
  };
  const rest = () => {
    let s = run!;
    const all = [...games];
    while (s.phase === "post") { const r = play(s, f!, data!); if (!r.game) break; s = r.save; all.push(r.game); }
    setRun(s); setGames(all); card.current?.scrollIntoView();
  };
  const replay = () => { const fresh = { ...m, seed: newSeed() }; setSent(false); setM(fresh); next(null, [], fresh); };
  useEffect(() => { if (wait && f) next(); }, [wait, f]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = m.bestOf === 7, title = away && home ? `${shortName(away)} at ${shortName(home)}` : "An exhibition game";
  const share = async () => {
    const url = `${location.origin}${location.pathname}?vs=${writeMatch(m)}#exhibition`, text = series ? `The ${title.replace(" at ", " against the ")}, best of seven. Watch who wins:` : `The ${title.replace(" at ", " at the ")}. Watch who wins:`;
    try {
      if (typeof navigator.share === "function") await navigator.share({ title, text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); g.toast(`Copied. Paste it to a friend: they'll see the same ${series ? "series" : "game"}.`); }
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) g.toast("Couldn't copy it. The address of this page is the link."); }
  };
  const watch = (i: number) => { setBox(null); setOn(i); window.scrollTo(0, 0); };

  const shown = on !== null ? games[on] : undefined, over = run?.phase === "done";
  if (shown && f && run && data && names) {
    const [a, h] = tally(games.slice(0, on! + 1)), newest = on! === games.length - 1;
    const close = () => { setOn(null); window.setTimeout(() => card.current?.scrollIntoView(), 0); };
    return (
      <Watching key={shown.key + on} close={close}>
        <GameView game={shown} save={run} pool={f.pool} parks={data.parks} name={names} kind="Exhibition" back={{ label: "Back to the exhibition", go: close }}
          tag={series ? `Game ${on! + 1} · best of seven` : "Exhibition"}
          note={(done) => (series ? standing(f, done ? a : a - Number(won(shown) === 0), done ? h : h - Number(won(shown) === 1)) : where(f))}
          next={!newest ? { label: `Watch game ${on! + 2}`, go: () => watch(on! + 1) } : over ? { label: series ? "Play the series again" : "Play it again", go: replay } : { label: `Watch game ${games.length + 1}`, go: () => next() }}
          end={over && newest ? <button className="btn" onClick={() => void share()}>Send {series ? "this series" : "this game"}</button> : undefined} />
      </Watching>
    );
  }

  const dream = DREAMS.find((d) => d.away === m.away && d.home === m.home);
  const arm = (side: 0 | 1, n: number) => change({ ...m, arms: side ? [m.arms?.[0] ?? 0, n] : [n, m.arms?.[1] ?? 0] });
  return (
    <div className="wrap section ex">
      <div className="ex-top">
        <span className="px">{sent ? "A game somebody sent you" : "Exhibition"}</span>
        <h1>{sent ? title : "Any two clubs that ever were"}</h1>
        <p>{sent ? "You'll see the very game they saw, play by play. Or pick two clubs of your own." : "The men who really played, in the order they really batted, at the home club's park and by its rules."}</p>
      </div>

      {err ? <div className="note err" role="alert">The players didn't load: {err} <button className="btn small" onClick={() => location.reload()}>Try again</button></div> : null}

      <section className="ex-card" aria-label={title} ref={card}>
        {games.length > 0 && f && run && names
          ? <Result f={f} run={run} games={games} series={series} names={names} onWatch={watch} onBox={setBox} />
          : dream && <div className="ex-billing"><span className="px">{!sent && m.seed === tonight().match.seed ? "Tonight's game" : "On the card"}</span><b>{dream.title}</b><p>{whole(dream.line)}</p></div>}
        <div className="ex-clubs">
          {away && home ? <>
            <Corner t={away} side={0} color={colors(away, home)[0]} f={f} nine={nines?.[0]} at={m.arms?.[0] ?? 0} onPick={() => setPick("away")} onArm={(n) => arm(0, n)} />
            <i className="ex-at" aria-hidden="true">{series ? "vs" : "at"}</i>
            <Corner t={home} side={1} color={colors(away, home)[1]} f={f} nine={nines?.[1]} at={m.arms?.[1] ?? 0} onPick={() => setPick("home")} onArm={(n) => arm(1, n)} />
          </> : <div className="ex-blank" />}
        </div>
        {away && home && data && <p className="ex-world">{whole(world(home, data))}</p>}
        {nines && <div className="board ex-nines">{nines.map((n, i) => <Order key={i} nine={n} club={f!.save.clubs[i]!.name} mgr={f!.save.clubs[i]!.real?.mgr} />)}</div>}

        <div className="ex-go">
          {games.length === 0 ? (
            <button className="btn go big" onClick={() => next()} disabled={!!err || wait} aria-busy={wait}>
              {wait ? `Warming up${got ? `: ${Math.round(got * 100)}%` : ""}` : series ? "Watch game 1" : sent ? "Watch the game" : "Play ball"}
            </button>
          ) : over ? <>
            <button className="btn go big" onClick={replay}>Play it again</button>
            <button className="btn" onClick={() => void share()}>Send {series ? "this series" : "this game"}</button>
          </> : <>
            <button className="btn go big" onClick={() => next()}>Watch game {games.length + 1}</button>
            <button className="btn" onClick={rest}>Play the rest</button>
          </>}
        </div>
        <div className="ex-tools">
          <Seg label="How many games" value={m.bestOf} onChange={(n) => change({ ...m, bestOf: n })} options={[{ value: 1, label: "One game" }, { value: 7, label: "Best of seven" }]} />
          <button className="btn" onClick={() => change({ away: m.home, home: m.away, seed: newSeed(), bestOf: m.bestOf, ...(m.arms ? { arms: [m.arms[1], m.arms[0]] } : {}) })}>Swap sides</button>
          <button className="btn" disabled={!teams} onClick={() => change({ ...surprise(teams!), bestOf: m.bestOf })}>Surprise me</button>
        </div>
      </section>

      {f && data && <Odds key={`${m.away}${m.home}${m.arms ?? ""}`} f={f} m={m} data={data} />}

      <section>
        <h2>Dream games</h2>
        <ul className="ex-dreams">
          {DREAMS.map((d) => (
            <li key={d.away + d.home}>
              <button aria-pressed={d === dream} onClick={() => { change(matchOf(d, newSeed())); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                <span className="px">{d.names[0]} {d.bestOf ? "vs" : "at"} {d.names[1]}</span><b>{d.title}</b><small>{whole(d.line)}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="board ex-more">
        <h2>Now build a club of your own</h2>
        <p>Draft any season of any player since 1871 under a salary cap, then play the whole year against your friends or the CPU.</p>
        <div className="row"><button className="btn go" onClick={() => g.go("new")}>Start a league</button><button className="btn" onClick={() => g.go("join")}>Join a friend's league</button></div>
      </section>

      {pick && teams && <Sheet title={pick === "away" ? "Who's visiting?" : "Who's at home?"} onClose={() => setPick(null)}>
        <Clubs teams={teams} not={pick === "away" ? m.home : m.away} onPick={(k) => { setPick(null); change({ away: m.away, home: m.home, [pick]: k, seed: newSeed(), bestOf: m.bestOf }); }} />
      </Sheet>}
      {box !== null && games[box] && f && run && names && <Sheet title={series ? `Game ${box + 1}` : title} onClose={() => setBox(null)} wide>
        <BoxScore game={games[box]!} save={run} name={names} kind="Exhibition" onWatch={() => watch(box)} />
      </Sheet>}
    </div>
  );
}

/** Back closes the game and leaves you on the card. */
function Watching({ close, children }: { close: () => void; children: ReactNode }) {
  useBack(close);
  return <>{children}</>;
}

/** Which club won: 0 the visitors of the card, 1 the home club. */
const won = (x: StoredGame): 0 | 1 => ((x.box.winner === "home" ? x.box.home.id : x.box.away.id) === "c0" ? 0 : 1);
const tally = (games: StoredGame[]): [number, number] => [games.filter((x) => won(x) === 0).length, games.filter((x) => won(x) === 1).length];
function standing(f: Fixture, a: number, h: number): string {
  const [A, H] = f.save.clubs, lead = a > h ? A! : H!, [x, y] = a > h ? [a, h] : [h, a];
  return x === 4 ? `The ${lead.name} win it, ${x} games to ${y}` : !x ? "Best of seven" : x === y ? `Tied at ${x}` : `The ${lead.name} lead, ${x} to ${y}`;
}
const where = (f: Fixture) => { const p = f.save.clubs[1]!.park, name = p.kind !== "custom" && p.name; return name ? `At ${parkWords(name)}, as in ${f.home.year}.` : `On a neutral field, as in ${f.home.year}.`; };

/** On two clubs of one year each, a name says enough; the year comes back only for a man both of them have. */
function plainNames(f: Fixture): (id: string) => string {
  const full = nameOf(f.pool), count = new Map<string, number>(), of = (id: string) => f.pool.byId.get(id.split("@")[0]!)?.name;
  for (const c of f.save.clubs) for (const id of Object.values(c.slots)) { const n = of(id) ?? ""; count.set(n, (count.get(n) ?? 0) + 1); }
  return (id) => { const n = of(id); return n && count.get(n) === 1 ? n : full(id); };
}

/** Where it's played and in whose baseball, in a breath. */
function world(home: TeamSeason, data: GameData): string {
  const p = parkOfClub(home, data.parks), park = p.kind !== "custom" && p.name, env = data.envs[home.year]?.[home.lg];
  const runs = env ? ` ${home.year} ${leagueName(home.lg)} baseball: ${env.rPerG.toFixed(1)} runs a game for each club, and ` : ` ${home.year} baseball: `;
  return `${!park ? "On a neutral field." : p.kind === "real" ? `At ${parkWords(park)}.` : `At ${parkWords(park)}, playing neutral: nobody kept its numbers.`}${runs}${hadDh(home.year, home.lg) ? "the DH bats" : "pitchers bat"}.`;
}

/** One club on the poster: its year, its name, what it did, its best man and who's with him, and who pitches. */
function Corner({ t, side, color, f, nine, at, onPick, onArm }: { t: TeamSeason; side: 0 | 1; color: number; f: Fixture | null; nine?: Nine; at: number; onPick: () => void; onArm: (n: number) => void }) {
  const [bg, fg] = PENNANTS[color]!, arms = useMemo(() => (f ? starters(f, side) : []), [f, side]), id = `ex-arm-${side}`;
  const bill = useMemo(() => (nine ? billing(nine, at > 0) : null), [nine, at]), star = bill?.star;
  const kit = useMemo(() => (f ? kitFromUniform(uniformOf(f.save.clubs[side]!), side === 0) : undefined), [f, side]);
  return (
    <article className="ex-club" style={{ "--club": bg, "--on": fg } as CSSProperties}>
      <button className="ex-name" onClick={onPick} aria-label={`${side ? "Home" : "Visiting"} club: the ${t.year} ${t.name}. Change it`}>
        <span className="vt">{t.year}</span><small>{placeOf(t) || leagueName(t.lg)}</small><b>{nick(t)}</b><span className="ex-change">Change</span>
      </button>
      <p className="ex-rec"><b className="num">{record(t)}</b> <span>{honors(t)}</span></p>
      <div className="ex-photo">{star ? <Avatar card={star} kit={kit} size={96} title="" /> : <span />}</div>
      <p className="ex-star"><b>{star?.name ?? "\u00a0"}</b><small>{star ? real(star, star !== nine!.arm) : "\u00a0"}</small></p>
      <p className="ex-cast">{bill ? `with ${list(bill.cast.map((c) => surname(c.name)))}` : "\u00a0"}</p>
      <div className="ex-arm">
        <label className="label" htmlFor={id}>On the mound</label>
        {arms.length === 1 ? <p id={id}>{surname(arms[0]!.name)} {real(arms[0]!, false)}</p> : <select id={id} value={Math.min(at, Math.max(0, arms.length - 1))} disabled={!arms.length} onChange={(e) => onArm(Number(e.target.value))}>
          {arms.length ? arms.map((c, i) => <option key={c.id} value={i}>{surname(c.name)} {real(c, false)}</option>) : <option value={0}>Warming up</option>}
        </select>}
      </div>
    </article>
  );
}
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

const SPOT = ["", "P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];
/** A lineup as a scoreboard shows it. */
function Order({ nine, club, mgr }: { nine: Nine; club: string; mgr?: string | undefined }) {
  const count = new Map<string, number>();
  for (const { card: c } of nine.order) count.set(surname(c.name), (count.get(surname(c.name)) ?? 0) + 1);
  const call = (c: Card) => (count.get(surname(c.name))! > 1 ? `${c.name[0]}. ${surname(c.name)}` : surname(c.name));
  return (
    <div>
      <h3>{club}</h3>
      <ol>{nine.order.map(({ card: c, pos }, i) => <li key={c.id}><span className="vt">{i + 1}</span><span className="px">{SPOT[pos]}</span><b>{call(c)}</b><span className="num">{c.line?.ab ? rate3((c.line.h ?? 0) / c.line.ab) : ""}</span></li>)}</ol>
      {mgr && <p className="ex-mgr"><span className="px">Manager</span> {mgr}</p>}
    </div>
  );
}

/** What has happened so far: one score, or a series game by game. */
function Result({ f, run, games, series, names, onWatch, onBox }: { f: Fixture; run: LeagueSave; games: StoredGame[]; series: boolean; names: (id: string) => string; onWatch: (i: number) => void; onBox: (i: number) => void }) {
  const clubs = f.save.clubs, n = tally(games), x = games.at(-1)!, over = run.phase === "done";
  const star = series ? (over ? playoffMvp(run, f.pool) : null) : gameStar(x.box), who = star && (names(star.id) || "");
  const side = (k: "away" | "home") => { const c = clubs.find((y) => y.id === x.box[k].id)!; return <div key={k} className={x.box.winner === k ? "won" : undefined}><Pennant color={c.color} abbr={c.abbr} /><b>{c.name}</b><span className="vt">{x.box[k].runs}</span></div>; };
  return (
    <section className="board ex-score" aria-label="The score" aria-live="polite">
      <span className="px">{series ? standing(f, ...n) : x.box.innings !== 9 ? `Final/${x.box.innings}` : "Final"}</span>
      {series ? <>
        <div className="ex-sides">{clubs.map((c, i) => <div key={c.id} className={n[i]! === 4 ? "won" : undefined}><Pennant color={c.color} abbr={c.abbr} /><b>{c.name}</b><span className="ex-pips" role="img" aria-label={`${n[i]} won`}>{[0, 1, 2, 3].map((k) => <i key={k} className={k < n[i]! ? "on" : undefined} />)}</span></div>)}</div>
        <ol>{games.map((y, i) => (
          <li key={y.key + i}><span className="px">Game {i + 1}</span><span className="ex-two">{(["away", "home"] as const).map((k) => <span key={k} className={y.box.winner === k ? "won" : undefined}>{clubs.find((c) => c.id === y.box[k].id)!.abbr} <b className="vt">{y.box[k].runs}</b></span>)}{y.box.innings !== 9 && <small>({y.box.innings})</small>}</span>
            <span className="ex-acts"><button className="btn small" aria-label={`Watch game ${i + 1}`} onClick={() => onWatch(i)}>Watch</button><button className="btn small" aria-label={`Box score of game ${i + 1}`} onClick={() => onBox(i)}>Box</button></span></li>
        ))}</ol>
      </> : <div className="ex-sides">{side("away")}{side("home")}</div>}
      {star && <p className="ex-hero"><span className="px">{series ? "Most valuable player" : "Star of the game"}</span> <b>{who}</b> {whole(star.line)}</p>}
      {!series && <div className="row"><button className="btn small" onClick={() => onWatch(0)}>Watch it again</button><button className="btn small" onClick={() => onBox(0)}>Box score</button></div>}
    </section>
  );
}

/** The same game over and over: how often each club wins it. */
function Odds({ f, m, data }: { f: Fixture; m: Match; data: GameData }) {
  const ALL = 500, STEP = 20;
  const [t, setT] = useState({ n: 0, a: 0, ra: 0, rh: 0 }), [go, setGo] = useState(false);
  const [A, H] = f.save.clubs, seed = useRef(newSeed());
  useEffect(() => {
    if (!go || t.n >= ALL) return;
    const id = window.setTimeout(() => {
      const r = again(f, { ...m, seed: seed.current }, data, t.n, STEP);
      setT({ n: t.n + STEP, a: t.a + r.filter(([a, h]) => a > h).length, ra: t.ra + r.reduce((s, x) => s + x[0], 0), rh: t.rh + r.reduce((s, x) => s + x[1], 0) });
    }, 0);
    return () => window.clearTimeout(id);
  }, [go, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const share = t.n ? t.a / t.n : 0.5, pc = Math.round(share * 100), col = (c: typeof A) => PENNANTS[c!.color % PENNANTS.length]!;
  const best = share > 0.5 ? A! : H!, runs = (share > 0.5 ? [t.ra, t.rh] : [t.rh, t.ra]).map((x) => (x / Math.max(1, t.n)).toFixed(1));
  return (
    <section className="ex-odds">
      <div className="spread"><h2>Who's better?</h2>{!go && <button className="btn" onClick={() => setGo(true)}>Play it {ALL} times</button>}</div>
      {go ? <>
        <div className="ex-bar" role="img" aria-label={`${A!.name} won ${t.a} of ${t.n} games, ${H!.name} ${t.n - t.a}`}>
          <span style={{ width: `${share * 100}%`, background: col(A)[0], color: col(A)[1] }}><b>{pc}%</b></span><span style={{ background: col(H)[0], color: col(H)[1] }}><b>{100 - pc}%</b></span>
        </div>
        <div className="spread small"><span>{A!.name}</span><span className="muted num">{t.n < ALL ? `${t.n} of ${ALL}` : ""}</span><span>{H!.name}</span></div>
        {t.n >= ALL && <p className="help" role="status">{Math.abs(share - 0.5) < 0.045 ? `Too close to call. They score ${(t.ra / t.n).toFixed(1)} and ${(t.rh / t.n).toFixed(1)} runs a game.` : `The ${best.name} take it ${Math.round(Math.max(share, 1 - share) * 100)} times in 100, by ${runs[0]} runs to ${runs[1]} on average.`} Same pitchers, same park, other luck each time.</p>}
      </> : <p className="help">One game can go either way. This plays the same one over and over, with other luck each time, and counts.</p>}
    </section>
  );
}

const LISTS = [{ value: "champs", label: "Champions" }, { value: "most", label: "Best" }, { value: "least", label: "Worst" }, { value: "negro", label: "Negro Leagues" }] as const;
type List = (typeof LISTS)[number]["value"];
const games = (t: TeamSeason) => (t.w ?? 0) + (t.l ?? 0);
const MAJORS = new Set(["NA", "NL", "AA", "UA", "PL", "AL", "FL"]);

/** Every club there ever was, by name and year, or from a few lists. */
function Clubs({ teams, not, onPick }: { teams: TeamIndex; not: string; onPick: (key: string) => void }) {
  const [q, setQ] = useState(""), [from, setFrom] = useState<List>("champs");
  const found = useMemo(() => {
    const all = teams.teams.filter((t) => canPlay(t) && clubKey(t) !== not), text = q.trim();
    if (text) {
      const r = teams.query(text), years = new Set(r.years);
      const hits = r.matches.length ? r.matches.map((x) => x.team) : r.years.length && !r.rest.length ? all.filter((t) => years.has(t.year)) : [];
      // The best of them first: a name alone brings up every year it had. A handful of games is no season.
      return hits.filter((t) => canPlay(t) && clubKey(t) !== not).sort((a, b) => Number(games(b) >= 40) - Number(games(a) >= 40) || pct(b) - pct(a));
    }
    // A record means something after forty games.
    const full = all.filter((t) => games(t) >= 40);
    if (from === "champs") return all.filter((t) => t.won.ws).sort((a, b) => b.year - a.year);
    if (from === "negro") return full.filter((t) => !MAJORS.has(t.lg)).sort((a, b) => pct(b) - pct(a));
    return full.sort((a, b) => (from === "most" ? pct(b) - pct(a) : pct(a) - pct(b)));
  }, [teams, q, from, not]);
  return (
    <div className="stack">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="1986 Mets, Crawfords, 1911" aria-label="Find a club by year or name" autoComplete="off" />
      {!q.trim() && <Seg label="A list to start from" value={from} onChange={setFrom} options={[...LISTS]} />}
      <ul className="ex-list">
        {found.slice(0, 80).map((t) => (
          <li key={clubKey(t)}><button onClick={() => onPick(clubKey(t))}><span className="vt">{t.year}</span><span><b>{t.name}</b><small>{honors(t)}</small></span><span className="num">{record(t)}</span></button></li>
        ))}
      </ul>
      {!found.length ? <p className="muted">No club by that name{/\d/.test(q) ? " that year" : ""}. Try a city, a nickname or a year.</p> : found.length > 80 && <p className="help">{(found.length - 80).toLocaleString("en-US")} more. Type a year or a name to get closer.</p>}
    </div>
  );
}
