/**
 * Playing time at a glance (D-153): for hitters and for pitchers, how much
 * real playing time the roster brings, how much it can play under the league's
 * cap, what a season takes, and the minimum to start, on one gauge each, with
 * a one-line verdict in plain words.
 */
import { isHitter, isPitcher, outsBudget, paBudget, paceOuts, pacePa, type Card } from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import { usageOf } from "../game/rules.js";

/** A 162-game club uses about 6,200 PA and 1,450 innings. */
const SEASON_PA = 6200, SEASON_IP = 1450;
const n0 = (v: number) => Math.round(v).toLocaleString("en-US");

function Gauge({ label, unit, real, can, need, min }: { label: string; unit: string; real: number; can: number; need: number; min: number }) {
  const top = Math.max(need * 1.35, Number.isFinite(can) ? can : 0, real, min) || 1;
  const pct = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  const capped = Number.isFinite(can);
  const tone: "bad" | "warn" | "ok" = min > 0 && real < min ? "bad" : capped && can < need ? "warn" : "ok";
  const verdict = tone === "bad"
    ? `Not enough yet: ${n0(min - real)} more real ${unit} to start the season. Players with full real seasons fill it fastest.`
    : tone === "warn"
      ? `Legal, but thin: about ${n0(need - can)} ${unit} (${Math.round(((need - can) / need) * 100)}% of the season) will go to players past their limit, who play tired, about 10% worse.`
      : capped ? `Covered: your ${label.toLowerCase()} can fill a whole season with ${n0(can - need)} ${unit} to spare for rest days and platoons.` : "Covered: with no cap, anyone can play every day.";
  return (
    <div className="ptg">
      <div className="spread"><b>{label}</b><span className={`ptg-v ${tone}`}>{tone === "ok" ? "Covered" : tone === "warn" ? "Thin" : "Short"}</span></div>
      <div className="ptg-track" role="img" aria-label={`${label}: ${n0(real)} real ${unit}${capped ? `, can play ${n0(can)}` : ""}; a season takes about ${n0(need)}${min ? `, minimum ${n0(min)}` : ""}.`}>
        {capped && <i className="can" style={{ width: pct(can) }} />}
        <i className="real" style={{ width: pct(real) }} />
        {min > 0 && <span className="mark min" style={{ left: pct(min) }} />}
        <span className="mark need" style={{ left: pct(need) }} />
      </div>
      <div className="ptg-key small">
        <span><i className="sw real" />Real {unit} {n0(real)}</span>
        {capped && <span><i className="sw can" />Can play {n0(can)}</span>}
        <span><i className="sw need" />Season {n0(need)}</span>
        {min > 0 && <span><i className="sw min" />Minimum {n0(min)}</span>}
      </div>
      <p className="help" style={{ margin: "2px 0 0" }}>{verdict}</p>
    </div>
  );
}

export function PlayingTime({ settings, cards }: { settings: LeagueSettings; cards: Card[] }) {
  const usage = usageOf(settings);
  const games = Math.max(1, settings.season.games || 162);
  const bats = cards.filter(isHitter), arms = cards.filter(isPitcher);
  const realPa = bats.reduce((t, c) => t + pacePa(c), 0);
  const realIp = arms.reduce((t, c) => t + paceOuts(c), 0) / 3;
  const canPa = usage ? bats.reduce((t, c) => t + paBudget(c, usage), 0) : Infinity;
  const canIp = usage ? arms.reduce((t, c) => t + outsBudget(c, usage), 0) / 3 : Infinity;
  return (
    <div className="ptgs" aria-label="Playing time">
      <Gauge label="Hitters" unit="PA" real={realPa} can={canPa} need={(SEASON_PA * games) / 162} min={settings.roster.minRealPa} />
      <Gauge label="Pitchers" unit="IP" real={realIp} can={canIp} need={(SEASON_IP * games) / 162} min={settings.roster.minRealIp} />
    </div>
  );
}
