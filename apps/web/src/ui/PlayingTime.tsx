/**
 * Playing time at a glance (D-153): for hitters and for pitchers, how much
 * real playing time the roster brings, how much it can play under the league's
 * cap, what a season takes, and the minimum to start, on one gauge each, with
 * a one-line verdict in plain words.
 */
import { isHitter, isPitcher, MAX_OUTS_162, MAX_PA_162, outsBudget, paBudget, paceOuts, pacePa, type Card } from "@prime/draft";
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

/**
 * What a roster brings and can play, hitters in PA and pitchers in innings, and what the league's season takes. One man
 * never counts for more than one man's work (750 PA, 260 innings): a catcher who may bat 900 times has one spot to do it in.
 */
function covers(settings: LeagueSettings, cards: Card[]) {
  const usage = usageOf(settings), part = Math.max(1, settings.season.games || 162) / 162;
  const bats = cards.filter(isHitter), arms = cards.filter(isPitcher);
  const sum = (list: Card[], f: (c: Card) => number) => list.reduce((t, c) => t + f(c), 0);
  return {
    bats: { real: sum(bats, pacePa), can: usage ? sum(bats, (c) => Math.min(paBudget(c, usage), MAX_PA_162 * part)) : Infinity, need: SEASON_PA * part },
    arms: { real: sum(arms, paceOuts) / 3, can: usage ? sum(arms, (c) => Math.min(outsBudget(c, usage), MAX_OUTS_162 * part)) / 3 : Infinity, need: SEASON_IP * part },
  };
}

/**
 * What a signing does to the club's playing time, said before it's made
 * (D-205): a .355 hitter who batted 332 times can't play where a man with 610
 * did. Nothing when the league has no playing-time limit.
 */
export function swapTime(settings: LeagueSettings, roster: Card[], card: Card, out: Card): string {
  const arm = card.pos === "P", side = arm ? "arms" : "bats", unit = arm ? "IP" : "PA";
  const one = (c: Card) => covers(settings, [c])[side].can, after = covers(settings, [...roster.filter((c) => c.id !== out.id), card])[side];
  if (!Number.isFinite(after.can)) return "";
  const short = after.need - after.can, who = arm ? "pitchers" : "hitters", same = (out.pos === "P") === arm;
  const each = `He can ${arm ? "pitch" : "take"} about ${n0(one(card))} ${unit} a season${same ? `, against ${n0(one(out))} for ${out.name}` : ""}.`;
  return short < after.need * 0.01 ? `${each} Your ${who} still cover the season.` : `${each} Your ${who} would be about ${n0(short)} ${unit} short of a full season, and tired players fill the gap, about 10% worse.`;
}

export function PlayingTime({ settings, cards }: { settings: LeagueSettings; cards: Card[] }) {
  const { bats, arms } = covers(settings, cards);
  return (
    <div className="ptgs" aria-label="Playing time">
      <Gauge label="Hitters" unit="PA" {...bats} min={settings.roster.minRealPa} />
      <Gauge label="Pitchers" unit="IP" {...arms} min={settings.roster.minRealIp} />
    </div>
  );
}
