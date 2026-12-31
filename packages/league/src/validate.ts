/**
 * Validation and consequences. Before a commissioner saves, the screen shows
 * (1) problems, each with a one-tap fix where there is one, and (2) what the
 * settings mean in plain English: how long the season runs, how deep the
 * pool is, what the cap buys, how the playoffs work.
 */
import { SCOUTING } from "./settings.js";
import { FIELDS } from "./fields.js";
import { getPath, setPath, type LeagueSettings } from "./settings.js";
import { isRealClubName } from "./names.js";

export type Level = "error" | "warning" | "info";

export interface Fix {
  label: string;
  set: [string, unknown][];
}

export interface Issue {
  level: Level;
  path: string;
  message: string;
  fix?: Fix;
}

/** Real pool counts, when the app has them; otherwise estimates are used. */
export interface PoolStats {
  cards: number;
  /** People with a regular's season (300+ PA or 100+ IP) among the cards. */
  regulars?: number;
}

/** Peak-mode pool size by career games at a 162 pace (docs/DRAFT.md; career counts do not change between builds). */
const PRIME_DEPTH: [number, number][] = [[0, 23882], [50, 13973], [100, 11261], [250, 7427], [500, 4357], [1000, 2091], [3000, 0]];
const ALL_SEASONS = 117786;
/** Share of seasons kept by a season minimum, as [AB, share] with the IP minimum about half the AB one (measured on dataset 7101c46e). */
const SEASON_SHARE: [number, number][] = [[0, 1], [25, 0.838], [50, 0.73], [100, 0.6], [200, 0.409], [400, 0.195], [700, 0]];

function interp(table: [number, number][], x: number): number {
  for (let i = 1; i < table.length; i++) {
    const [x0, y0] = table[i - 1]!, [x1, y1] = table[i]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1]![1];
}

export function estimatePool(s: LeagueSettings): number {
  const people = interp(PRIME_DEPTH, s.pool.minCareerGames);
  const years = Math.max(0, Math.min(s.pool.yearTo, 2025) - Math.max(s.pool.yearFrom, 1871) + 1) / 155;
  const share = Math.min(1, years * 1.15);
  const seasonMin = Math.max(s.pool.minSeasonAb, 2 * s.pool.minSeasonIp);
  const base = s.pool.mode === "season" ? ALL_SEASONS * (people / 23882) * interp(SEASON_SHARE, seasonMin) : people;
  return Math.round(base * share);
}

/** Rounds a bracket needs: clubs left after each round must halve to one. */
export function bracketRounds(teams: number, byes: number): number | null {
  if (teams <= 1) return 0;
  const first = teams - byes;
  if (byes < 0 || byes >= teams || first % 2 !== 0) return null;
  let left = first / 2 + byes;
  let rounds = 1;
  while (left > 1) {
    if (left % 2 !== 0) return null;
    left /= 2;
    rounds++;
  }
  return rounds;
}

export function spreadHours(n: number): number[] {
  if (n >= 24) return Array.from({ length: 24 }, (_, i) => i);
  // More than 13 sim times can't fit 9 AM to 9 PM on the hour: spread them round the clock.
  if (n > 13) return Array.from({ length: n }, (_, i) => Math.floor((i * 24) / n));
  const start = 9, span = 12;
  return Array.from({ length: n }, (_, i) => Math.round(start + (n === 1 ? 0 : (span * i) / (n - 1))));
}

export function validate(s: LeagueSettings, stats?: PoolStats): Issue[] {
  const out: Issue[] = [];
  const err = (path: string, message: string, fix?: Fix) => out.push({ level: "error", path, message, fix });
  const warn = (path: string, message: string, fix?: Fix) => out.push({ level: "warning", path, message, fix });
  const info = (path: string, message: string) => out.push({ level: "info", path, message });

  // Limits and choices from the field list.
  for (const f of FIELDS) {
    const v = getPath(s, f.path);
    if (typeof v === "number") {
      if (!Number.isFinite(v)) err(f.path, `${f.label} must be a number.`);
      else if (f.min !== undefined && v < f.min) err(f.path, `${f.label} must be at least ${f.min}.`, { label: `Set to ${f.min}`, set: [[f.path, f.min]] });
      else if (f.max !== undefined && v > f.max) err(f.path, `${f.label} can be at most ${f.max}.`, { label: `Set to ${f.max}`, set: [[f.path, f.max]] });
      if (f.kind === "int" && Number.isFinite(v) && !Number.isInteger(v)) err(f.path, `${f.label} must be a whole number.`, { label: `Round to ${Math.round(v)}`, set: [[f.path, Math.round(v)]] });
    }
    if (f.kind === "choice" && f.choices && !f.choices.some((c) => c.value === v)) err(f.path, `${f.label}: choose one of ${f.choices.map((c) => c.label).join(", ")}.`);
  }

  // League.
  const name = s.basics.name.trim();
  if (!name) err("basics.name", "Give the league a name.");
  else if (name.length > 40) err("basics.name", "Keep the name to 40 characters.");
  else if (isRealClubName(name)) err("basics.name", "That is a real club's name. Pick one of your own: real names appear only as historical labels.");
  if (s.basics.humanSeats > s.basics.teams) err("basics.humanSeats", `There are only ${s.basics.teams} clubs.`, { label: `Set to ${s.basics.teams}`, set: [["basics.humanSeats", s.basics.teams]] });
  if (s.basics.humanSeats < s.basics.teams && !s.basics.cpuFill) info("basics.cpuFill", `${s.basics.teams - s.basics.humanSeats} seats are for CPU clubs, but CPU fill is off: the draft waits until a person takes each seat.`);
  if (s.basics.divisions > 0) {
    const per = s.basics.teams / s.basics.divisions;
    if (per < 3) err("basics.divisions", `${s.basics.divisions} divisions of ${s.basics.teams} clubs leaves fewer than 3 per division.`, { label: "One table", set: [["basics.divisions", 0]] });
    else if (!Number.isInteger(per)) warn("basics.divisions", `${s.basics.teams} clubs don't split evenly into ${s.basics.divisions} divisions; some will have one more club.`);
  }

  // Pool.
  if (s.pool.yearFrom > s.pool.yearTo) err("pool.yearFrom", "The first year is after the last year.", { label: "Swap them", set: [["pool.yearFrom", s.pool.yearTo], ["pool.yearTo", s.pool.yearFrom]] });
  if (!s.pool.includeMlb && !s.pool.include19th && !s.pool.includeFederal && !s.pool.includeNegroLeagues) err("pool.includeMlb", "Include at least one league.", { label: "Include the AL and NL", set: [["pool.includeMlb", true]] });
  if (s.pool.includeNegroLeagues && (s.pool.yearTo < 1920 || s.pool.yearFrom > 1948)) info("pool.includeNegroLeagues", "The recognized Negro Leagues seasons are 1920-1948, outside these years, so none are in the pool.");
  if (s.pool.includeFederal && (s.pool.yearTo < 1914 || s.pool.yearFrom > 1915)) info("pool.includeFederal", "The Federal League played in 1914 and 1915, outside these years.");
  const pool = stats?.cards ?? estimatePool(s);
  const need = s.basics.teams * (s.roster.active + s.roster.reserve);
  // With duplicates allowed across clubs, the pool only has to fill one club.
  const shared = s.pool.duplicates === "perLeague";
  if (shared && need > pool * 0.85) {
    err("pool.minCareerGames", `${s.basics.teams} clubs need ${need} players, and the pool has about ${pool.toLocaleString("en-US")}. Widen the pool or shrink the league.`,
      s.pool.minCareerGames > 0 ? { label: "Include everyone", set: [["pool.minCareerGames", 0]] }
        : !s.dynasty.on ? { label: "Let clubs share players", set: [["pool.duplicates", "perClub"]] }
        : { label: "Open every year and league", set: [["pool.yearFrom", 1871], ["pool.yearTo", 2025], ["pool.includeMlb", true], ["pool.include19th", true], ["pool.includeFederal", true], ["pool.includeNegroLeagues", true]] });
  } else if (shared && need > pool * 0.4) {
    warn("pool.minCareerGames", `Clubs will draft ${Math.round((100 * need) / pool)}% of the pool. Late rounds will be thin.`);
  }

  // Money.
  const floorCost = s.roster.active * s.economy.minSalary;
  if (s.economy.cap < floorCost) err("economy.cap", `A ${s.roster.active}-man roster at the $${s.economy.minSalary}M minimum costs $${floorCost.toFixed(1)}M, more than the cap.`, { label: `Set the cap to $${Math.ceil(floorCost * 2)}M`, set: [["economy.cap", Math.ceil(floorCost * 2)]] });
  const perPlayer = s.economy.cap / s.roster.active;
  if (perPlayer < 3) warn("economy.cap", `$${perPlayer.toFixed(1)}M a player is tight: expect one or two stars and a lot of bargain hunting.`);
  if (perPlayer > 25) warn("economy.cap", `$${perPlayer.toFixed(0)}M a player is loose: most clubs can afford most stars, so the draft order matters more than the budget.`);
  if (s.economy.capType === "soft" && !s.economy.luxuryTax && !s.economy.apron)
    warn("economy.luxuryTax", "A soft cap with no luxury tax and no apron is no cap at all: the club that spends most wins.", { label: "Tax $1.50 per $1 over", set: [["economy.luxuryTax", 1.5]] });
  if (s.economy.floor >= 0.95) warn("economy.floor", `A floor of ${Math.round(s.economy.floor * 100)}% leaves almost no room to build cheap: every club ends up spending the same.`);
  if (s.economy.capType === "soft" && s.economy.deadMoney === "full" && s.moves.freeAgency) info("economy.deadMoney", "With all of a released player's salary staying on the cap, expect few in-season releases.");
  if (s.economy.scale === "card") info("economy.scale", "Real-season prices failed the balance test (12 of 19 strategies in band); sim value passes (all 19).");

  // Roster.
  const r = s.roster;
  const spots = r.minPositionPlayers + r.minPitchers, most = FIELDS.find((f) => f.path === "roster.active")!.max!;
  if (spots > r.active) err("roster.active", `${r.minPositionPlayers} hitters and ${r.minPitchers} pitchers need ${spots} spots; the roster has ${r.active}.`, spots <= most ? { label: `Roster of ${spots}`, set: [["roster.active", spots]] }
    : { label: `Roster of ${most}, at least ${most - r.minPitchers} hitters`, set: [["roster.active", most], ["roster.minPositionPlayers", most - r.minPitchers]] });
  const lineup = s.rules.dh ? 9 : 8;
  if (r.minPositionPlayers < lineup) err("roster.minPositionPlayers", `A lineup needs ${lineup} position players.`, { label: `Set to ${lineup}`, set: [["roster.minPositionPlayers", lineup]] });
  if (r.maxPitchers > 0 && r.maxPitchers < r.minPitchers) err("roster.maxPitchers", `At most ${r.maxPitchers} pitchers is fewer than the ${r.minPitchers} a club must carry.`, { label: `At most ${r.minPitchers}`, set: [["roster.maxPitchers", r.minPitchers]] });
  if (r.maxPitchers > 0 && r.maxPitchers < r.rotation + 2) err("roster.maxPitchers", `A ${r.rotation}-man rotation and a bullpen need at least ${r.rotation + 2} pitchers.`, { label: `At most ${r.rotation + 2}`, set: [["roster.maxPitchers", r.rotation + 2]] });
  if (r.maxPitchers > 0 && r.active - r.maxPitchers > 30) warn("roster.maxPitchers", `${r.active - r.maxPitchers} position players on a ${r.active}-man roster: most of them will never play.`);
  if (r.rotation > r.minPitchers) err("roster.rotation", `A ${r.rotation}-man rotation needs at least ${r.rotation} pitchers.`, { label: `Pitchers at least ${r.rotation}`, set: [["roster.minPitchers", r.rotation]] });
  if (r.minRealPa > (r.active - r.minPitchers) * 600) warn("roster.minRealPa", `${r.minRealPa.toLocaleString("en-US")} real PA from at most ${r.active - r.minPitchers} hitters means nearly all of them must be full-time regulars.`);
  // Measured against the most pitchers a legal roster can carry, not the minimum.
  const maxPitchers = r.active - r.minPositionPlayers;
  if (r.minRealIp > maxPitchers * 180) warn("roster.minRealIp", `${r.minRealIp.toLocaleString("en-US")} real innings from at most ${maxPitchers} pitchers means a staff of workhorses.`);
  // Playing time (D-094): can the minimums cover a season under the cap?
  // At a 162-game pace a club bats about 38 times a game (36 without the DH)
  // and pitches 9 innings; 90% of that is the floor before regulars wear out.
  const cap = s.season.usageCap;
  if (cap > 0) {
    const needPa = 162 * (s.rules.dh ? 38.25 : 36.5), needIp = 162 * 9;
    const capFor = (min: number, need: number) => Math.ceil((0.9 * need) / min / 0.05) * 0.05;
    if (r.minRealPa > 0 && r.minRealPa * cap < 0.9 * needPa)
      warn("roster.minRealPa", `With a ${Math.round(cap * 100)}% playing-time cap, ${r.minRealPa.toLocaleString("en-US")} real PA covers ${Math.round((r.minRealPa * cap / needPa) * 100)}% of a season's plate appearances: a club built to the minimum runs out of rested hitters.`, { label: `Cap at ${Math.round(capFor(r.minRealPa, needPa) * 100)}%`, set: [["season.usageCap", capFor(r.minRealPa, needPa)]] });
    if (r.minRealIp > 0 && r.minRealIp * cap < 0.9 * needIp)
      warn("roster.minRealIp", `With a ${Math.round(cap * 100)}% playing-time cap, ${r.minRealIp.toLocaleString("en-US")} real innings covers ${Math.round((r.minRealIp * cap / needIp) * 100)}% of a season: a staff built to the minimum pitches tired.`, { label: `Cap at ${Math.round(capFor(r.minRealIp, needIp) * 100)}%`, set: [["season.usageCap", capFor(r.minRealIp, needIp)]] });
    if (!r.minRealPa && !r.minRealIp)
      info("season.usageCap", "No real-volume minimum: a club can draft part-timers and run short of rested players. Prices already charge for the time a card can't play.");
  }
  if (r.rotation === 4 && s.rules.fatigue) info("roster.rotation", "A four-man rotation with fatigue on: starters tire by August unless they were real workhorses.");

  // Draft.
  if (s.draft.type === "auction" && s.economy.capType === "soft") warn("draft.type", "An auction with a soft cap lets one club outbid everyone by paying the tax.");
  if (s.draft.type === "open" && s.pool.duplicates === "perLeague") info("pool.duplicates", "An open draft with one club per player is first come, first served: a player you want can be gone in a minute.");
  if ((s.draft.type === "snake" || s.draft.type === "auction") && s.pool.duplicates !== "perLeague") info("draft.type", `With rival clubs allowed the same player, a ${s.draft.type} only sets the order clubs build in: nobody can take a player away from you.`);
  if (s.draft.type === "open" && s.draft.lockDate && Number.isNaN(Date.parse(s.draft.lockDate))) err("draft.lockDate", "The lock date isn't a date. Use YYYY-MM-DD, or leave it blank to lock at the season start.", { label: "Lock at the season start", set: [["draft.lockDate", ""]] });
  if (s.parks.customParks && s.parks.customParkLimit === "off") info("parks.customParkLimit", "No limits: a custom park can play more extreme than any real park. The sim keeps every rate a valid probability, but one park can swing a season.");

  // Season.
  if ((s.season.games * s.basics.teams) % 2) info("season.games", `${s.basics.teams} clubs can't all play ${s.season.games} games: one will play ${s.season.games - 1}. Standings go by winning percentage. An even number of games comes out even.`);
  if (s.season.games % s.season.seriesLength !== 0) info("season.seriesLength", `${s.season.games} games don't split into ${s.season.seriesLength}-game series; a few series will be shorter.`);
  if (s.season.simHours.length !== Math.min(s.season.simsPerDay, 24)) {
    warn("season.simHours", `${s.season.simsPerDay} sim days a day needs ${s.season.simsPerDay} sim times; there are ${s.season.simHours.length}.`, { label: "Spread them evenly", set: [["season.simHours", spreadHours(s.season.simsPerDay)]] });
  }
  if (s.season.simHours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) err("season.simHours", "Sim times are hours from 0 to 23.");

  // Playoffs.
  const p = s.playoffs;
  if (p.teams > s.basics.teams) err("playoffs.teams", `Only ${s.basics.teams} clubs in the league.`, { label: `Top ${Math.floor(s.basics.teams / 2)}`, set: [["playoffs.teams", Math.floor(s.basics.teams / 2)]] });
  else if (p.teams > 1) {
    const rounds = bracketRounds(p.teams, p.byes);
    if (rounds === null) {
      const fixByes = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((b) => bracketRounds(p.teams, b) !== null);
      err("playoffs.byes", `${p.teams} playoff clubs with ${p.byes} byes doesn't make an even bracket.`, fixByes !== undefined ? { label: `${fixByes} byes`, set: [["playoffs.byes", fixByes]] } : undefined);
    } else if (rounds !== p.rounds.length) {
      const fixed = Array.from({ length: rounds }, (_, i) => p.rounds[i] ?? p.rounds[p.rounds.length - 1] ?? 7);
      err("playoffs.rounds", `This bracket has ${rounds} rounds; ${p.rounds.length} series lengths are set.`, { label: `Use ${fixed.join(", ")}`, set: [["playoffs.rounds", fixed]] });
    }
    if (p.rounds.some((g) => g < 1 || g % 2 === 0)) err("playoffs.rounds", "Series lengths must be odd (best of 1, 3, 5, 7...).");
    if (p.teams > s.basics.teams / 2 && s.season.games > 0) warn("playoffs.teams", `${p.teams} of ${s.basics.teams} clubs make it: the regular season matters less.`);
  }
  if (p.teams === 1) err("playoffs.teams", "One playoff club is just the best record: set 0.", { label: "No playoffs", set: [["playoffs.teams", 0]] });

  // Rules.
  if (s.rules.environment === "season" && (s.rules.environmentYear < 1871 || s.rules.environmentYear > 2025)) err("rules.environmentYear", "Pick a season from 1871 to 2025.");
  if (s.rules.eraBlend < 0.5) info("rules.eraBlend", "Low era adjustment plays raw stat lines: hitters from 1930 and 2000 grow, dead-ball hitters shrink.");

  // Moves and dynasty.
  if (s.moves.selfTrades && !s.basics.multiClub) info("moves.selfTrades", "Nobody can run two clubs in this league, so trades between your own clubs never come up.");
  if (s.moves.selfTrades && !s.moves.trades) info("moves.selfTrades", "Trades are off, so this does nothing.");
  if (s.season.games === 0) {
    if (s.playoffs.teams < 2) err("season.games", "With no regular season, the playoffs decide everything: let at least 2 clubs in.", { label: "Two clubs, best of 7", set: [["playoffs.teams", 2], ["playoffs.rounds", [7]], ["playoffs.byes", 0]] });
    else if (s.playoffs.teams < s.basics.teams) warn("season.games", `With no regular season, seeds are drawn at random and ${s.basics.teams - s.playoffs.teams} club${s.basics.teams - s.playoffs.teams === 1 ? "" : "s"} never play.`, { label: "Everyone makes the playoffs", set: [["playoffs.teams", s.basics.teams]] });
  }
  if (!s.moves.trades && s.moves.tradeReview !== "none") info("moves.tradeReview", "Trades are off, so trade review does nothing.");
  if (s.dynasty.on && s.dynasty.carry === "keepers" && s.dynasty.keepers >= s.roster.active) err("dynasty.keepers", "Keepers must be fewer than the roster.", { label: `Keep ${Math.floor(s.roster.active / 4)}`, set: [["dynasty.keepers", Math.floor(s.roster.active / 4)]] });
  if (s.dynasty.on && s.pool.duplicates !== "perLeague") err("pool.duplicates", "A dynasty follows each player from season to season, so a player can be on only one club.", { label: "One club per player", set: [["pool.duplicates", "perLeague"]] });
  if (s.dynasty.on && s.dynasty.rookieRounds > 0 && s.roster.reserve < 1) err("roster.reserve", "Drafted rookies wait in the reserve: give each club at least one reserve spot.", { label: `${Math.max(3, s.dynasty.rookieRounds * 2)} reserve spots`, set: [["roster.reserve", Math.max(3, s.dynasty.rookieRounds * 2)]] });
  if (s.dynasty.on && s.dynasty.world === "created" && s.real.mode !== "off") err("real.mode", "A made-up league has no real clubs: play it as a league of your own.", { label: "No real league", set: [["real.mode", "off"]] });
  if (s.dynasty.on && s.dynasty.world === "created" && s.pool.mode !== "season") err("pool.mode", "A made-up league's players are season cards that grow and age.", { label: "Any season", set: [["pool.mode", "season"]] });
  if (s.dynasty.on && s.dynasty.world === "created" && !s.dynasty.agingCards) warn("dynasty.agingCards", "Every player in a made-up league is generated: with development off, rookies never grow and veterans never fade.", { label: "Players develop", set: [["dynasty.agingCards", true]] });
  if (s.dynasty.on && s.dynasty.agingCards && s.pool.mode !== "season") info("dynasty.agingCards", "Players develop only in Any-season leagues; Peak cards stay the same.");
  return out;
}

export function applyFix(s: LeagueSettings, fix: Fix): LeagueSettings {
  return fix.set.reduce((acc, [path, v]) => setPath(acc, path, v), s);
}

export const isValid = (s: LeagueSettings, stats?: PoolStats) => !validate(s, stats).some((i) => i.level === "error");

const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

/** What the settings mean, in plain English, for the review step before saving. */
export function consequences(s: LeagueSettings, stats?: PoolStats, start?: Date): string[] {
  const out: string[] = [];
  const pool = stats?.cards ?? estimatePool(s);
  const drafted = s.basics.teams * s.roster.active;
  const cpu = s.basics.teams - s.basics.humanSeats;
  const head = `${plural(s.basics.teams, "club")}${cpu > 0 ? ` (${plural(s.basics.humanSeats, "seat")} for people, ${cpu} CPU)` : ""}, ${s.roster.active} players each`;
  if (s.pool.duplicates === "perLeague") out.push(`${head}: ${drafted.toLocaleString("en-US")} of about ${pool.toLocaleString("en-US")} cards get drafted (${Math.max(1, Math.round((100 * drafted) / pool))}%).`);
  else out.push(`${head}, chosen from about ${pool.toLocaleString("en-US")} cards. The same player can be on several clubs.`);
  out.push(`The $${s.economy.cap}M cap is $${(s.economy.cap / s.roster.active).toFixed(1)}M a player on average. A 5-win star costs about $${(s.economy.curveA + s.economy.curveB * 5 + s.economy.curveC * 25).toFixed(0)}M.`);
  if (s.economy.capType === "soft") {
    const apron = s.economy.apron ? `, up to $${Math.round(s.economy.cap * (1 + s.economy.apron))}M` : "";
    out.push(`Soft cap: a club may spend past $${s.economy.cap}M${apron}. Every $10M over costs $${(10 * s.economy.luxuryTax).toFixed(0)}M of next season's cap, and while over it signs only minimum-salary players.`);
  }
  if (s.economy.floor > 0) out.push(`Every club spends at least $${Math.round(s.economy.floor * s.economy.cap)}M by Opening Day.`);
  if (s.economy.capType === "soft" && s.moves.freeAgency && s.economy.deadMoney !== "none") out.push(s.economy.deadMoney === "full" ? "A player released in season keeps his whole salary on the cap." : "A player released in season keeps the rest of his salary on the cap: cut a $20M player halfway through and $10M stays.");
  if (s.economy.capType === "soft" && s.economy.rollover > 0) out.push(`${Math.round(s.economy.rollover * 100)}% of unspent cap room carries into next season (up to $${Math.round(0.1 * s.economy.cap)}M).`);
  if (s.roster.minRealPa || s.roster.minRealIp) out.push(`A legal club's real seasons add up to at least ${s.roster.minRealPa.toLocaleString("en-US")} plate appearances and ${s.roster.minRealIp.toLocaleString("en-US")} innings.`);

  // Draft length.
  const picks = drafted;
  if (s.draft.type === "snake" && s.draft.pickClock > 0) {
    const hours = (picks * s.draft.pickClock) / 3600;
    out.push(`Snake draft: ${picks} picks. At most ${hours.toFixed(1)} hours if every pick used the full ${s.draft.pickClock}-second clock; most finish in a third of that${s.draft.autoPickOnTimeout ? ", and nobody can stall it" : ""}.`);
  } else if (s.draft.type === "snake") out.push(`Snake draft with no clock: ${picks} picks at everyone's own pace; the next manager is notified on their turn.`);
  else if (s.draft.type === "open") {
    const lock = s.draft.lockDate ? `until ${s.draft.lockDate}` : s.draft.openHours > 0 ? `for ${plural(s.draft.openHours, "hour")}` : "until the season starts";
    const dupes = s.pool.duplicates === "perLeague" ? "First come, first served: a player you want can be gone in a minute." : s.pool.duplicates === "perClub" ? "Rivals can draft the same player, so nobody can take one away from you; you just can't carry him twice." : "Rivals can draft the same player, and a club may carry two seasons of one player.";
    out.push(`Open draft with no clock: add, drop and swap players as often as you like ${lock}. ${dupes}`);
  }
  else if (s.draft.type === "auction") out.push(`Auction: ${picks} players nominated in turn; each club bids from a $${s.economy.cap}M budget, raises of $${s.draft.minRaise}M.`);
  else out.push("Instant draft: every club auto-drafts in its chosen style. Play starts today.");

  { const lv = SCOUTING.findIndex((x) => x.value === s.draft.scouting); const L = SCOUTING[Math.max(0, lv)]!;
    out.push(`Scouting: ${L.label}. ${SCOUTING.slice(0, lv + 1).map((x) => x.adds.split(":")[0]).join("; ")}${lv < SCOUTING.length - 1 ? `. Hidden: ${SCOUTING.slice(lv + 1).map((x) => (x.adds.split(":")[0] ?? "").toLowerCase()).join("; ")}` : ""}. Prices come from the sim.`); }
  const r = s.roster;
  if (r.maxPitchers > 0) out.push(`Rosters carry at most ${r.maxPitchers} pitchers${s.rules.dh ? ", with a designated hitter" : " and no DH: pitchers bat"}.`);
  else if (!s.rules.dh) out.push("No DH: pitchers bat.");

  if (s.season.games === 0) {
    out.push(s.basics.teams === 2 ? "No regular season: the two clubs go straight to the series." : "No regular season: seeds are drawn at random and the playoffs start at once.");
  } else if (s.season.advance === "manual") {
    out.push(`${s.season.games} games, played when the commissioner presses play: a day, a week, a month or the rest of the season at once.`);
  } else {
  // Season length.
  const days = Math.ceil(s.season.games / s.season.simsPerDay);
  const rounds = s.playoffs.teams > 1 ? s.playoffs.rounds : [];
  const playoffDays = Math.ceil(rounds.reduce((a, g) => a + g, 0) / Math.max(1, s.season.simsPerDay)) + rounds.length;
  const total = days + playoffDays + (s.season.allStarBreak ? 1 : 0);
  const end = start ? new Date(start.getTime() + total * 86400000) : null;
  out.push(`${s.season.games} games at ${s.season.simsPerDay} a day: the regular season takes ${plural(days, "day")}; with the playoffs, about ${plural(total, "day")}${end ? `, ending around ${end.toLocaleDateString("en-US", { month: "long", day: "numeric" })}` : ""}.`);
  }
  if (s.playoffs.teams > 1) {
    const series = s.playoffs.rounds.map((g) => `best of ${g}`).join(", then ");
    out.push(`Playoffs: top ${s.playoffs.teams}${s.playoffs.byes ? `, the top ${s.playoffs.byes} skip round one` : ""}; ${series}.`);
  } else out.push("No playoffs: the best record wins the pennant.");

  // Play.
  const env = s.rules.environment === "average" ? "the average big-league season since 1947, about 4.4 runs a game for each club" : s.rules.environment === "neutral" ? "today's game (the 2019 American League), about 4.8 runs a game for each club" : `${s.rules.environmentYear}'s run environment`;
  out.push(`Games are played in ${env}, ${s.rules.dh ? "with" : "without"} the DH. Era adjustment ${Math.round(s.rules.eraBlend * 100)}%: ${s.rules.eraBlend >= 0.7 ? "a player is judged against his own league, so every era competes" : "raw stat lines carry more weight, so high-scoring eras gain"}.`);
  if (s.rules.parkStrength !== 1) out.push(`Park effects at ${Math.round(s.rules.parkStrength * 100)}% of real.`);
  if (s.rules.chaos !== 1) out.push(s.rules.chaos < 1 ? "Less luck than real baseball: the better club wins more often." : "More luck than real baseball: upsets come more often.");
  if (s.basics.multiClub) out.push(`One person may run several clubs.${s.moves.trades ? (s.moves.selfTrades ? " They may trade between their own clubs." : " Their clubs can't trade with each other.") : ""}`);
  if (s.season.usageCap > 0 && s.season.games > 0) out.push(`Playing-time cap: a card can play ${Math.round(s.season.usageCap * 100)}% of its real season, scaled to ${s.season.games} games. Past it he plays tired. A 120-inning reliever can't start every fifth day.`);
  if (s.dynasty.on && s.dynasty.world === "created") out.push("Every player is made up: a whole league of generated players at every age, with their own names and careers. No real player-season is in the pool.");
  if (s.dynasty.on) out.push(`Dynasty: ${s.dynasty.carry === "all" ? "every club keeps its whole roster" : `each club keeps its best ${s.dynasty.keepers}`} into next season${s.dynasty.agingCards ? ", every player a year older (growing or fading, priced again for what he is now)" : ""}.${s.dynasty.rookieRounds > 0 ? ` A ${s.dynasty.rookieRounds}-round rookie draft each offseason, worst record first, into a ${s.roster.reserve}-man reserve.` : ""}`);
  return out;
}
