/**
 * The season hub: play a day, a week or the rest; standings, scores, the
 * news wire, then the playoff bracket and the awards.
 */
import { RaceChart } from "../ui/RaceChart.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { spreadHours } from "@prime/league";
import { due, finishAt, nextSlot, PACES } from "../game/clock.js";
import { table } from "@prime/season";
import { useGame } from "../App.js";
import { cpuBuildAsync, nameOf, roundLabel, simPostAll, simPostDay, simulate, type StoredGame } from "../game/league.js";
import type { LeagueSave } from "../game/model.js";
import { awards } from "../game/stats.js";
import { deadlineDay } from "../game/moves.js";
import { BoxScore } from "../ui/BoxScore.js";
import { Pennant, Sheet } from "../ui/kit.js";
import { nextSeason, seasonRecord } from "../game/history.js";
import { cpuOffseason, isDynasty, openDynastySeason, runCpuPicks } from "../game/dynasty.js";
import { RecapButton } from "../ui/Recap.js";
import { claimClub, commissioner, myClubs, openClubs, runs } from "../online/merge.js";
import { loadProfile } from "../game/profile.js";
import { AwardsNight, Champions, seen } from "../ui/Ceremony.js";
import { collect } from "../game/room.js";
import { Trophy, trophyFor } from "../ui/Trophy.js";

const pause = () => new Promise((r) => setTimeout(r, 0));

/** Who may play scheduled days that are due: the commissioner, or online any member with a club (D-118). */
const canCatchUp = (s: LeagueSave, uid: string | null | undefined) => commissioner(s, uid) || (!!s.online && !!uid && myClubs(s, uid).length > 0);

export function Season() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef(false);
  const [box, setBox] = useState<StoredGame | null>(null);
  // Pomp (D-143): Awards Night once the regular season ends, the celebration once the title is won.
  const [show, setShow] = useState<"awards" | "title" | null>(null);
  const nextShow = (): "awards" | "title" | null => {
    const s = live.current.save;
    if ((s.phase === "post" || s.phase === "done") && s.settings.season.games > 0 && !seen(s, "awards")) return "awards";
    if (s.phase === "done" && s.post?.champion !== undefined && !seen(s, "title")) return "title";
    return null;
  };
  useEffect(() => { setShow(nextShow()); }, [save.phase, save.id, save.seasonNo]); // eslint-disable-line react-hooks/exhaustive-deps
  // The trophy room (D-144): this person's titles, best records and awards, kept once the season is done.
  useEffect(() => {
    if (save.phase !== "done") return;
    const n = collect(save, pool, (id) => { const c = save.clubs.find((x) => x.id === id); return !!c && runs(save, c, g.account?.id); });
    if (n) g.toast(`${n} new ${n === 1 ? "trophy" : "trophies"} in your trophy room.`);
  }, [save.phase, save.id, save.seasonNo]); // eslint-disable-line react-hooks/exhaustive-deps
  // Online, the commissioner's device plays the days (D-106); everyone else follows along live.
  const boss = commissioner(save, g.account?.id);
  const name = useMemo(() => nameOf(pool), [pool]);
  // A scheduled league catches up on every sim time that has passed (D-100), now and while the page is open.
  const caught = useRef(false);
  // The interval outlives renders: it must read the league as it is now, never a stale copy.
  const live = useRef({ save, g });
  live.current = { save, g };
  useEffect(() => {
    // Any member's device may play what's due (D-118): days are played from their seeds, so every device plays them the same way.
    const tick = () => { if (canCatchUp(live.current.save, live.current.g.account?.id) && !caught.current && live.current.save.phase !== "done" && due(live.current.save) > 0) { caught.current = true; catchUp().finally(() => { caught.current = false; }); } };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [save.id, save.clock?.done, save.phase]);

  if (save.phase === "build") {
    const prev = save.history?.[save.history.length - 1];
    return (
      <div className="wrap section">
        <h1>{save.name}</h1>
        <p className="muted">Season {save.seasonNo ?? 1} hasn't started. Every club is building its roster in the draft room.</p>
        {prev && (
          <div className="board" style={{ margin: "12px 0" }}>
            <div className="px">Last season</div>
            <div style={{ font: "800 28px/1.1 var(--display)", textTransform: "uppercase", color: "var(--amber)", margin: "6px 0" }}>{prev.standings.find((x) => x.club === prev.champion)?.name ?? "No champion"} won season {prev.n}</div>
            <button className="btn small" onClick={() => g.go("leaders")}>Open the record book</button>
          </div>
        )}
        <div className="grid2">
          {save.clubs.map((c) => {
            const last = prev?.standings.find((x) => x.club === c.id);
            return (
              <div key={c.id} className="card flat row" style={{ padding: 10 }}>
                <Pennant color={c.color} abbr={c.abbr} logo={c.logo} />
                <div><b>{c.name}</b><div className="muted small">{c.manager} · {Object.keys(c.slots).length} signed{last ? ` · last season ${last.w}-${last.l}` : ""}</div></div>
              </div>
            );
          })}
        </div>
        {save.online && save.settings.basics.multiClub && g.account && myClubs(save, g.account.id).length > 0 && openClubs(save).length > 0 && (
          <div className="card" style={{ marginTop: 12 }}>
            <h2 style={{ fontSize: 22 }}>Run another club</h2>
            <p className="help">This league lets one person run several clubs. Take an open one: it keeps its CPU roster as a starting point, and you build it in the draft room like your first.</p>
            <div className="row">
              {openClubs(save).map((c) => (
                <button key={c.id} className="btn" onClick={() => {
                  try { void g.commit(claimClub(save, c.id, g.account!.id, myClubs(save, g.account!.id)[0]!.c.manager || g.account!.name || loadProfile()?.name || "Manager")); g.toast(`The ${c.name} are yours too.`); }
                  catch (e) { g.toast(e instanceof Error ? e.message : String(e)); }
                }}><Pennant color={c.color} abbr={c.abbr} logo={c.logo} /> Take the {c.name}</button>
              ))}
            </div>
          </div>
        )}
        <button className="btn go big" style={{ marginTop: 16 }} onClick={() => g.go("draft")}>Go to the draft room</button>
      </div>
    );
  }

  const st = save.season!;
  const total = st.schedule.length;
  const played = st.next;
  const day = st.games[st.games.length - 1]?.day ?? 0;
  const lastDay = st.schedule[st.schedule.length - 1]?.day ?? 0;

  /**
   * Play `days` game days, in chunks so the screen keeps breathing and Stop
   * works (D-152). `until` stops early after the first game day it is true for.
   */
  async function run(days: number, label: string, until?: (cur: LeagueSave, games: StoredGame[]) => string | null) {
    setBusy(label);
    stop.current = false;
    await pause();
    let cur: LeagueSave = save;
    const all: StoredGame[] = [];
    let why: string | null = null;
    const chunk = until ? 1 : 7;
    for (let left = days; left > 0 && cur.phase === "season" && !stop.current && !why; left -= chunk) {
      const r = simulate(cur, pool, data, Math.min(chunk, left));
      cur = r.save;
      all.push(...r.games);
      if (until) why = until(cur, r.games);
      const d = cur.season!.games[cur.season!.games.length - 1]?.day ?? 0;
      setBusy(`${label}: day ${d + 1} of ${lastDay + 1}`);
      await pause();
    }
    await g.commit(cur, all);
    setBusy(null);
    if (cur.phase !== "season") g.toast(cur.phase === "post" ? "The regular season is over. On to the playoffs!" : "The season is over.");
    else if (why) g.toast(why);
    else if (stop.current) g.toast("Stopped. Everything played so far is saved.");
  }
  /** Game days from the next one up to (not including) calendar day `target`. */
  const daysTo = (target: number) => new Set(st.schedule.slice(st.next).map((x) => x.day).filter((x) => x < target)).size;
  const mine = save.clubs.find((c) => runs(save, c, g.account?.id));
  const skips = [
    { id: "mid", label: "The All-Star break", day: Math.round(lastDay * 0.55) },
    ...(save.settings.moves.trades ? [{ id: "dl", label: "The trade deadline", day: deadlineDay(save) }] : []),
    ...(lastDay > 160 ? [{ id: "sep", label: "September 1", day: 153 }] : []),
    { id: "last", label: "The last week", day: lastDay - 6 },
  ].filter((x) => daysTo(x.day) > 0);
  function skipTo(id: string) {
    if (id === "loss" && mine) {
      run(9999, `Playing until the ${mine.name} lose`, (_c, games) => {
        const lost = games.find((x) => (x.summary.home === mine.id && x.summary.homeRuns < x.summary.awayRuns) || (x.summary.away === mine.id && x.summary.awayRuns < x.summary.homeRuns));
        return lost ? `The ${mine.name} lost, ${Math.max(lost.summary.homeRuns, lost.summary.awayRuns)}-${Math.min(lost.summary.homeRuns, lost.summary.awayRuns)}. Stopped there.` : null;
      });
      return;
    }
    if (id === "first" && mine) {
      run(9999, `Playing until the ${mine.name} are in first`, (c) => (table(c.season!)[0]?.club === mine.id ? `The ${mine.name} are in first place.` : null));
      return;
    }
    const t = skips.find((x) => x.id === id);
    if (t) run(daysTo(t.day), `Playing to ${t.label.toLowerCase()}`);
  }
  /** Play every sim time that has passed: game days, then playoff days. */
  async function catchUp() {
    let cur: LeagueSave = live.current.save;
    let left = due(cur);
    if (!left) return;
    const n = left;
    setBusy(`While you were away: ${n} game day${n === 1 ? "" : "s"} to play`);
    await pause();
    const all: StoredGame[] = [];
    while (left > 0 && (cur.phase === "season" || cur.phase === "post")) {
      const before = cur.phase;
      const step = before === "season" ? Math.min(7, left) : 1;
      const r = before === "season" ? simulate(cur, pool, data, step) : simPostDay(cur, pool, data);
      cur = r.save;
      all.push(...r.games);
      left -= step;
      setBusy(`Catching up on the calendar: ${n - left} of ${n} game days`);
      await pause();
    }
    cur = { ...cur, clock: cur.clock ? { ...cur.clock, done: cur.clock.done + n } : cur.clock };
    await live.current.g.commit(cur, all);
    setBusy(null);
    live.current.g.toast(`While you were away, the league played ${n} game day${n === 1 ? "" : "s"}. The wire has the news.`);
  }
  async function post(all: boolean) {
    setBusy(all ? "Playing the playoffs" : "Playing today's games");
    await pause();
    const r = all ? simPostAll(save, pool, data) : simPostDay(save, pool, data);
    await g.commit(r.save, r.games);
    setBusy(null);
  }
  const openBox = async (key: string) => { const x = await g.store.game(key); if (x) setBox(x); else g.toast("That box score wasn't kept."); };

  const t = table(st);
  const d = save.settings.basics.divisions;
  const idxOf = (id: string) => save.clubs.findIndex((c) => c.id === id);
  const anyReal = save.clubs.some((c) => c.real);
  const groups = d > 0 ? Array.from({ length: d }, (_, k) => ({ name: `Division ${String.fromCharCode(65 + k)}`, rows: t.filter((r) => idxOf(r.club) % d === k) })) : [{ name: "Standings", rows: t }];
  const human = new Set(save.clubs.filter((c) => c.human).map((c) => c.id));
  // A series league (no regular season, D-112) shows its playoff games here instead.
  const seriesOnly = save.settings.season.games === 0;
  const recent = (seriesOnly ? save.post?.state.games ?? [] : st.games).map((x, i) => ({ x, i })).slice(-24).reverse();
  // No playoffs (playoffs.teams 0, as in a real season before 1969): the best record takes the pennant.
  const pennantOnly = save.phase === "done" && save.settings.playoffs.teams < 2 && save.settings.season.games > 0;
  const champ = save.post?.champion !== undefined ? save.clubs[save.post.champion] : pennantOnly && t[0] ? save.clubs[idxOf(t[0].club)] ?? null : null;

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div>
          <h1 style={{ fontSize: "clamp(28px,5vw,44px)" }}>{save.name}</h1>
          <div className="muted">{save.phase === "season" ? `Day ${day + 1} of ${lastDay + 1} · ${played} of ${total} games played` : save.phase === "post" ? `Playoffs · ${roundLabel(save.settings.playoffs.rounds.length, save.post!.round)}` : champ ? `Champions: ${champ.name}` : "Season over"}</div>
        </div>
        <div className="row">
          {!boss && save.phase !== "done" && <span className="small muted">{save.clock && save.settings.season.advance === "scheduled" ? "Game days play on the league's schedule whenever anyone in the league has it open. Results show up here live." : "The commissioner plays the days. Results show up here live."}</span>}
          {boss && save.phase === "season" && <>
            <button className="btn go" disabled={!!busy} onClick={() => run(1, "Playing today")}>Play a day</button>
            <button className="btn go" disabled={!!busy} onClick={() => run(7, "Playing the week")}>Play a week</button>
            <button className="btn" disabled={!!busy} onClick={() => run(30, "Playing the month")}>Play a month</button>
            <button className="btn" disabled={!!busy} onClick={() => run(9999, "Playing the rest of the season")}>Play to the end</button>
            <select aria-label="Skip ahead to" disabled={!!busy} value="" onChange={(e) => { if (e.target.value) skipTo(e.target.value); }} style={{ width: "auto" }}>
              <option value="">Skip to…</option>
              {skips.map((x) => <option key={x.id} value={x.id}>{x.label} (day {x.day + 1})</option>)}
              {mine && <option value="loss">Until the {mine.name} lose</option>}
              {mine && <option value="first">Until the {mine.name} are in first</option>}
            </select>
            {[...human].length > 0 && <button className="btn" disabled={!!busy} onClick={() => g.go("live")}>Watch my next game</button>}
          </>}
          {!boss && save.phase === "season" && [...human].length > 0 && <button className="btn" onClick={() => g.go("live")}>Watch my next game</button>}
          {boss && save.phase === "post" && <>
            <button className="btn go" disabled={!!busy} onClick={() => post(false)}>Play a day</button>
            <button className="btn" disabled={!!busy} onClick={() => post(true)}>Play the playoffs</button>
          </>}
        </div>
      </div>
      {busy && <div className="board" role="status" style={{ marginTop: 10 }}><div className="spread"><span className="px">{busy}…</span><button className="btn small" onClick={() => { stop.current = true; }}>Stop</button></div><div className="meter" style={{ marginTop: 8 }}><i style={{ position: "absolute", inset: 0, width: `${(played / Math.max(1, total)) * 100}%`, background: "var(--amber)" }} /></div></div>}
      {boss && (save.phase === "season" || save.phase === "post") && <Calendar save={save} busy={!!busy} lastDay={lastDay} day={day} />}
      {save.clubs.filter((c) => c.human && c.real?.w !== undefined).map((c) => {
        const r = t.find((x) => x.club === c.id);
        if (!r || r.w + r.l === 0) return null;
        const games = c.real!.w! + c.real!.l!, pace = Math.round((r.w / (r.w + r.l)) * games), d = pace - c.real!.w!;
        const over = r.w + r.l >= save.settings.season.games;
        return (
          <div key={c.id} className="board" style={{ marginTop: 12 }}>
            <div className="px">You vs history</div>
            <div style={{ font: "800 24px/1.15 var(--display)", textTransform: "uppercase", marginTop: 6 }}>
              {c.name}: {r.w}-{r.l}{over ? "" : `, on pace for ${pace} wins`}
            </div>
            <div className="muted">The real {c.real!.year} club went {c.real!.w}-{c.real!.l}. {over ? (r.w > c.real!.w! ? `You beat history by ${r.w - c.real!.w!} wins.` : r.w === c.real!.w! ? "You matched history exactly." : `History wins by ${c.real!.w! - r.w}.`) : d > 0 ? `${d} wins better so far.` : d < 0 ? `${-d} wins behind so far.` : "Dead even so far."}</div>
          </div>
        );
      })}
      {champ && <div className="board" style={{ marginTop: 12, textAlign: "center" }}><Trophy kind="cup" size={72} /><div className="px">{pennantOnly ? "Pennant winners" : "World champions"}</div><div style={{ font: "900 clamp(32px,6vw,56px)/1 var(--display)", textTransform: "uppercase", color: "var(--amber)", margin: "8px 0" }}>{champ.name}</div><div className="muted">{champ.manager}</div><div className="row" style={{ justifyContent: "center", marginTop: 8 }}>{!pennantOnly && <button className="btn small" onClick={() => setShow("title")}>Relive the title</button>}{save.settings.season.games > 0 && <button className="btn small" onClick={() => setShow("awards")}>Awards night</button>}</div>{save.phase === "done" && g.pool && <div style={{ marginTop: 10 }}><RecapButton save={save} rec={() => seasonRecord(save, g.pool!)} mine={save.clubs.find((c) => runs(save, c, g.account?.id))?.id} /></div>}</div>}
      {save.phase === "done" && (boss ? <NextSeason save={save} /> : <p className="muted">The commissioner starts the next season.</p>)}

      <div className="hub">
        <div className="stack">
          {save.post && <Bracket save={save} />}
          {!seriesOnly && groups.map((gr) => (
            <section key={gr.name}>
              <h2 style={{ fontSize: 24 }}>{gr.name}</h2>
              <div className="scroll">
                <table className="t">
                  <thead><tr><th className="l">Club</th><th>W</th><th>L</th><th>Pct</th><th>GB</th><th>RS</th><th>RA</th><th>Diff</th><th>Home</th>{anyReal && <th title="The club's real record that season, and where this season's pace puts it against that">Real</th>}<th className="l">Last 10</th></tr></thead>
                  <tbody>
                    {gr.rows.map((r) => {
                      const c = save.clubs[idxOf(r.club)]!;
                      const top = gr.rows[0]!;
                      const gb = ((top.w - r.w) + (r.l - top.l)) / 2;
                      return (
                        <tr key={r.club} className={human.has(r.club) ? "me" : ""}>
                          <td className="name"><span className="row" style={{ flexWrap: "nowrap" }}><Pennant color={c.color} abbr={c.abbr} logo={c.logo} />{c.name}</span></td>
                          <td>{r.w}</td><td>{r.l}</td><td>{r.pct.toFixed(3).replace(/^0/, "")}</td><td>{gb === 0 ? "–" : gb.toFixed(1)}</td>
                          <td>{r.rs}</td><td>{r.ra}</td><td style={{ color: r.rs - r.ra > 0 ? "var(--good)" : r.rs - r.ra < 0 ? "var(--seam)" : undefined }}>{r.rs - r.ra > 0 ? "+" : ""}{r.rs - r.ra}</td>
                          <td>{r.homeW}-{r.homeL}</td>
                          {anyReal && <td>{c.real?.w !== undefined && c.real.l !== undefined ? <RealPace w={r.w} l={r.l} realW={c.real.w} realL={c.real.l} /> : "–"}</td>}
                          <td className="l" style={{ letterSpacing: 1 }}>{r.last.map((x, i) => <span key={i} style={{ color: x === "W" ? "var(--good)" : x === "L" ? "var(--seam)" : undefined }}>{x}</span>)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <RaceChart games={st.games} mine={human} clubs={gr.rows.map((r) => save.clubs[idxOf(r.club)]!)} />
            </section>
          ))}
          {save.phase === "done" || save.phase === "post" ? <Awards save={save} /> : null}
        </div>
        <div className="stack">
          <section>
            <div className="spread"><h2 style={{ fontSize: 24 }}>Scores</h2>{recent.length > 0 && <button className="btn small" onClick={() => g.go("scores")}>Every game</button>}</div>
            {!recent.length && <p className="muted">No games yet. {seriesOnly ? "Play a game to get the series going." : "Play a day to get started."}</p>}
            <div className="scores">
              {recent.map(({ x, i }) => {
                const A = save.clubs[idxOf(x.away)]!, H = save.clubs[idxOf(x.home)]!;
                return (
                  <button key={i} className="score" onClick={() => openBox(`${save.id}:${seriesOnly ? "p" : "r"}:${i}`)} aria-label={`${A.name} ${x.awayRuns}, ${H.name} ${x.homeRuns}: box score`}>
                    <small>Day {x.day + 1}{x.innings !== 9 ? ` · ${x.innings} inn` : ""}</small>
                    <div className={`ln ${x.awayRuns < x.homeRuns ? "lose" : ""}`}><b>{A.name}</b><span>{x.awayRuns}</span></div>
                    <div className={`ln ${x.homeRuns < x.awayRuns ? "lose" : ""}`}><b>{H.name}</b><span>{x.homeRuns}</span></div>
                  </button>
                );
              })}
            </div>
          </section>
          <section>
            <h2 style={{ fontSize: 24 }}>The wire</h2>
            <ul className="news">
              {save.news.slice(0, 40).map((n, i) => <li key={i} className={n.kind}><small>Day {n.day + 1}</small>{n.text}</li>)}
            </ul>
          </section>
        </div>
      </div>
      {box && <Sheet title="Box score" onClose={() => setBox(null)} wide><BoxScore game={box} save={save} name={name} /></Sheet>}
      {show === "awards" && <AwardsNight save={save} pool={pool} onClose={() => setShow(nextShow())} />}
      {show === "title" && <Champions save={save} pool={pool} onClose={() => setShow(nextShow())} />}
    </div>
  );
}

/** The league calendar: when the next games are, and the pace. */
function Calendar({ save, busy, lastDay, day }: { save: LeagueSave; busy: boolean; lastDay: number; day: number }) {
  const g = useGame();
  const s = save.settings.season;
  const scheduled = s.advance === "scheduled" && !!save.clock;
  const next = scheduled ? nextSlot(Date.now(), s.simHours, save.clock?.tz) : null;
  const left = save.phase === "season" ? Math.max(0, lastDay - day) : 0;
  const when = (d: Date) => d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
  const setPace = (perDay: number | null) => {
    const settings = structuredClone(save.settings);
    if (perDay === null) {
      settings.season.advance = "manual";
      g.commit({ ...save, settings, clock: undefined });
      g.toast("The calendar is paused: play days, weeks or months by hand.");
      return;
    }
    settings.season.advance = "scheduled";
    settings.season.simsPerDay = perDay;
    settings.season.simHours = spreadHours(perDay);
    g.commit({ ...save, settings, clock: { start: Date.now(), done: 0, tz: new Date().getTimezoneOffset() } });
    g.toast(`The league now plays ${perDay === 1 ? "one game day a day" : `${perDay} game days a day`}.`);
  };
  const current = scheduled ? PACES.find((p) => p.perDay === s.simsPerDay && s.simHours.join() === spreadHours(p.perDay).join()) : undefined;
  return (
    <div className="board calendar" style={{ marginTop: 12 }}>
      <div className="spread">
        <span className="px">League calendar</span>
        {scheduled && next ? <span className="vt" style={{ fontSize: 24 }}>Next games {when(next)}</span> : <span className="vt" style={{ fontSize: 24 }}>Manual: press play</span>}
      </div>
      <p style={{ margin: "6px 0" }}>
        {scheduled
          ? <>Plays {s.simsPerDay === 1 ? "one game day a day" : `${s.simsPerDay} game days a day`} at {s.simHours.map((h) => `${h % 12 || 12}${h < 12 ? " AM" : " PM"}`).join(", ")} (this device's time). {left > 0 && <>At this pace the regular season ends around {finishAt(left, save.settings).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.</>} The buttons above play ahead now.</>
          : <>Nothing plays until you press a button: a day, a week, a month or the rest at once. Or put the league on a schedule.</>}
      </p>
      <div className="row">
        {PACES.map((p) => <button key={p.perDay} className="chip" disabled={busy} aria-pressed={current?.perDay === p.perDay} title={p.help} onClick={() => setPace(p.perDay)}>{p.label}</button>)}
        <button className="chip" disabled={busy} aria-pressed={!scheduled} onClick={() => setPace(null)}>Manual</button>
      </div>
    </div>
  );
}

function Bracket({ save }: { save: LeagueSave }) {
  const post = save.post!;
  const rounds = save.settings.playoffs.rounds.length;
  const byRound = Array.from({ length: post.round + 1 }, (_, r) => post.series.filter((x) => x.round === r));
  return (
    <section>
      <h2 style={{ fontSize: 24 }}>Playoffs</h2>
      <div className="row" style={{ alignItems: "stretch" }}>
        {byRound.map((list, r) => (
          <div key={r} className="stack" style={{ flex: "1 1 200px" }}>
            <div className="label">{roundLabel(rounds, r)}</div>
            {list.map((x, i) => {
              const A = save.clubs[x.a]!, B = save.clubs[x.b]!;
              const won = (k: number) => x.winner === k;
              return (
                <div key={i} className="board" style={{ padding: "8px 10px" }}>
                  <div className="spread"><span style={{ opacity: x.winner !== undefined && !won(x.a) ? 0.6 : 1 }}>{x.seedA}. {A.name}</span><span className="vt" style={{ fontSize: 26 }}>{x.winsA}</span></div>
                  <div className="spread"><span style={{ opacity: x.winner !== undefined && !won(x.b) ? 0.6 : 1 }}>{x.seedB}. {B.name}</span><span className="vt" style={{ fontSize: 26 }}>{x.winsB}</span></div>
                  <small className="px" style={{ color: "#b9b29c" }}>Best of {x.bestOf}</small>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function Awards({ save }: { save: LeagueSave }) {
  const g = useGame();
  const [night, setNight] = useState(false);
  const [list, setList] = useState<ReturnType<typeof awards>>([]);
  useEffect(() => { setList(awards(save, g.pool!)); }, [save.season, g.pool]);
  if (!list.length) return null;
  return (
    <section>
      <div className="spread"><h2 style={{ fontSize: 24 }}>Awards</h2><button className="btn small" onClick={() => setNight(true)}>Awards night</button></div>
      {night && <AwardsNight save={save} pool={g.pool!} onClose={() => setNight(false)} />}
      <div className="grid2" style={{ gap: 10 }}>
        {list.map((a) => (
          <div key={a.title} className="card flat award-card">
            <Trophy kind={trophyFor(a.title)} size={40} />
            <div className="label">{a.title}</div>
            <div style={{ font: "900 24px var(--display)", textTransform: "uppercase" }}>{a.who}</div>
            <div className="muted small">{a.club} · {a.line}</div>
            <p className="help" style={{ marginBottom: 0 }}>{a.why}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The season is over: archive it and open the next one with the same clubs (D-101). */
function NextSeason({ save }: { save: LeagueSave }) {
  const g = useGame();
  const [rebuild, setRebuild] = useState(true);
  const [busy, setBusy] = useState(false);
  const n = (save.seasonNo ?? 1) + 1;
  const dynasty = isDynasty(save.settings);
  async function go() {
    setBusy(true);
    try {
      const pool = g.pool!, data = g.data!;
      if (dynasty) {
        // A dynasty (D-163): everyone ages a year, some retire, the rookie class is scouted, and the CPU clubs draft and fill.
        g.working(`Season ${n}: everyone grows a year older`);
        await new Promise((r) => setTimeout(r, 30));
        let next = openDynastySeason(save, pool, data);
        g.working(`Season ${n}: pricing the grown and drafted players`);
        const fresh = await g.preparePool(next, data);
        next = cpuOffseason(runCpuPicks(next, fresh), fresh, data.teams);
        g.working(null);
        await g.commit(next);
        g.toast(`Season ${n} is open: the rookie draft is in the draft room.`);
        g.go("draft");
        return;
      }
      let next = nextSeason(save, pool, { rebuildCpu: rebuild });
      if (rebuild) next = await cpuBuildAsync(next, pool, data.teams, (k, m) => g.working(`The CPU clubs rebuild for season ${n}: ${k + 1} of ${m}`));
      g.working(null);
      await g.commit(next);
      g.toast(`Season ${n} is open. This season is in the record book (Stats, Record book).`);
      g.go("draft");
    } finally { g.working(null); setBusy(false); }
  }
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2 style={{ fontSize: 24 }}>Run it back: season {n}</h2>
      {dynasty ? (
        <p className="help">This season goes into the record book. Then the offseason: every player is a year older and grows or slips by his own arc, some veterans retire, and a class of made-up rookies is scouted for the rookie draft (worst record picks first). Your roster carries over{save.settings.dynasty.carry === "keepers" ? ` (you keep ${save.settings.dynasty.keepers})` : ""}, and you can fill the holes in the draft room before Opening Day.</p>
      ) : <>
        <p className="help">This season goes into the league's record book (champion, standings, awards, leaders). The same clubs, settings and parks start season {n}; your roster stays as it is and you can change all of it in the draft room before Opening Day.</p>
        <label className="check"><input type="checkbox" checked={rebuild} onChange={(e) => setRebuild(e.target.checked)} />CPU clubs build new rosters (off: they keep this season's)</label>
      </>}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn go" disabled={busy} onClick={go}>{busy ? "Opening season " + n + "…" : `Start season ${n}`}</button>
        <button className="btn" onClick={() => g.go("leaders")}>Final stats and awards</button>
      </div>
    </div>
  );
}

/** A real club's real record, and this season's pace against it (D-161): "110-44 · -6" is on pace for six fewer wins. */
function RealPace({ w, l, realW, realL }: { w: number; l: number; realW: number; realL: number }) {
  const played = w + l;
  const pace = played ? Math.round((w / played) * (realW + realL)) : null;
  const d = pace === null ? 0 : pace - realW;
  return (
    <span title={pace === null ? `${realW}-${realL} for real` : `${realW}-${realL} for real; on pace for ${pace} wins over ${realW + realL} games`}>
      {realW}-{realL}{pace !== null && <span className="small" style={{ color: d > 0 ? "var(--good)" : d < 0 ? "var(--seam)" : undefined }}> {d > 0 ? "+" : d < 0 ? "−" : "±"}{Math.abs(d)}</span>}
    </span>
  );
}
