/**
 * Which season's scoring a league plays in (D-201): runs a game in every big
 * league since 1871, the season picked on the chart or the slider under it,
 * and that season's game set beside the average one.
 */
import { useEffect, useState, type PointerEvent } from "react";
import { AVERAGE_SEASON } from "@prime/draft";
import type { LeagueContext } from "@prime/engine";
import { BIG_LEAGUES, hadDh, leagueName, leaguesIn, type LeagueSettings } from "@prime/league";
import { loadEnvs, type Envs } from "../data/load.js";
import { Seg, useSteady } from "./kit.js";

const FROM = 1871, TO = 2025;
/** Seasons worth a tap: the ends of the scale and the years people remember. */
const KNOWN: [number, string, string][] = [[1871, "NA", "the first season"], [1894, "NL", "runs by the bushel"], [1908, "NL", "fewest runs"], [1930, "NL", "everybody hits"], [1943, "NN2", "Negro National League"], [1968, "NL", "pitchers rule"], [2000, "NL", "home runs"], [2025, "AL", "today's game"]];

/** Every season's scoring, once it's here. Null while it loads, or when it can't. */
export function useEnvs(): Envs | null {
  const [envs, setEnvs] = useState<Envs | null>(null);
  useEffect(() => { let live = true; loadEnvs().then((e) => { if (live) setEnvs(e); }).catch(() => {}); return () => { live = false; }; }, []);
  return envs;
}

/** Outs a club gets in a game, as the data build counts them. */
const OUTS = 26.6;
const perGame = (c: Pick<LeagueContext, "pitRates" | "rates" | "bfPerOut">, i: number) => (c.pitRates ?? c.rates)[i]! * c.bfPerOut * OUTS;
const avg = (x: number) => x.toFixed(3).replace(/^0/, "");

/** One season's game beside the average one: what a club does in a game, and only what the season sets (steals come from the players). */
export function SeasonFacts({ envs, year, lg }: { envs: Envs | null; year: number; lg: string }) {
  const e = envs?.[year]?.[lg], a = AVERAGE_SEASON;
  if (!e) return null;
  const row = (c: LeagueContext, runs: number, hit: number) => [runs.toFixed(2), avg(hit), perGame(c, 6).toFixed(2), perGame(c, 1).toFixed(1), perGame(c, 0).toFixed(1)].map((v, i) => <td key={i}>{v}</td>);
  const more = Math.round(100 * (e.rPerG / a.runsPerGame - 1));
  return (
    <div className="seasonfacts">
      <p><b>{year} {leagueName(lg)}</b>: {more === 0 ? "as many runs as" : `${Math.abs(more)}% ${more > 0 ? "more" : "fewer"} runs than`} the average season since {a.from}.</p>
      <table>
        <thead><tr><th className="l">A club, a game</th><th>Runs</th><th>AVG</th><th>HR</th><th>BB</th><th>SO</th></tr></thead>
        <tbody>
          <tr className="on"><th className="l">{year}</th>{row(e, e.rPerG, e.avg ?? 0)}</tr>
          <tr><th className="l">Average</th>{row(a.context, a.runsPerGame, a.battingAverage)}</tr>
        </tbody>
      </table>
    </div>
  );
}

const W = 360, H = 134, L = 22, R = 8, T = 8, B = 20, LOW = 3, HIGH = 8;
const x = (y: number) => L + ((W - L - R) * (y - FROM)) / (TO - FROM);
const y = (v: number) => T + ((H - T - B) * (HIGH - v)) / (HIGH - LOW);

export function SeasonPicker({ id, s, onChange }: { id: string; s: LeagueSettings; onChange: (path: string, v: unknown) => void }) {
  const envs = useEnvs();
  const year = s.rules.environmentYear, lg = s.rules.environmentLeague;
  const [text, setText] = useState(String(year));
  const [hover, setHover] = useState<number | null>(null);
  const st = useSteady<HTMLDivElement>();
  useEffect(() => setText((t) => (Number(t) === year ? t : String(year))), [year]);
  const pick = (v: number) => { st.hold(); onChange("rules.environmentYear", Math.min(TO, Math.max(FROM, v))); };
  const known = (v: number, code: string) => { pick(v); onChange("rules.environmentLeague", code); };
  const at = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return Math.min(TO, Math.max(FROM, Math.round(FROM + (((e.clientX - b.left) / b.width) * W - L) / ((W - L - R) / (TO - FROM)))));
  };
  const line = (code: string) => {
    const l = BIG_LEAGUES.find((b) => b.lg === code)!;
    return Array.from({ length: l.to - l.from + 1 }, (_, i) => l.from + i).flatMap((v) => { const e = envs?.[v]?.[code]; return e ? [`${x(v).toFixed(1)},${y(e.rPerG).toFixed(1)}`] : []; });
  };
  const draw = (code: string, on: boolean) => {
    const pts = line(code);
    if (pts.length === 1) { const [cx, cy] = pts[0]!.split(","); return <circle key={code} cx={cx} cy={cy} r={on ? 2 : 1.4} className={on ? "dot on" : "dot"} />; }
    return pts.length ? <polyline key={code} points={pts.join(" ")} className={on ? "on" : undefined} /> : null;
  };
  const now = envs?.[year]?.[lg];
  const over = hover !== null && hover !== year ? hover : null;
  const seen = over === null ? [] : leaguesIn(over).flatMap((l) => { const e = envs?.[over]?.[l.lg]; return e ? [`${l.name} ${e.rPerG.toFixed(2)}`] : []; });

  return (
    <div className="seasonpick" ref={st.ref}>
      <div className="row chiprow" role="group" aria-label="Seasons people remember">
        {KNOWN.map(([v, code, what]) => <button key={v} type="button" className="chip" aria-pressed={v === year && code === lg} onClick={() => known(v, code)}>{v} <small>{what}</small></button>)}
      </div>
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Runs a game for each club, every season from ${FROM} to ${TO}.${now ? ` ${year} ${leagueName(lg)}: ${now.rPerG.toFixed(2)}.` : ""}`}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(at(e)); }} onPointerMove={(e) => { if (e.buttons) pick(at(e)); else if (e.pointerType === "mouse") setHover(at(e)); }} onPointerLeave={() => setHover(null)}>
          <clipPath id={`${id}-in`}><rect x={L} y={T - 4} width={W - L - R + 4} height={H - T - B + 8} /></clipPath>
          {[4, 6, 8].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 5} y={y(v) + 4} textAnchor="end" className="tick">{v}</text></g>)}
          {[1880, 1900, 1920, 1940, 1960, 1980, 2000, 2020].map((v) => <text key={v} x={x(v)} y={H - 5} textAnchor="middle" className="tick">{v}</text>)}
          <g clipPath={`url(#${id}-in)`}>
            {BIG_LEAGUES.filter((l) => l.lg !== lg).map((l) => draw(l.lg, false))}
            {draw(lg, true)}
          </g>
          {over !== null && <line x1={x(over)} x2={x(over)} y1={T} y2={H - B} className="hover" />}
          <line x1={x(year)} x2={x(year)} y1={T} y2={H - B} className="at" />
          {now && <circle cx={x(year)} cy={y(Math.min(HIGH, now.rPerG))} r={4.5} className="mark" />}
        </svg>
        <input type="range" className="under" min={FROM} max={TO} step={1} value={year} aria-label="Season" onChange={(e) => pick(Number(e.target.value))} />
        <p className="small muted read">{seen.length ? <><b>{over}</b>: {seen.join(", ")} runs a game.</> : <>Runs a game for each club. The bold line is the {leagueName(lg)}, the others the rest of the big leagues.</>}</p>
      </div>
      <div>
        <div className="row" style={{ alignItems: "center" }}>
          <span className="numbox yearbox">
            <button type="button" className="btn icon" aria-label="A year earlier" disabled={year <= FROM} onClick={() => pick(year - 1)}>−</button>
            <input id={id} type="number" inputMode="numeric" min={FROM} max={TO} value={text}
              onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (Number.isInteger(v) && v >= FROM && v <= TO) onChange("rules.environmentYear", v); }} onBlur={() => setText(String(year))} />
            <button type="button" className="btn icon" aria-label="A year later" disabled={year >= TO} onClick={() => pick(year + 1)}>+</button>
          </span>
          {leaguesIn(year).length > 1
            ? <Seg label="League" value={lg} options={leaguesIn(year).map((l) => ({ value: l.lg, label: l.name }))} onChange={(v) => onChange("rules.environmentLeague", v)} />
            : <b>{leagueName(lg)}</b>}
        </div>
        <SeasonFacts envs={envs} year={year} lg={lg} />
        {s.rules.dh !== hadDh(year, lg) && (
          <div className="note">{s.rules.dh ? `Pitchers batted in the ${year} ${leagueName(lg)}; your league has the DH.` : `The ${year} ${leagueName(lg)} had the DH; in your league pitchers bat.`}{" "}
            <button type="button" className="btn small" onClick={() => onChange("rules.dh", !s.rules.dh)}>{s.rules.dh ? "Let pitchers bat" : "Use the DH"}</button></div>
        )}
      </div>
    </div>
  );
}
