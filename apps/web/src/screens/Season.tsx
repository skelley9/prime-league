/**
 * The season hub: play a day, a week or the rest; standings, scores, the
 * news wire, then the playoff bracket and the awards.
 */
import { OnThisDate } from "../ui/Almanac.js";
import { Offseason } from "../ui/Offseason.js";
import { RivalryBoard, RivalTag } from "../ui/Rivals.js";
import { HomeTowns } from "../ui/HomeTowns.js";
import { divName, divOf } from "../game/rivals.js";
import { magic, racesOf, settled, type Fate } from "../game/race.js";
import { RaceChart } from "../ui/RaceChart.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { howLong, nicknameOf, spreadHours } from "@prime/league";
import { due, finishAt, localHours, nextSlot, PACES } from "../game/clock.js";
import { askTime, siteNow } from "../game/version.js";
import { table } from "@prime/season";
import { useGame } from "../App.js";
import { cpuBuildAsync, cpuDraftsLast, nameOf, nextPostGames, roundLabel, simPostAll, simPostDay, simPostRound, simulate, type StoredGame } from "../game/league.js";
import { clubGame, playAndWatch, playAndWatchStars, watchReplay } from "./Live.js";
import { seasonNews, springNews, whose, type LeagueSave } from "../game/model.js";
import { awards } from "../game/stats.js";
import { whole } from "../game/format.js";
import { deadlineDay, tradeDays } from "../game/moves.js";
import { inbox, onClock, type Trade } from "../game/inbox.js";
import { cardLabel } from "../game/rules.js";
import { runBy, runLine } from "../game/skippers.js";
import { BoxScore } from "../ui/BoxScore.js";
import { Go } from "../ui/Go.js";
import { OpeningDay } from "../ui/OpeningDay.js";
import { NextGame } from "../ui/NextGame.js";
import { AllStarCard } from "../ui/AllStars.js";
import { starDays, starFresh, starGame, starScore } from "../game/allstar.js";
import { Since } from "../ui/Since.js";
import { startFrom } from "../game/since.js";
import { drawn } from "../ui/drawn.js";
import { ClubName, Confirm, Pennant, Sheet } from "../ui/kit.js";
import { welcomed, welcomeFor } from "./Join.js";
import { nextSeason, seasonRecord } from "../game/history.js";
import { cpuOffseason, isDynasty, openDynastySeason, runCpuPicks } from "../game/dynasty.js";
import { RecapButton } from "../ui/Recap.js";
import { claimClub, commissioner, mineIds, myClubs, openClubs, runs } from "../online/merge.js";
import { gameAt } from "../online/games.js";
import { loadProfile } from "../game/profile.js";
import { AwardList, AwardsNight, Champions, seen } from "../ui/Ceremony.js";
import { collect, collectHall, collectRookies } from "../game/room.js";
import { Trophy, trophyFor } from "../ui/Trophy.js";

const pause = () => new Promise((r) => setTimeout(r, 0));
/** Why nothing was played: an online league is only ever played on top of what the server has (D-191). */
/** Why a day wasn't played: an online league looks at the server first, so two people never play the same one (D-191). */
export const noServer = () => (navigator.onLine === false ? "There's no signal, so nothing was played. An online league needs one to play its days: try again when you're back." : "The league server isn't answering, so nothing was played. Check your connection and try again.");

/** Who may play scheduled days that are due: the commissioner, or online any member with a club (D-118). */
const canCatchUp = (s: LeagueSave, uid: string | null | undefined) => commissioner(s, uid) || (!!s.online && !!uid && myClubs(s, uid).length > 0);

export function Season() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [busy, setBusyLine] = useState<string | null>(null);
  // How far along a long job is, 0 to 1; undefined when it isn't counted.
  const [share, setShare] = useState<number | undefined>(undefined);
  const setBusy = (line: string | null, done?: number) => { setBusyLine(line); setShare(done); };
  const stop = useRef(false);
  const [sure, setSure] = useState<{ what: string; play: () => void } | null>(null);
  const [welcome, setWelcome] = useState(() => welcomeFor(save.id, "season"));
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
  // Rookie moments (D-185): your rookies' firsts go to the trophy room as they happen.
  useEffect(() => {
    const k = collectRookies(save, pool, (id) => { const c = save.clubs.find((x) => x.id === id); return !!c && runs(save, c, g.account?.id); });
    if (k.length) g.toast(k.length === 1 ? `${k[0]!.title}: ${k[0]!.who}. Kept in your trophy room.` : `${k.length} rookie moments kept in your trophy room.`);
  }, [save.moments?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // A plaque in the league's Hall of Fame (D-207) hangs in the trophy room too.
  useEffect(() => {
    const k = collectHall(save, (id) => { const c = save.clubs.find((x) => x.id === id); return !!c && runs(save, c, g.account?.id); });
    if (k.length) g.toast(k.length === 1 ? `${k[0]!.who} is in the Hall of Fame. A copy of the plaque hangs in your trophy room.` : `${k.length} of yours are in the Hall of Fame. Their plaques hang in your trophy room too.`);
  }, [save.hall?.length]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const tick = () => { if (canCatchUp(live.current.save, live.current.g.account?.id) && !caught.current && live.current.save.phase !== "done" && due(live.current.save, siteNow()) > 0) { caught.current = true; catchUp().finally(() => { caught.current = false; }); } };
    // By the site's clock (D-209): a phone that runs fast doesn't play a friends' league ahead of its time.
    let on = true;
    void (save.online && save.clock ? askTime() : Promise.resolve()).then(() => { if (on) tick(); });
    const t = setInterval(tick, 30_000);
    return () => { on = false; clearInterval(t); };
  }, [save.id, save.clock?.done, save.phase]);

  if (save.phase === "build") {
    const prev = save.history?.[save.history.length - 1], into = (save.hall ?? []).filter((h) => h.season === prev?.n);
    const dr = save.dyn?.draft, up = dr && save.clubs.find((c) => c.id === dr.order[dr.picks.length]), turn = onClock(save, g.account?.id);
    const rookies = !dr || !up ? "" : turn ? `you're on the clock with pick ${turn.pick} of ${turn.of}` : `${up.human ? up.manager : `the ${up.name}`} ${up.human ? "is" : "are"} on the clock with pick ${dr.picks.length + 1} of ${dr.order.length}`;
    return (
      <div className="wrap section">
        <h1>{save.name}</h1>
        <p className="muted">Season {save.seasonNo ?? 1} hasn't started. {rookies ? `The rookie draft is on: ${rookies}.` : prev ? "Last season's rosters came back, and every manager can change theirs in the draft room." : "Every club is building its roster in the draft room."}</p>
        <button className="btn go big" onClick={() => g.go("draft")}>{turn ? "Make your pick" : "Go to the draft room"}</button>
        <OpeningDay save={save} boss={boss} />
        <OnThisDate save={save} day={0} />
        {prev && (
          <div className="board" style={{ margin: "12px 0" }}>
            <div className="px">Last season</div>
            <div style={{ font: "800 28px/1.1 var(--display)", textTransform: "uppercase", color: "var(--amber)", margin: "6px 0" }}>{prev.standings.find((x) => x.club === prev.champion)?.name ?? "No champion"} won season {prev.n}</div>
            {into.length > 0 && <p style={{ margin: "0 0 10px" }}>Into the Hall of Fame: {into.map((h, k) => <span key={h.key}>{k ? (k === into.length - 1 ? " and " : ", ") : ""}<b>{h.name}</b> ({h.clubs[0]})</span>)}.</p>}
            <button className="btn small" onClick={() => g.go("leaders")}>Open the record book</button>
          </div>
        )}
        <div className="campers">
          {save.clubs.map((c) => {
            const last = prev?.standings.find((x) => x.club === c.id);
            return (
              <div key={c.id} className="card flat row" style={{ padding: 10, flexWrap: "nowrap" }}>
                <Pennant color={c.color} abbr={c.abbr} logo={c.logo} />
                <div style={{ minWidth: 0 }}><b>{c.name}</b><div className="muted small">{runLine(save, c, g.pool)}{save.online && c.uid && (c.ready ? <b style={{ color: "var(--good)" }}> · done</b> : " · still drafting")} · {Object.keys(c.slots).length} signed{last && <span style={{ whiteSpace: "nowrap" }}> · last season {last.w}-{last.l}</span>}</div></div>
              </div>
            );
          })}
        </div>
        <Offseason save={save} />
        <HomeTowns save={save} boss={boss} />
        <RivalryBoard save={save} />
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
    const now = await g.fresh();
    if (!now) { setBusy(null); g.toast(noServer()); return; }
    startFrom(now, "played");
    let cur: LeagueSave = now;
    const all: StoredGame[] = [];
    let why: string | null = null;
    const chunk = until ? 1 : 7;
    for (let left = days; left > 0 && cur.phase === "season" && !stop.current && !why; left -= chunk) {
      const r = simulate(cur, pool, data, Math.min(chunk, left));
      cur = r.save;
      all.push(...r.games);
      if (until) why = until(cur, r.games);
      const d = cur.season!.games[cur.season!.games.length - 1]?.day ?? 0;
      setBusy(`${label}: day ${d + 1} of ${lastDay + 1}`, (d + 1) / (lastDay + 1));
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
  // Other people's clubs in an online league: playing far ahead takes the games out of their hands, so ask first (D-191).
  // First in its own race: with divisions, the league's best record is somebody else's business (D-205).
  const race = mine && racesOf(save).find((x) => x.clubs.includes(mine.id))?.clubs;
  const leads = (s: LeagueSave) => !!mine && table(s.season!, (id) => !race || race.includes(id))[0]?.club === mine.id;
  const others = save.online ? [...new Set(save.clubs.filter((c) => c.uid && c.uid !== g.account?.id).map((c) => c.manager))] : [];
  const ahead = (what: string, play: () => void) => { if (others.length) setSure({ what, play }); else play(); };
  const stars = starDays(save);
  const skips = [
    // The halfway point is the All-Star Game's night, in a league that has one (D-206).
    stars ? { id: "mid", label: "The All-Star Game", day: stars.game } : { id: "mid", label: "The halfway point", day: Math.round((lastDay + 1) / 2) },
    ...(save.settings.moves.trades ? [{ id: "dl", label: "The trade deadline", day: deadlineDay(save) }] : []),
    ...(lastDay > 160 ? [{ id: "sep", label: "September 1", day: 153 }] : []),
    { id: "last", label: "The last week", day: lastDay - 6 },
  ].filter((x) => daysTo(x.day) > 0);
  function skipTo(id: string) {
    if (id === "month") { ahead("a month", () => void run(30, "Playing the month")); return; }
    if (id === "end") { ahead("the rest of the season", () => void run(9999, "Playing the rest of the season")); return; }
    if (id === "loss" && mine) {
      run(9999, `Playing until the ${mine.name} lose`, (_c, games) => {
        const lost = games.find((x) => (x.summary.home === mine.id && x.summary.homeRuns < x.summary.awayRuns) || (x.summary.away === mine.id && x.summary.awayRuns < x.summary.homeRuns));
        return lost ? `The ${mine.name} lost, ${Math.max(lost.summary.homeRuns, lost.summary.awayRuns)}-${Math.min(lost.summary.homeRuns, lost.summary.awayRuns)}. Stopped there.` : null;
      });
      return;
    }
    if (id === "first" && mine) {
      run(9999, `Playing until the ${mine.name} are in first`, (c) => (leads(c) ? `The ${mine.name} are in first place.` : null));
      return;
    }
    const t = skips.find((x) => x.id === id);
    const n = t ? daysTo(t.day) : 0;
    if (t) (n > 7 ? ahead : (_w: string, f: () => void) => f())(`${n} game days, to ${t.label.toLowerCase()}`, () => void run(n, `Playing to ${t.label.toLowerCase()}`));
  }
  /** Play every sim time that has passed: game days, then playoff days. */
  async function catchUp() {
    // Someone else's device (or the league clock) may have played these days already: look first (D-191).
    const now = await live.current.g.fresh();
    if (!now) return;
    let cur: LeagueSave = now;
    let left = due(cur, siteNow());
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
      setBusy(`Catching up on the calendar: ${n - left} of ${n} game days`, (n - left) / n);
      await pause();
    }
    cur = { ...cur, clock: cur.clock ? { ...cur.clock, done: cur.clock.done + n } : cur.clock };
    await live.current.g.commit(cur, all);
    setBusy(null);
    // Someone with a club here gets the card (D-195); anyone else gets a word.
    if (!mineIds(cur, live.current.g.account?.id).size) live.current.g.toast(`While you were away, the league played ${n} game day${n === 1 ? "" : "s"}. The wire has the news.`);
  }
  async function post(how: "day" | "round" | "all") {
    setBusy(how === "all" ? "Playing the playoffs" : how === "round" ? "Playing the round" : "Playing today's games");
    await pause();
    const now = await g.fresh();
    if (!now) { setBusy(null); g.toast(noServer()); return; }
    startFrom(now, "played");
    const r = how === "all" ? simPostAll(now, pool, data) : how === "round" ? simPostRound(now, pool, data) : simPostDay(now, pool, data);
    await g.commit(r.save, r.games);
    setBusy(null);
  }
  const openBox = async (key: string) => { const x = await gameAt(g.store, save, g.account, key); if (x) setBox(x); else g.toast(save.online && !g.account ? "That game was played on another device. Sign in to open it." : "That box score wasn't kept."); };

  const t = table(st);
  const d = save.settings.basics.divisions;
  const idxOf = (id: string) => save.clubs.findIndex((c) => c.id === id);
  const anyReal = save.clubs.some((c) => c.real);
  const groups = d > 0 ? Array.from({ length: d }, (_, k) => ({ name: divName(save, k), rows: table(st, (id) => divOf(save, idxOf(id)) === k) })) : [{ name: "Standings", rows: t }];
  const wire = seasonNews(save), spring = springNews(save, wire);
  // What is settled, the way a paper marks its standings (D-205); once the season is over, who got in.
  const fate = settled(save), chase = save.phase === "season" ? magic(save, st).filter((m) => m.n <= 30) : [];
  const mark: Record<Fate, [string, string]> = { won: ["y", d > 0 && save.settings.playoffs.teams > 1 ? "won the division" : save.settings.playoffs.teams > 1 ? "finished first" : "won the pennant"], in: ["x", "in the playoffs"], out: ["e", "out of the race"] };
  // "Mine" is this person's clubs (D-191); online, a friend's club shows its manager instead.
  const human = mineIds(save, g.account?.id);
  const friends = new Set(save.online ? save.clubs.filter((c) => c.uid && !human.has(c.id)).map((c) => c.id) : []);
  const lastGame = human.size ? clubGame(save, human) : undefined;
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
          {save.phase === "season" && <OnThisDate save={save} day={day} />}
        </div>
        <div className="row">
          {boss && save.phase === "season" && <>
            <button className="btn go" disabled={!!busy} onClick={() => run(1, "Playing today")}>Play a day</button>
            <button className="btn go" disabled={!!busy} onClick={() => run(7, "Playing the week")}>Play a week</button>
            <select aria-label="Play ahead" disabled={!!busy} value="" onChange={(e) => { if (e.target.value) skipTo(e.target.value); }} style={{ width: "auto", flex: "0 1 132px" }}>
              <option value="">Play ahead…</option>
              <option value="month">A month</option>
              {skips.map((x) => <option key={x.id} value={x.id}>To {x.label.replace(/^The/, "the")} (day {x.day + 1})</option>)}
              {mine && <option value="loss">Until the {mine.name} lose</option>}
              {mine && !leads(save) && <option value="first">Until the {mine.name} are in first</option>}
              <option value="end">The rest of the season</option>
            </select>
            {[...human].length > 0 && <button className="btn" disabled={!!busy} onClick={() => { playAndWatch(); g.go("live"); }}>{save.online ? "Play a day and watch my game" : "Watch my next game"}</button>}
          </>}
          {save.online && lastGame && <button className={`btn${boss ? "" : " go"}`} disabled={!!busy} onClick={() => { watchReplay(lastGame); g.go("live"); }}>Watch my last game</button>}
          {boss && save.phase === "post" && <>
            <button className="btn go" disabled={!!busy} onClick={() => { const mineNext = nextPostGames(save).find((x) => human.has(save.clubs[x.home]!.id) || human.has(save.clubs[x.away]!.id)); playAndWatch(mineNext ? save.clubs[mineNext.home]!.id : undefined); g.go("live"); }}>{save.online ? "Play a day and watch" : "Watch the next game"}</button>
            <button className="btn go" disabled={!!busy} onClick={() => post("day")}>Play a day</button>
            <button className="btn" disabled={!!busy} onClick={() => post("round")}>Play the {roundLabel(save.settings.playoffs.rounds.length, save.post!.round).toLowerCase()}</button>
            <button className="btn" disabled={!!busy} onClick={() => ahead("the rest of the playoffs", () => void post("all"))}>Play the rest</button>
          </>}
        </div>
      </div>
      {busy && <div className="board" role="status" style={{ marginTop: 10 }}><div className="spread"><span className="px">{busy}…</span><button className="btn small" onClick={() => { stop.current = true; }}>Stop</button></div><div className="meter" style={{ marginTop: 8 }}><i style={{ position: "absolute", inset: 0, width: `${(share ?? played / Math.max(1, total)) * 100}%`, background: "var(--amber)" }} /></div></div>}
      {sure && <Confirm title={`Play ${sure.what}?`} yes="Play it" onNo={() => setSure(null)} onYes={() => { setSure(null); sure.play(); }}
        body={`It plays for everyone in the league: ${others.length > 3 ? `${others.length} other managers` : others.length > 1 ? `${others.slice(0, -1).join(", ")} and ${others.at(-1)}` : others[0]} can't set a lineup, make a move or answer a trade for those games. You can stop it part way.`} />}
      {welcome && mine && save.phase === "season" && (
        <div className="board welcome" role="region" aria-label="Welcome">
          <span className="px">Welcome to {save.name}</span>
          <p><b>The {mine.name} are yours.</b> They come with their record and roster. From here on you run them:</p>
          <ul>
            <li><Go to="draft">Look over your roster</Go>. Tap a name for his card.</li>
            <li><Go to="manager">Set the lineup, the rotation and the bullpen</Go>, or leave it all on Recommended.</li>
            <li><Go to="moves">Trade with a friend or sign a free agent</Go>.</li>
            {!mine.real && <li><Go to="studio">Make it look like you</Go>: name, colors, logo, uniforms, radio voice, town and ballpark.</li>}
          </ul>
          <button className="btn small" style={{ marginTop: 10 }} onClick={() => { welcomed(); setWelcome(false); }}>Got it</button>
        </div>
      )}
      <Waiting save={save} />
      {!busy && <Since save={save} name={name} onBox={openBox} />}
      {!busy && <NextGame save={save} boss={boss} first={!welcome} />}
      <AllStarCard save={save} onBox={openBox} onWatch={(key) => { watchReplay(key); g.go("live"); }} onTonight={boss && !busy ? () => { playAndWatchStars(); g.go("live"); } : undefined} />
      {(save.phase === "season" || save.phase === "post") && <Calendar save={save} boss={boss} busy={!!busy} lastDay={lastDay} day={day} />}
      {save.clubs.filter((c) => runs(save, c, g.account?.id) && c.real?.w !== undefined).map((c) => {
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
            <div className="muted">{c.real!.mgr ? `${whose(c.real!.mgr)} real` : "The real"} {c.real!.year} club went {c.real!.w}-{c.real!.l}. {over ? (r.w > c.real!.w! ? `You beat history by ${r.w - c.real!.w!} wins.` : r.w === c.real!.w! ? "You matched history exactly." : `History wins by ${c.real!.w! - r.w}.`) : d > 0 ? `${d} wins better so far.` : d < 0 ? `${-d} wins behind so far.` : "Dead even so far."}</div>
          </div>
        );
      })}
      {champ && <div className="board" style={{ marginTop: 12, textAlign: "center" }}><Trophy kind="cup" size={72} /><div className="px">{pennantOnly ? "Pennant winners" : "World champions"}</div><div style={{ font: "900 clamp(32px,6vw,56px)/1 var(--display)", textTransform: "uppercase", color: "var(--amber)", margin: "8px 0" }}>{champ.name}</div><div className="muted">{runBy(save, champ, g.pool!)}</div><div className="row" style={{ justifyContent: "center", marginTop: 8 }}>{!pennantOnly && <button className="btn small" onClick={() => setShow("title")}>Relive the title</button>}{save.settings.season.games > 0 && <button className="btn small" onClick={() => setShow("awards")}>Awards night</button>}</div>{save.phase === "done" && g.pool && <div style={{ marginTop: 10 }}><RecapButton save={save} rec={() => seasonRecord(save, g.pool!)} mine={save.clubs.find((c) => runs(save, c, g.account?.id))?.id} /></div>}</div>}
      {save.phase === "done" && (boss ? <NextSeason save={save} /> : <p className="muted" style={{ marginTop: 14 }}>The commissioner starts the next season. It opens here by itself.</p>)}

      <div className="hub feuds">
        <div className="stack">
          {save.post && <Bracket save={save} boss={boss && !busy} onBox={openBox} onWatch={(id) => { playAndWatch(id); g.go("live"); }} />}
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
                          <td className="name"><span className="row" style={{ flexWrap: "nowrap" }}><Pennant color={c.color} abbr={c.abbr} logo={c.logo} /><span>{fate.has(c.id) && <b className={`fate ${fate.get(c.id)}`} title={mark[fate.get(c.id)!][1]}>{mark[fate.get(c.id)!][0]}-{"\u2060"}</b>}<ClubName name={c.name} />{save.online && c.uid && <small className="who-runs">{human.has(c.id) ? "You" : c.manager}</small>}</span></span></td>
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
              {gr.rows.some((r, i) => i > 0 && r.pct === gr.rows[i - 1]!.pct && r.w + r.l > 0) && <p className="help">Same record: {st.settings.ties === "headToHead" ? "the games between the clubs decide, then run difference" : "run difference decides"}.</p>}
              {chase.filter((m) => gr.rows.some((r) => r.club === m.club)).map((m) => <p key={m.club} className="help">Magic number: <b>{m.n}</b>. Any mix of {m.n} {nicknameOf(save.clubs[idxOf(m.club)]!.name)} wins and {nicknameOf(save.clubs[idxOf(m.rival)]!.name)} losses wins {m.race}.</p>)}
              {(["won", "in", "out"] as const).some((k) => gr.rows.some((r) => fate.get(r.club) === k)) && <p className="help fates">{(["won", "in", "out"] as const).filter((k) => gr.rows.some((r) => fate.get(r.club) === k)).map((k) => <span key={k}><b className={`fate ${k}`}>{mark[k][0]}-</b> {mark[k][1]}</span>)}</p>}
              <RaceChart games={st.games} mine={human} friends={friends} clubs={gr.rows.map((r) => save.clubs[idxOf(r.club)]!)} />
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
                  <button key={i} className={`score${x.day < recent[0]!.x.day ? " old" : ""}${human.has(x.away) || human.has(x.home) ? " mine" : ""}`} onClick={() => openBox(`${save.id}:${seriesOnly ? "p" : "r"}:${i}`)} aria-label={`${A.name} ${x.awayRuns}, ${H.name} ${x.homeRuns}: box score`}>
                    <small>Day {x.day + 1}{x.innings !== 9 ? ` · ${x.innings} inn` : ""} <RivalTag save={save} away={x.away} home={x.home} /></small>
                    <div className={`ln ${x.awayRuns < x.homeRuns ? "lose" : ""}`}><b><span className="full">{A.name}</span><span className="nick">{nicknameOf(A.name)}</span></b><span>{x.awayRuns}</span></div>
                    <div className={`ln ${x.homeRuns < x.awayRuns ? "lose" : ""}`}><b><span className="full">{H.name}</span><span className="nick">{nicknameOf(H.name)}</span></b><span>{x.homeRuns}</span></div>
                  </button>
                );
              })}
            </div>
          </section>
          <section>
            <h2 style={{ fontSize: 24 }}>The wire</h2>
            <ul className="news">
              {wire.slice(0, 40).map((n, i) => <li key={i} className={n.kind}><small>{spring.has(n) ? "Spring" : `Day ${n.day + 1}`}</small>{whole(n.text)}</li>)}
            </ul>
            {save.settings.social.newspaper !== false && <button className="btn small" style={{ marginTop: 10 }} onClick={() => g.go("news")}>Read the paper</button>}
          </section>
        </div>
        <RivalryBoard save={save} />
      </div>
      {box && <Sheet title="Box score" onClose={() => setBox(null)} wide><BoxScore game={box} save={save} name={name} onWatch={() => { watchReplay(box.key); g.go("live"); }} /></Sheet>}
      {show === "awards" && <AwardsNight save={save} pool={pool} onClose={() => setShow(nextShow())} />}
      {show === "title" && <Champions save={save} pool={pool} onClose={() => setShow(nextShow())} />}
    </div>
  );
}

/** What's waiting for this person (D-191): a friend's trade offer, a trade that needs the commissioner's OK or can still be objected to. */
function Waiting({ save }: { save: LeagueSave }) {
  const g = useGame();
  const box = useMemo(() => inbox(save, g.account?.id), [save, g.account?.id]);
  const club = (id: string) => save.clubs.find((c) => c.id === id)?.name ?? "";
  const who = (ids: string[]) => ids.map((id) => g.pool?.byId.get(id)).map((c) => (c ? cardLabel(c) : "a player")).join(", ") || "nobody";
  const row = (t: Trade, kind: string, line: string, go: string) => (
    <div key={t.id} className="item"><p><span className="px">{kind}</span>{line}</p><button className="btn go" onClick={() => g.go("moves")}>{go}</button></div>
  );
  if (!box.offers.length && !box.approve.length && !box.vote.length) return null;
  return (
    <section className="inbox" aria-label="Waiting for you">
      {box.offers.map((t) => row(t, "Trade offer", `The ${club(t.from)} would send you ${who(t.give)} for ${who(t.get)}.`, "Answer it"))}
      {box.approve.map((t) => row(t, "Needs your OK", `The ${club(t.from)} send ${who(t.give)} to the ${club(t.to)} for ${who(t.get)}.`, "Rule on it"))}
      {box.vote.map((t) => row(t, "Trade under review", `The ${club(t.from)} send ${who(t.give)} to the ${club(t.to)} for ${who(t.get)}. It goes through after the next game day unless managers object.`, "Have a look"))}
    </section>
  );
}

/** The league calendar: when the next games are, and the pace. */
function Calendar({ save, boss, busy, lastDay, day }: { save: LeagueSave; boss: boolean; busy: boolean; lastDay: number; day: number }) {
  const g = useGame();
  const s = save.settings.season;
  const scheduled = s.advance === "scheduled" && !!save.clock;
  const next = scheduled ? nextSlot(siteNow(), s.simHours, save.clock?.tz) : null;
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
    g.commit({ ...save, settings, clock: { start: siteNow(), done: 0, tz: new Date().getTimezoneOffset() } });
    g.toast(`The league now plays ${perDay === 1 ? "one game day a day" : `${perDay} game days a day`}.`);
  };
  const current = scheduled ? PACES.find((p) => p.perDay === s.simsPerDay && s.simHours.join() === spreadHours(p.perDay).join()) : undefined;
  const hours = localHours(s.simHours, save.clock?.tz);
  // How long trades stay open, for everyone: friends' offers hang on it (D-205).
  const trades = tradeDays(save);
  // The All-Star Game (D-206), while its own card isn't up.
  const star = starGame(save), stars = save.phase === "season" && !starFresh(save) ? starDays(save) : null;
  return (
    <div className="board calendar" style={{ marginTop: 12 }}>
      <div className="spread">
        <span className="px">League calendar</span>
        {scheduled && next ? <span className="vt" style={{ fontSize: 24 }}>Next games {when(next)}</span> : <span className="vt" style={{ fontSize: 24 }}>{boss ? "Manual: press play" : "The commissioner presses play"}</span>}
      </div>
      <p style={{ margin: "6px 0" }}>
        {scheduled
          ? <>Plays {s.simsPerDay === 1 ? "one game day a day" : `${s.simsPerDay} game days a day`} {hours.length === 24 ? "every hour" : <>at {hours.map((h) => `${Math.floor(h) % 12 || 12}${h % 1 ? `:${String(Math.round((h % 1) * 60)).padStart(2, "0")}` : ""}${h < 12 ? " AM" : " PM"}`).join(", ")} (this device's time)</>}{save.online ? ", or as soon as anyone in the league opens it after that" : ""}. {left > 0 && <>At this pace the regular season ends around {finishAt(left, save.settings).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.</>} {boss && "The buttons above play ahead now."}</>
          : boss ? <>Nothing plays until you press a button: a day, a week, a month or the rest at once. Or put the league on a schedule{save.online ? ", so nobody has to wait for you" : ""}.</>
          : <>Results show up here the moment the commissioner plays a day. Set your lineup and pitching any time under Manager.</>}
        {trades > 0 && <> Trades close after day {deadlineDay(save) + 1}{trades <= 21 ? <>: <b className="due">{trades === 1 ? "the next one" : `${trades} game days from now`}</b></> : null}.</>}
        {stars && !star && day < stars.game && <> The All-Star Game is the night of day {stars.game + 1}: <Go to="stars">see the vote</Go>.</>}
        {stars && star?.g && <> The All-Star Game: <Go to="stars">{whole(starScore(star, star.g))}</Go>.</>}
      </p>
      {boss && <div className="row">
        {PACES.map((p) => <button key={p.perDay} className="chip" disabled={busy} aria-pressed={current?.perDay === p.perDay} onClick={() => setPace(p.perDay)}>{p.label}{left > 0 && <small>{howLong(Math.ceil(left / p.perDay)).replace("about ", "")}</small>}</button>)}
        <button className="chip" disabled={busy} aria-pressed={!scheduled} onClick={() => setPace(null)}>Manual</button>
      </div>}
    </div>
  );
}

function Bracket({ save, boss, onBox, onWatch }: { save: LeagueSave; boss: boolean; onBox: (key: string) => void; onWatch: (clubId: string) => void }) {
  const post = save.post!;
  const rounds = save.settings.playoffs.rounds.length;
  const games = post.state.games;
  const next = nextPostGames(save);
  // Every round, the ones still to come as empty slots, so the road to the title shows from day one.
  const width = (r: number): number => (r === 0 ? post.series.filter((x) => x.round === 0).length : Math.max(1, Math.ceil((width(r - 1) + (r === 1 ? save.settings.playoffs.byes : 0)) / 2)));
  const byRound = Array.from({ length: Math.max(rounds, post.round + 1) }, (_, r) => post.series.filter((x) => x.round === r));
  return (
    <section>
      <h2 style={{ fontSize: 24 }}>Playoffs</h2>
      <p className="help">Tap a game for its box score, and watch it from there. {save.phase === "done" ? "" : save.settings.season.advance === "scheduled" && save.clock ? "The next games play on the league's schedule." : save.online ? "The commissioner plays the next day, the round or the rest." : "You can also watch the next game of any series, or play a day, the round or the rest."}</p>
      <div className="bracket">
        {byRound.map((list, r) => (
          <div key={r} className="br-round">
            <div className="label">{roundLabel(rounds, r)}{list[0] ? ` · best of ${list[0].bestOf}` : ` · best of ${save.settings.playoffs.rounds[r] ?? 7}`}</div>
            {list.map((x, i) => {
              const A = save.clubs[x.a]!, B = save.clubs[x.b]!;
              const lost = (k: number) => x.winner !== undefined && x.winner !== k;
              const nx = next.find((n) => n.series === x);
              const need = Math.ceil(x.bestOf / 2);
              const status = x.winner !== undefined ? `${save.clubs[x.winner]!.name} win ${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}`
                : x.winsA === x.winsB ? (x.winsA ? `Tied ${x.winsA}-${x.winsB}` : "Not started") : `${(x.winsA > x.winsB ? A : B).name} lead ${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}`;
              return (
                <div key={i} className={`board br-series${x.winner !== undefined ? " over" : ""}`}>
                  {([[x.a, x.seedA, x.winsA], [x.b, x.seedB, x.winsB]] as const).map(([k, seed, w]) => (
                    <div key={k} className={`br-team${lost(k) ? " out" : ""}${x.winner === k ? " won" : ""}`}>
                      <span className="br-seed vt">{seed}</span><span className="br-name">{save.clubs[k]!.name}</span>
                      <span className="br-pips" aria-label={`${w} of ${need} wins`}>{Array.from({ length: need }, (_, q) => <i key={q} className={q < w ? "on" : ""} />)}</span>
                    </div>
                  ))}
                  <div className="br-status px">{status}</div>
                  {x.games.length > 0 && (
                    <div className="br-games">
                      {x.games.map((k, q) => {
                        const gm = games[k];
                        if (!gm) return null;
                        const aw = save.clubs.find((c) => c.id === gm.away)!, hm = save.clubs.find((c) => c.id === gm.home)!;
                        return <button key={k} className="br-game" onClick={() => onBox(`${save.id}:p:${k}`)} title="Box score" aria-label={`Game ${q + 1}: ${aw.name} ${gm.awayRuns} at ${hm.name} ${gm.homeRuns}. Box score`}><span className="px">G{q + 1}</span> {gm.awayRuns > gm.homeRuns ? <b>{aw.abbr} {gm.awayRuns}</b> : <>{aw.abbr} {gm.awayRuns}</>} @ {gm.homeRuns > gm.awayRuns ? <b>{hm.abbr} {gm.homeRuns}</b> : <>{hm.abbr} {gm.homeRuns}</>}{gm.innings > 9 ? <small> {gm.innings}</small> : null}</button>;
                      })}
                    </div>
                  )}
                  {nx && boss && <button className="btn small br-watch" onClick={() => onWatch(save.clubs[nx.home]!.id)}>Watch game {nx.game}: {save.clubs[nx.away]!.abbr} at {save.clubs[nx.home]!.abbr}</button>}
                  {nx && !boss && <div className="small muted">Game {nx.game}: {save.clubs[nx.away]!.abbr} at {save.clubs[nx.home]!.abbr}</div>}
                </div>
              );
            })}
            {list.length === 0 && Array.from({ length: width(r) }, (_, q) => <div key={q} className="board br-series tbd"><span className="muted small">Waiting on the {roundLabel(rounds, r - 1).toLowerCase()}</span></div>)}
          </div>
        ))}
        {post.champion !== undefined && <div className="br-round"><div className="label">Champions</div><div className="board br-champ"><span className="px">Champions</span><b>{save.clubs[post.champion]!.name}</b></div></div>}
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
            {a.list ? <AwardList save={save} list={a.list} /> : <>
              <div style={{ font: "900 24px var(--display)", textTransform: "uppercase" }}>{a.who}</div>
              <div className="muted small">{a.club} · {whole(a.line)}</div>
            </>}
            <p className="help" style={{ marginBottom: 0 }}>{whole(a.why)}</p>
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
      const save = await g.fresh();
      if (!save) { g.toast("The league server isn't answering. Check your connection and try again."); return; }
      if (save.phase !== "done") return;
      if (dynasty) {
        // A dynasty (D-163): everyone ages a year, some retire, the rookie class is scouted, and the CPU clubs draft and fill.
        g.working(`Season ${n}: everyone grows a year older`);
        await drawn();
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
      if (rebuild && !cpuDraftsLast(next.settings)) next = await cpuBuildAsync(next, pool, data.teams, (k, m) => g.working(`The CPU clubs rebuild for season ${n}: ${k + 1} of ${m}`));
      g.working(null);
      await g.commit(next);
      g.toast(`Season ${n} is open. Season ${n - 1} is in the record book, under Stats.`);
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
        <label className="check"><input type="checkbox" checked={rebuild} onChange={(e) => setRebuild(e.target.checked)} />{save.clubs.some((c) => c.real && !c.human) ? "The CPU clubs start over with their real rosters (off: they keep this season's, trades and all)" : "CPU clubs build new rosters (off: they keep this season's)"}</label>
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
