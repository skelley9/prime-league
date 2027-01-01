/**
 * The scoreboard (D-141): every game of the season, day by day, as a board of
 * line scores. Tap a game for its full box score. Filter to one club for its
 * whole schedule of results. Playoff games carry their series and game number.
 */
import { RivalTag } from "../ui/Rivals.js";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameSummary } from "@prime/season";
import { useGame } from "../App.js";
import { nameOf, roundLabel, type StoredGame } from "../game/league.js";
import type { LeagueSave } from "../game/model.js";
import { isStarKey, starGame, starKey, withStars } from "../game/allstar.js";
import { allBoxes, gameAt } from "../online/games.js";
import { BoxScore } from "../ui/BoxScore.js";
import { watchReplay } from "./Live.js";
import { Pennant, Seg, Sheet } from "../ui/kit.js";
import { runs } from "../online/merge.js";

type Phase = "r" | "p";
interface Row { g: GameSummary; i: number; key: string; rec: [string, string]; tag?: string }

/** Every game of one phase with each club's record after it, and (playoffs) its series label. */
export function scoreRows(save: LeagueSave, phase: Phase): Row[] {
  const games = phase === "r" ? save.season?.games ?? [] : save.post?.state.games ?? [];
  const wl = new Map<string, [number, number]>();
  const rec = (id: string, win: boolean) => { const r = wl.get(id) ?? [0, 0]; r[win ? 0 : 1]++; wl.set(id, r); return `${r[0]}-${r[1]}`; };
  const series = new Map<number, string>();
  if (phase === "p" && save.post) {
    const rounds = save.settings.playoffs.rounds.length;
    for (const s of save.post.series) {
      let a = 0, b = 0;
      s.games.forEach((gi, n) => {
        const g = games[gi];
        if (!g) return;
        const A = save.clubs[s.a]!.id;
        const aWon = (g.home === A ? g.homeRuns > g.awayRuns : g.awayRuns > g.homeRuns);
        if (aWon) a++; else b++;
        const ab = (k: number) => save.clubs[k]!.abbr;
        const state = a === b ? `tied ${a}-${b}` : a > b ? `${ab(s.a)} ${s.winner === s.a && a * 2 > s.bestOf ? "wins" : "leads"} ${a}-${b}` : `${ab(s.b)} ${s.winner === s.b && b * 2 > s.bestOf ? "wins" : "leads"} ${b}-${a}`;
        series.set(gi, `${roundLabel(rounds, s.round)} · Game ${n + 1} · ${state}`);
      });
    }
  }
  const rows = games.map((g, i): Row => {
    const homeWon = g.homeRuns > g.awayRuns;
    const ra = phase === "r" ? rec(g.away, !homeWon) : "";
    const rh = phase === "r" ? rec(g.home, homeWon) : "";
    return { g, i, key: `${save.id}:${phase}:${i}`, rec: [ra, rh], tag: series.get(i) };
  });
  // The All-Star Game (D-206) comes last on its night.
  const star = phase === "r" ? starGame(save)?.g : undefined;
  if (star) rows.splice(rows.filter((r) => r.g.day <= star.day).length, 0, { g: star, i: 0, key: starKey(save), rec: ["", ""], tag: "All-Star Game" });
  return rows;
}

export function Scores() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const name = useMemo(() => nameOf(pool), [pool]);
  const hasPost = !!save.post?.state.games.length;
  const seriesOnly = save.settings.season.games === 0;
  const [phase, setPhase] = useState<Phase>(seriesOnly || (save.phase !== "season" && hasPost) ? "p" : "r");
  const mine = save.clubs.find((c) => runs(save, c, g.account?.id));
  const [club, setClub] = useState<string>("");
  const rows = useMemo(() => scoreRows(save, phase), [save, phase]), counted = rows.filter((r) => !isStarKey(r.key)).length;
  const days = useMemo(() => [...new Set(rows.map((r) => r.g.day))].sort((a, b) => a - b), [rows]);
  const [day, setDay] = useState<number | null>(null);
  const shownDay = day !== null && days.includes(day) ? day : days.at(-1) ?? 0;
  // One club's games run newest first: a 162-game list from Opening Day buries last night's.
  const list = club ? rows.filter((r) => r.g.away === club || r.g.home === club).reverse() : rows.filter((r) => r.g.day === shownDay);
  const [open, setOpen] = useState<StoredGame | null>(null);
  const [hits, setHits] = useState<Map<string, [number, number, number, number]>>(new Map());

  // Hits and errors for the games on screen, from their box scores (this device's, or the league server's).
  useEffect(() => {
    let alive = true;
    (async () => {
      const next = new Map(hits);
      const missing = list.map((r) => r.key).filter((k) => !next.has(k)), need = missing.filter((k) => !isStarKey(k));
      for (const { key, box } of need.length ? await allBoxes(g.store, save, g.account, need) : []) {
        const h = (club: string) => box.bat.reduce((n, l) => n + (String(l[0]).endsWith(`@${club}`) ? Number(l[4]) : 0), 0);
        next.set(key, [h(box.away), box.e?.[0] ?? Number.NaN, h(box.home), box.e?.[1] ?? Number.NaN]);
      }
      const star = missing.find(isStarKey), b = star ? (await gameAt(g.store, save, g.account, star))?.box : undefined;
      if (b) next.set(star!, [b.away.hits, b.away.errors, b.home.hits, b.home.errors]);
      if (alive && next.size !== hits.size) setHits(next);
    })().catch(() => {});
    return () => { alive = false; };
  }, [list.map((r) => r.key).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  async function show(r: Row) {
    const x = await gameAt(g.store, save, g.account, r.key);
    if (x) setOpen(x);
    else g.toast(g.account ? "That box score isn't on this device or the league server." : "That game was played on another device. Sign in to open it.");
  }

  const at = days.indexOf(shownDay);
  // Keep the chosen day in view by scrolling the strip sideways only: the page itself never moves.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current, el = box?.querySelector<HTMLElement>(`[data-day="${shownDay}"]`);
    if (box && el) box.scrollLeft = el.offsetLeft - box.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
  }, [shownDay, club, phase]);
  const everyone = useMemo(() => withStars(save).clubs, [save]), club_ = (id: string) => everyone.find((c) => c.id === id)!;
  /** One club's games. A club that missed the playoffs opens on its season, not an empty page (D-200). */
  function only(id: string) {
    setClub(id);
    if (id && phase === "p" && !seriesOnly && !rows.some((r) => r.g.away === id || r.g.home === id)) setPhase("r");
  }
  return (
    <div className="wrap section">
      <div className="spread">
        <h1>Scoreboard</h1>
        <div className="row">
          {hasPost && !seriesOnly && <Seg label="Season or playoffs" value={phase} onChange={(v) => { setPhase(v); setDay(null); }} options={[{ value: "r", label: "Regular season" }, { value: "p", label: "Playoffs" }]} />}
          <label className="sg-club"><span className="sr-only">Club</span>
            <select value={club} onChange={(e) => only(e.target.value)} aria-label="Show one club's games">
              <option value="">Every club, by day</option>
              {mine && <option value={mine.id}>My club: {mine.name}</option>}
              {save.clubs.filter((c) => c.id !== mine?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="muted">{counted ? `${counted} game${counted === 1 ? "" : "s"} played${phase === "r" ? ` over ${days.length} day${days.length === 1 ? "" : "s"}` : " in the playoffs"}. Tap any game for its box score.` : phase === "r" ? "No games yet: play a day from the Season page." : "No playoff games yet."}</p>

      {!club && days.length > 0 && (
        <div className="daystrip" role="group" aria-label="Pick a day">
          <button className="btn small" disabled={at <= 0} onClick={() => setDay(days[at - 1]!)} aria-label="Day before">‹</button>
          <div className="days" ref={strip}>
            {days.map((d) => (
              <button key={d} aria-pressed={d === shownDay} data-day={d} onClick={() => setDay(d)}>
                <small>Day</small>{d + 1}
              </button>
            ))}
          </div>
          <button className="btn small" disabled={at >= days.length - 1} onClick={() => setDay(days[at + 1]!)} aria-label="Next day">›</button>
        </div>
      )}
      {club && <h2 style={{ fontSize: 22 }}>{club_(club).name}: every {phase === "r" ? "game" : "playoff game"}, newest first</h2>}
      {club && phase === "p" && !list.length && <p className="muted">{save.post?.seeds.some((i) => save.clubs[i]!.id === club) ? "They haven't played a playoff game yet." : "They didn't make the playoffs."}</p>}

      <div className="sboard">
        {list.map((r) => {
          const A = club_(r.g.away), H = club_(r.g.home);
          const he = hits.get(r.key);
          // A long game's extra innings share the last column (D-200): a 14-inning game was wider than a phone and pushed the page out.
          const n = Math.min(10, Math.max(9, r.g.innings)), more = r.g.innings > 10;
          const runsIn = (ls: number[], k: number) => (more && k === 9 ? ls.slice(9).reduce((t, x) => t + x, 0) : ls[k] ?? (k < r.g.innings ? "x" : ""));
          const awayWon = r.g.awayRuns > r.g.homeRuns;
          const line = (side: 0 | 1, c: typeof A, runs: number, won: boolean, rec: string) => (
            <tr className={won ? "win" : "lose"}>
              <th className="team"><Pennant color={c.color} abbr={c.abbr} logo={c.logo} /><span>{c.abbr}</span>{rec && <small>{rec}</small>}</th>
              {r.g.ls ? Array.from({ length: n }, (_, k) => <td key={k}>{runsIn(r.g.ls![side], k)}</td>) : <td colSpan={n} className="muted small">line score not kept</td>}
              <td className="r">{runs}</td><td>{he ? he[side * 2] : "–"}</td><td>{he && Number.isFinite(he[side * 2 + 1]) ? he[side * 2 + 1] : "–"}</td>
            </tr>
          );
          return (
            <button key={r.key} className={`sgame${club && (r.g.home === club ? r.g.homeRuns > r.g.awayRuns : awayWon) ? " won" : club ? " lost" : ""}`} onClick={() => show(r)} aria-label={`${A.name} ${r.g.awayRuns}, ${H.name} ${r.g.homeRuns}. Open the box score`}>
              <div className="sg-top"><span>{club || phase === "p" ? `Day ${r.g.day + 1}` : "Final"}{r.g.innings !== 9 ? ` · ${r.g.innings} inn` : ""}</span>{r.tag && <span className="sg-tag">{r.tag}</span>}{!isStarKey(r.key) && <RivalTag save={save} away={r.g.away} home={r.g.home} />}</div>
              <table className={`linescore mini${n > 9 ? " long" : ""}`}>
                <thead><tr><th />{Array.from({ length: n }, (_, k) => <th key={k}>{more && k === 9 ? `10-${r.g.innings}` : k + 1}</th>)}<th>R</th><th>H</th><th>E</th></tr></thead>
                <tbody>{line(0, A, r.g.awayRuns, awayWon, r.rec[0])}{line(1, H, r.g.homeRuns, !awayWon, r.rec[1])}</tbody>
              </table>
              <div className="sg-dec">
                {r.g.wp && <span><b>W</b> {name(r.g.wp)}</span>}
                {r.g.lp && <span><b>L</b> {name(r.g.lp)}</span>}
                {r.g.sv && <span><b>SV</b> {name(r.g.sv)}</span>}
              </div>
            </button>
          );
        })}
      </div>
      {open && <Sheet title={isStarKey(open.key) ? "The All-Star Game" : `${club_(open.summary.away).name} at ${club_(open.summary.home).name}, day ${open.summary.day + 1}`} onClose={() => setOpen(null)} wide><BoxScore game={open} save={save} name={name} onWatch={() => { watchReplay(open.key); g.go("live"); }} /></Sheet>}
    </div>
  );
}
