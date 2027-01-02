/**
 * Pick a real league-season and a club in it (D-161): the year, the league,
 * then the club you replace (Real Season) or run (Manager), with what that
 * season means for the game spelled out before you go on.
 */
import { useMemo } from "react";
import type { TeamIndex } from "@prime/draft";
import { hadDh, leagueName, type LeagueSettings } from "@prime/league";
import { realLeagues, realMode, realTarget } from "../game/real.js";
import { SeasonFacts, useEnvs } from "./SeasonPicker.js";

const place = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export function RealPicker({ s, teams, onChange }: { s: LeagueSettings; teams: TeamIndex; onChange: (s: LeagueSettings) => void }) {
  const all = useMemo(() => realLeagues(teams), [teams]);
  const envs = useEnvs();
  const years = useMemo(() => [...new Set(all.map((l) => l.year))], [all]);
  const mode = realMode(s);
  const r = s.real ?? { mode, year: 1927, lg: "AL", team: "" };
  const inYear = all.filter((l) => l.year === r.year);
  const l = inYear.find((x) => x.lg === r.lg) ?? inYear[0];
  const target = l ? realTarget(l, mode, r.team) : undefined;
  const set = (patch: Partial<LeagueSettings["real"]>) => onChange({ ...s, real: { ...r, ...patch } });

  return (
    <div className="stack">
      <div>
        <span className="label">The season</span>
        <p className="help" style={{ marginTop: 0 }}>
          {mode === "join"
            ? "Pick a real league-season and the club whose place your club takes. Everyone else plays the roster they really had, in that year's game."
            : "Pick a real league-season and the club you'll run, with the players it really had. Everyone else plays their real roster too."}
        </p>
      </div>
      <div className="row">
        <div style={{ flex: "1 1 110px" }}>
          <label className="label" htmlFor="ry">Year</label>
          <select id="ry" value={r.year} onChange={(e) => { const y = Number(e.target.value); const lg = all.find((x) => x.year === y && x.lg === r.lg) ? r.lg : all.find((x) => x.year === y)!.lg; set({ year: y, lg, team: "" }); }}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div style={{ flex: "2 1 200px" }}>
          <label className="label" htmlFor="rl">League</label>
          <select id="rl" value={l?.lg ?? ""} onChange={(e) => set({ lg: e.target.value, team: "" })}>
            {inYear.map((x) => <option key={x.lg} value={x.lg}>{leagueName(x.lg)} ({x.teams.length} clubs)</option>)}
          </select>
        </div>
      </div>
      {l && (
        <>
          <div>
            <label className="label" htmlFor="rt">{mode === "join" ? "Club you replace" : "Club you run"}</label>
            <select id="rt" value={target?.id ?? ""} onChange={(e) => set({ team: e.target.value })}>
              {l.teams.map((t, i) => <option key={t.id} value={t.id}>{t.name} · {t.w ?? "?"}-{t.l ?? "?"}, {place(t.rank ?? i + 1)}{t.won.pennant ? " · pennant" : ""}{t.won.ws ? " · won the World Series" : ""}</option>)}
            </select>
          </div>
          <div className="board">
            <div className="px">{l.year} {leagueName(l.lg)}</div>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
              <li>{l.teams.length} clubs, {l.games} games each, scoring as that league did{hadDh(l.year, l.lg) ? ", with the DH" : "; pitchers bat"}.</li>
              <li>{l.year < 1969 ? "No playoffs, as then: the best record wins the pennant." : "A playoff in that era's shape, within one league."}</li>
              {target && <li>{mode === "join" ? `Your club takes the place of the ${target.name}, who went ${target.w ?? "?"}-${target.l ?? "?"}.` : `The ${target.name} went ${target.w ?? "?"}-${target.l ?? "?"} for real${target.mgr ? `, and ${target.mgr} had your job` : ""}. Your record is measured against theirs.`}</li>}
              <li>Real clubs field the men who really played most, each batting where he usually did; a club with too few carded players fills the last spots with replacement-level players.</li>
            </ul>
          </div>
          <SeasonFacts envs={envs} year={l.year} lg={l.lg} />
        </>
      )}
    </div>
  );
}
