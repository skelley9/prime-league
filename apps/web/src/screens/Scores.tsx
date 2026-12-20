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
import { allBoxes } from "../online/backup.js";
import type { CompactBox } from "../online/cloud.js";
import { BoxScore } from "../ui/BoxScore.js";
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
  return games.map((g, i) => {
    const homeWon = g.homeRuns > g.awayRuns;
    const ra = phase === "r" ? rec(g.away, !homeWon) : "";
    const rh = phase === "r" ? rec(g.home, homeWon) : "";
    return { g, i, key: `${save.id}:${phase}:${i}`, rec: [ra, rh], tag: series.get(i) };
  });
}

/** A compact box (from the league server) as a box score: lines without the fielding and baserunning extras. */
export function fromCompact(key: string, g: GameSummary, c: CompactBox): StoredGame {
  const side = (club: string, runs: number, ls?: number[]) => {
    const mine = (r: (string | number)[]) => String(r[0]).endsWith(`@${club}`);
    const batting = c.bat.filter(mine).map((r) => ({ id: String(r[0]), PA: +r[1]!, AB: +r[2]!, R: +r[3]!, H: +r[4]!, "2B": +r[5]!, "3B": +r[6]!, HR: +r[7]!, RBI: +r[8]!, BB: +r[9]!, SO: +r[10]!, SB: +r[11]!, HBP: +r[12]!, CS: 0, SH: 0, SF: 0, GIDP: 0, ROE: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    const pitching = c.pit.filter(mine).map((r) => ({ id: String(r[0]), outs: +r[1]!, H: +r[2]!, R: +r[3]!, ER: +r[4]!, BB: +r[5]!, SO: +r[6]!, HR: +r[7]!, pitches: +r[8]!, GS: +r[9]!, W: +r[10]!, L: +r[11]!, SV: +r[12]!, BF: 0, "2B": 0, "3B": 0, HBP: 0, ...(r[13] !== undefined ? { wpa: +r[13] } : {}) }));
    return { id: club, runs, hits: batting.reduce((t, b) => t + b.H, 0), errors: Number.NaN, lineScore: ls ?? [], batting, pitching };
  };
  return {
    key, summary: g,
    box: { away: side(g.away, g.awayRuns, g.ls?.[0]), home: side(g.home, g.homeRuns, g.ls?.[1]), innings: g.innings, winner: g.homeRuns > g.awayRuns ? "home" : "away", winningPitcher: g.wp, losingPitcher: g.lp, savePitcher: g.sv },
  };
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
  const rows = useMemo(() => scoreRows(save, phase), [save, phase]);
  const days = useMemo(() => [...new Set(rows.map((r) => r.g.day))].sort((a, b) => a - b), [rows]);
  const [day, setDay] = useState<number | null>(null);
  const shownDay = day !== null && days.includes(day) ? day : days.at(-1) ?? 0;
  const list = club ? rows.filter((r) => r.g.away === club || r.g.home === club) : rows.filter((r) => r.g.day === shownDay);
  const [open, setOpen] = useState<StoredGame | null>(null);
  const [remote, setRemote] = useState<Map<string, CompactBox> | null>(null);
  const [hits, setHits] = useState<Map<string, [number, number, number, number]>>(new Map());

  // Hits and errors for the games on screen, from this device's box scores.
  useEffect(() => {
    let alive = true;
    (async () => {
      const next = new Map(hits);
      for (const r of list) {
        if (next.has(r.key)) continue;
        const x = await g.store.game(r.key);
        if (x) next.set(r.key, [x.box.away.hits, x.box.away.errors, x.box.home.hits, x.box.home.errors]);
      }
      if (alive && next.size !== hits.size) setHits(next);
    })();
    return () => { alive = false; };
  }, [list.map((r) => r.key).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  async function show(r: Row) {
    const local = await g.store.game(r.key);
    if (local) { setOpen(local); return; }
    let m = remote;
    if (!m) {
      const all = await allBoxes(g.store, save, g.account);
      m = new Map(all.map((x) => [x.key, x.box]));
      setRemote(m);
    }
    const c = m.get(r.key);
    if (c) setOpen(fromCompact(r.key, r.g, c));
    else g.toast(g.account ? "That box score isn't on this device or the league server." : "That box score was played on another device. Sign in to fetch it.");
  }

  const at = days.indexOf(shownDay);
  // Keep the chosen day in view by scrolling the strip sideways only: the page itself never moves.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current, el = box?.querySelector<HTMLElement>(`[data-day="${shownDay}"]`);
    if (box && el) box.scrollLeft = el.offsetLeft - box.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
  }, [shownDay, club, phase]);
  const club_ = (id: string) => save.clubs.find((c) => c.id === id)!;
  return (
    <div className="wrap section">
      <div className="spread">
        <h1>Scoreboard</h1>
        <div className="row">
          {hasPost && !seriesOnly && <Seg label="Season or playoffs" value={phase} onChange={(v) => { setPhase(v); setDay(null); }} options={[{ value: "r", label: "Regular season" }, { value: "p", label: "Playoffs" }]} />}
          <label className="sg-club"><span className="sr-only">Club</span>
            <select value={club} onChange={(e) => setClub(e.target.value)} aria-label="Show one club's games">
              <option value="">Every club, by day</option>
              {mine && <option value={mine.id}>My club: {mine.name}</option>}
              {save.clubs.filter((c) => c.id !== mine?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="muted">{rows.length ? `${rows.length} game${rows.length === 1 ? "" : "s"} played${phase === "r" ? ` over ${days.length} day${days.length === 1 ? "" : "s"}` : " in the playoffs"}. Tap any game for its box score.` : phase === "r" ? "No games yet: play a day from the Season page." : "No playoff games yet."}</p>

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
      {club && <h2 style={{ fontSize: 22 }}>{club_(club).name}: every {phase === "r" ? "game" : "playoff game"}</h2>}

      <div className="sboard">
        {list.map((r) => {
          const A = club_(r.g.away), H = club_(r.g.home);
          const he = hits.get(r.key);
          const n = Math.max(9, r.g.innings);
          const awayWon = r.g.awayRuns > r.g.homeRuns;
          const line = (side: 0 | 1, c: typeof A, runs: number, won: boolean, rec: string) => (
            <tr className={won ? "win" : "lose"}>
              <th className="team"><Pennant color={c.color} abbr={c.abbr} logo={c.logo} /><span>{c.abbr}</span>{rec && <small>{rec}</small>}</th>
              {r.g.ls ? Array.from({ length: n }, (_, k) => <td key={k}>{r.g.ls![side][k] ?? (k < r.g.innings ? "x" : "")}</td>) : <td colSpan={n} className="muted small">line score not kept</td>}
              <td className="r">{runs}</td><td>{he ? he[side * 2] : "–"}</td><td>{he && Number.isFinite(he[side * 2 + 1]) ? he[side * 2 + 1] : "–"}</td>
            </tr>
          );
          return (
            <button key={r.key} className={`sgame${club && (r.g.home === club ? r.g.homeRuns > r.g.awayRuns : awayWon) ? " won" : club ? " lost" : ""}`} onClick={() => show(r)} aria-label={`${A.name} ${r.g.awayRuns}, ${H.name} ${r.g.homeRuns}. Open the box score`}>
              <div className="sg-top"><span>{club || phase === "p" ? `Day ${r.g.day + 1}` : "Final"}{r.g.innings !== 9 ? ` · ${r.g.innings} inn` : ""}</span>{r.tag && <span className="sg-tag">{r.tag}</span>}<RivalTag save={save} away={r.g.away} home={r.g.home} /></div>
              <table className="linescore mini">
                <thead><tr><th />{Array.from({ length: n }, (_, k) => <th key={k}>{k + 1}</th>)}<th>R</th><th>H</th><th>E</th></tr></thead>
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
      {open && <Sheet title={`${club_(open.summary.away).name} at ${club_(open.summary.home).name}, day ${open.summary.day + 1}`} onClose={() => setOpen(null)} wide><BoxScore game={open} save={save} name={name} /></Sheet>}
    </div>
  );
}
