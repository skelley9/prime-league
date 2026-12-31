/**
 * Validation and consequences. Before a commissioner saves, the screen shows
 * (1) problems, each with a one-tap fix where there is one, and (2) what the
 * settings mean in plain English: how long the season runs, how deep the
 * pool is, what the cap buys, how the playoffs work.
 */
import { FIELDS, paceLine, priceOf, say } from "./fields.js";
import { getPath, setPath, type LeagueSettings } from "./settings.js";
import { isRealClubName } from "./names.js";
import { leagueName } from "./seasons.js";

/** An error has to be fixed first; a warning is worth a look; an info only sits beside its setting. */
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

/**
 * The bracket for this many playoff clubs. Only one number of byes ever fits:
 * enough to leave 1, 2, 4 or 8 clubs after the first round. The final keeps
 * its length, and an added first round is a shorter series than the next one,
 * as in the majors.
 */
export function bracketFor(teams: number, lengths: number[]): { byes: number; rounds: number[] } {
  let size = 2, n = 1;
  while (size < teams) { size *= 2; n++; }
  const rounds = lengths.slice(Math.max(0, lengths.length - n));
  while (rounds.length < n) rounds.unshift(rounds.length ? Math.max(Math.min(3, rounds[0]!), rounds[0]! - 2) : 7);
  return { byes: size - teams, rounds };
}

export function spreadHours(n: number): number[] {
  if (n >= 24) return Array.from({ length: 24 }, (_, i) => i);
  // More than 13 sim times can't fit 9 AM to 9 PM on the hour: spread them round the clock.
  if (n > 13) return Array.from({ length: n }, (_, i) => Math.floor((i * 24) / n));
  const start = 9, span = 12;
  return Array.from({ length: n }, (_, i) => Math.round(start + (n === 1 ? 0 : (span * i) / (n - 1))));
}

const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, w: string) => `${num(n)} ${w}${n === 1 ? "" : "s"}`;
const created = (s: LeagueSettings) => s.dynasty.on && s.dynasty.world === "created";
/** Somebody drafts a club: only when people run real clubs (D-161) is there no draft, no cap and no pool to check. */
const drafted = (s: LeagueSettings) => s.real.mode !== "manage";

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
      else if (f.min !== undefined && v < f.min) err(f.path, `${f.label}: at least ${say(f, f.min)}.`, { label: `Set to ${say(f, f.min)}`, set: [[f.path, f.min]] });
      else if (f.max !== undefined && v > f.max) err(f.path, `${f.label}: at most ${say(f, f.max)}.`, { label: `Set to ${say(f, f.max)}`, set: [[f.path, f.max]] });
      if (f.kind === "int" && Number.isFinite(v) && !Number.isInteger(v)) err(f.path, `${f.label} must be a whole number.`, { label: `Round to ${Math.round(v)}`, set: [[f.path, Math.round(v)]] });
    }
    if (f.kind === "choice" && f.choices && !f.choices.some((c) => c.value === v)) err(f.path, `${f.label}: choose one of ${f.choices.map((c) => c.label).join(", ")}.`);
  }

  // League.
  const name = s.basics.name.trim(), teams = s.basics.teams;
  if (!name) err("basics.name", "Give the league a name.");
  else if (name.length > 40) err("basics.name", "Keep the name to 40 characters.");
  else if (isRealClubName(name)) err("basics.name", "That is a real club's name. Pick one of your own: real names appear only as historical labels.");
  if (s.basics.divisions > 0) {
    const per = teams / s.basics.divisions;
    if (per < 3) err("basics.divisions", `${plural(s.basics.divisions, "division")} of ${teams} clubs leaves fewer than 3 in each.`, { label: "No divisions", set: [["basics.divisions", 0]] });
    else if (!Number.isInteger(per)) info("basics.divisions", `${teams} clubs don't split evenly into ${s.basics.divisions}: some divisions will have one more club.`);
  }

  // Pool: a made-up league has no real players to run short of, and a real club has its own.
  if (!created(s) && drafted(s)) {
    if (s.pool.yearFrom > s.pool.yearTo) err("pool.yearFrom", "The first year is after the last year.", { label: "Swap them", set: [["pool.yearFrom", s.pool.yearTo], ["pool.yearTo", s.pool.yearFrom]] });
    if (!s.pool.includeMlb && !s.pool.include19th && !s.pool.includeFederal && !s.pool.includeNegroLeagues) err("pool.includeMlb", "Include at least one league.", { label: "Include the AL and NL", set: [["pool.includeMlb", true]] });
    if (s.pool.includeNegroLeagues && (s.pool.yearTo < 1920 || s.pool.yearFrom > 1948)) info("pool.includeNegroLeagues", "None are in the pool: the major Negro Leagues played from 1920 to 1948, outside these years.");
    if (s.pool.includeFederal && (s.pool.yearTo < 1914 || s.pool.yearFrom > 1915)) info("pool.includeFederal", "None are in the pool: the Federal League played in 1914 and 1915, outside these years.");
    const pool = stats?.cards ?? estimatePool(s);
    const need = teams * (s.roster.active + s.roster.reserve);
    // When clubs can share a player, the pool only has to fill one club.
    const shared = s.pool.duplicates === "perLeague";
    if (shared && need > pool * 0.85) {
      err("pool.minCareerGames", `${teams} clubs need ${num(need)} players, and the pool has about ${num(pool)}. Widen the pool or shrink the league.`,
        s.pool.minCareerGames > 0 ? { label: "Include everyone", set: [["pool.minCareerGames", 0]] }
          : !s.dynasty.on ? { label: "Let clubs share players", set: [["pool.duplicates", "perClub"]] }
          : { label: "Open every year and league", set: [["pool.yearFrom", 1871], ["pool.yearTo", 2025], ["pool.includeMlb", true], ["pool.include19th", true], ["pool.includeFederal", true], ["pool.includeNegroLeagues", true]] });
    } else if (shared && need > pool * 0.4) {
      warn("pool.minCareerGames", `Clubs will draft ${Math.round((100 * need) / pool)}% of the pool, so the last picks will be thin.`);
    }
  }

  // Money.
  const floorCost = s.roster.active * s.economy.minSalary, perPlayer = s.economy.cap / s.roster.active;
  if (drafted(s)) {
    if (s.economy.cap < floorCost) err("economy.cap", `${s.roster.active} players at the $${s.economy.minSalary}M minimum cost $${floorCost.toFixed(1)}M, more than the cap.`, { label: `Set the cap to $${Math.ceil(floorCost * 2)}M`, set: [["economy.cap", Math.ceil(floorCost * 2)]] });
    if (perPlayer < 3) warn("economy.cap", `$${perPlayer.toFixed(1)}M a player is tight: expect one or two stars and a lot of bargain hunting.`);
    if (perPlayer > 25) warn("economy.cap", `$${perPlayer.toFixed(0)}M a player is loose: most clubs can afford most stars.`);
    if (s.economy.capType === "soft" && !s.economy.luxuryTax && !s.economy.apron)
      warn("economy.luxuryTax", "A soft cap with no luxury tax and no limit is no cap at all: the club that spends most wins.", { label: "Tax $1.5M for every $1M over", set: [["economy.luxuryTax", 1.5]] });
    if (s.economy.floor >= 0.95) warn("economy.floor", `A floor of ${Math.round(s.economy.floor * 100)}% leaves almost no room to build cheap: every club ends up spending the same.`);
  }

  // Roster.
  const r = s.roster;
  const spots = r.minPositionPlayers + r.minPitchers, most = FIELDS.find((f) => f.path === "roster.active")!.max!;
  if (spots > r.active) err("roster.active", `${r.minPositionPlayers} hitters and ${r.minPitchers} pitchers need ${spots} spots; the roster has ${r.active}.`, spots <= most ? { label: `Roster of ${spots}`, set: [["roster.active", spots]] }
    : { label: `Roster of ${most}, at least ${most - r.minPitchers} hitters`, set: [["roster.active", most], ["roster.minPositionPlayers", most - r.minPitchers]] });
  const lineup = s.rules.dh ? 9 : 8;
  if (r.minPositionPlayers < lineup) err("roster.minPositionPlayers", `A lineup needs ${lineup} hitters.`, { label: `Set to ${lineup}`, set: [["roster.minPositionPlayers", lineup]] });
  const arms = Math.max(r.minPitchers, r.rotation + 2);
  if (r.maxPitchers > 0 && r.maxPitchers < arms) err("roster.maxPitchers", r.minPitchers >= r.rotation + 2 ? `At most ${r.maxPitchers} pitchers is fewer than the ${r.minPitchers} a club must carry.` : `A ${r.rotation}-man rotation and a bullpen need at least ${arms} pitchers.`, { label: `At most ${arms}`, set: [["roster.maxPitchers", arms]] });
  if (r.maxPitchers > 0 && r.active - r.maxPitchers > 30) warn("roster.maxPitchers", `${r.active - r.maxPitchers} hitters on a ${r.active}-man roster: most of them will never play.`);
  if (r.rotation > r.minPitchers) err("roster.rotation", `A ${r.rotation}-man rotation needs at least ${r.rotation} pitchers.`, { label: `Pitchers at least ${r.rotation}`, set: [["roster.minPitchers", r.rotation]] });
  if (drafted(s) && r.minRealPa > (r.active - r.minPitchers) * 600) warn("roster.minRealPa", `${num(r.minRealPa)} real plate appearances from at most ${r.active - r.minPitchers} hitters means nearly all of them must be full-time regulars.`);
  // Measured against the most pitchers a legal roster can carry, not the minimum.
  const maxPitchers = r.active - r.minPositionPlayers;
  if (drafted(s) && r.minRealIp > maxPitchers * 180) warn("roster.minRealIp", `${num(r.minRealIp)} real innings from at most ${maxPitchers} pitchers means a staff of workhorses.`);
  // Playing time (D-094): can the minimums cover a season under the cap?
  // At a 162-game pace a club bats about 38 times a game (36 without the DH)
  // and pitches 9 innings; 90% of that is the floor before regulars wear out.
  const cap = s.season.usageCap;
  if (cap > 0 && s.season.games > 0 && drafted(s)) {
    const needPa = 162 * (s.rules.dh ? 38.25 : 36.5), needIp = 162 * 9;
    const capFor = (min: number, need: number) => Math.ceil((0.9 * need) / min / 0.05) * 0.05;
    const fix = (min: number, need: number): Fix => { const to = Math.round(capFor(min, need) * 100) / 100; return { label: `Cap at ${Math.round(to * 100)}%`, set: [["season.usageCap", to]] }; };
    if (r.minRealPa > 0 && r.minRealPa * cap < 0.9 * needPa)
      warn("roster.minRealPa", `With a ${Math.round(cap * 100)}% playing-time cap, ${num(r.minRealPa)} real plate appearances cover ${Math.round((r.minRealPa * cap / needPa) * 100)}% of a season: a club built to the minimum runs out of rested hitters.`, fix(r.minRealPa, needPa));
    if (r.minRealIp > 0 && r.minRealIp * cap < 0.9 * needIp)
      warn("roster.minRealIp", `With a ${Math.round(cap * 100)}% playing-time cap, ${num(r.minRealIp)} real innings cover ${Math.round((r.minRealIp * cap / needIp) * 100)}% of a season: a staff built to the minimum pitches tired.`, fix(r.minRealIp, needIp));
    if (!r.minRealPa && !r.minRealIp)
      info("season.usageCap", "Clubs need no real plate appearances or innings, so one built from part-timers can run short of rested players. Prices already charge for time a player can't play.");
  }

  // Season.
  if ((s.season.games * teams) % 2) info("season.games", `${teams} clubs can't all play ${s.season.games} games: one plays ${s.season.games - 1}, and standings go by winning percentage. An even number of games comes out even.`);
  if (s.season.advance === "scheduled") {
    if (s.season.simHours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) err("season.simHours", "Game times are hours from 0 to 23.", { label: "Spread them evenly", set: [["season.simHours", spreadHours(Math.max(1, s.season.simsPerDay))]] });
    else if (s.season.simHours.length !== Math.min(s.season.simsPerDay, 24)) warn("season.simHours", `${plural(s.season.simsPerDay, "day")} of games a day, but ${plural(s.season.simHours.length, "game time")}.`, { label: "Spread them evenly", set: [["season.simHours", spreadHours(s.season.simsPerDay)]] });
  }

  // Playoffs.
  const p = s.playoffs, bracket = bracketFor(p.teams, p.rounds);
  const playoffs = (n: number): [string, unknown][] => { const b = bracketFor(n, p.rounds); return [["playoffs.teams", n], ["playoffs.byes", b.byes], ["playoffs.rounds", b.rounds]]; };
  if (p.teams === 1) err("playoffs.teams", "One playoff club is just the best record.", { label: "No playoffs", set: [["playoffs.teams", 0]] });
  else if (p.teams > teams) { const n = Math.max(2, Math.floor(teams / 2)); err("playoffs.teams", `The league has only ${teams} clubs.`, { label: `Top ${n}`, set: playoffs(n) }); }
  else if (p.teams > 1) {
    if (p.rounds.length !== bracket.rounds.length || p.byes !== bracket.byes)
      err("playoffs.rounds", `${p.teams} playoff clubs play ${plural(bracket.rounds.length, "round")}${bracket.byes ? `, and the top ${bracket.byes === 1 ? "seed skips" : `${bracket.byes} skip`} the first` : ""}.`, { label: "Set it up", set: playoffs(p.teams) });
    else if (p.rounds.some((g) => g < 1 || g % 2 === 0)) err("playoffs.rounds", "A series is best of an odd number of games: 1, 3, 5, 7.", { label: "Fix the lengths", set: [["playoffs.rounds", p.rounds.map((g) => (g < 1 ? 1 : g % 2 ? g : g + 1))]] });
    if (p.teams > teams / 2 && teams > 3 && s.season.games > 0) warn("playoffs.teams", `${p.teams} of ${teams} clubs make it: the regular season matters less.`);
  }
  if (s.season.games === 0) {
    const all = Math.min(teams, FIELDS.find((f) => f.path === "playoffs.teams")!.max!);
    if (p.teams < 2) err("season.games", "With no regular season, the playoffs decide everything: let at least 2 clubs in.", { label: "Two clubs, best of 7", set: [["playoffs.teams", 2], ["playoffs.rounds", [7]], ["playoffs.byes", 0]] });
    else if (p.teams < all) warn("season.games", `With no regular season, seeds are drawn at random and ${plural(teams - p.teams, "club")} never play${teams - p.teams === 1 ? "s" : ""}.`, { label: all === teams ? "Everyone makes the playoffs" : `${all} make the playoffs`, set: playoffs(all) });
  }

  // Dynasty.
  if (s.dynasty.on) {
    if (s.dynasty.carry === "keepers" && s.dynasty.keepers >= r.active) err("dynasty.keepers", "Keepers must be fewer than the roster.", { label: `Keep ${Math.floor(r.active / 4)}`, set: [["dynasty.keepers", Math.floor(r.active / 4)]] });
    if (s.pool.duplicates !== "perLeague") err("pool.duplicates", "A dynasty follows each player from season to season, so a player can be on only one club.", { label: "One club per player", set: [["pool.duplicates", "perLeague"]] });
    if (s.dynasty.rookieRounds > 0 && r.reserve < 1) err("roster.reserve", "Drafted rookies wait in the reserve: give each club at least one spot there.", { label: `${Math.max(3, s.dynasty.rookieRounds * 2)} reserve spots`, set: [["roster.reserve", Math.max(3, s.dynasty.rookieRounds * 2)]] });
    if (s.dynasty.agingCards && s.pool.mode !== "season" && !created(s)) info("dynasty.agingCards", "Players develop only when you draft any season; peak seasons stay the same.");
  }
  if (created(s)) {
    if (s.real.mode !== "off") err("real.mode", "A made-up league has no real clubs: play it as a league of your own.", { label: "No real league", set: [["real.mode", "off"]] });
    if (s.pool.mode !== "season") err("pool.mode", "A made-up league's players are season cards that grow and age.", { label: "Any season", set: [["pool.mode", "season"]] });
    if (!s.dynasty.agingCards) warn("dynasty.agingCards", "With development off, made-up rookies never grow and veterans never fade.", { label: "Players develop", set: [["dynasty.agingCards", true]] });
  }
  return out;
}

export function applyFix(s: LeagueSettings, fix: Fix): LeagueSettings {
  return fix.set.reduce((acc, [path, v]) => setPath(acc, path, v), s);
}

export const isValid = (s: LeagueSettings, stats?: PoolStats) => !validate(s, stats).some((i) => i.level === "error");

const SEES: Record<LeagueSettings["draft"]["scouting"], string> = {
  box: "Managers see real season lines only: no OPS+, no grades, no projections.",
  stats: "Managers see real season lines and league-adjusted stats like OPS+, ERA+ and FIP. Grades and projections stay hidden.",
  grades: "Managers see real stats and 20-80 scouting grades. Projections stay hidden.",
  full: "Managers see everything: real stats, scouting grades and the sim's own projections.",
};

/** What the settings mean, in plain English, for the review step before saving. */
export function consequences(s: LeagueSettings, stats?: PoolStats): string[] {
  const out: string[] = [];
  const { economy: e, roster: r, season, playoffs: p } = s;
  const lg = `${s.real.year} ${s.real.lg}`;

  // Who plays, and how a club is built.
  if (s.real.mode === "manage") out.push(`Every club is a real club of the ${lg} with the players it really had. You run one of them.`);
  else {
    if (s.real.mode === "join") out.push(`Your club takes a real club's place in the ${lg}. The other clubs play their real rosters.`);
    const from = created(s) ? "a whole league of made-up players, rookies to veterans" : `about ${num(stats?.cards ?? estimatePool(s))} ${s.pool.mode === "season" ? "player-seasons" : "players"}`;
    out.push(`${s.real.mode === "join" ? `A club is ${r.active} players` : `${plural(s.basics.teams, "club")} of ${r.active} players each`}, picked from ${from}.`);
    const dupes = s.pool.duplicates === "perLeague" ? "Each player goes to one club, first come, first served; CPU clubs pick after the people."
      : s.pool.duplicates === "perClub" ? "Rivals can pick the same player, so nobody can take one away from you; you just can't carry him twice."
      : "Rivals can pick the same player, and a club may carry two seasons of him.";
    out.push(`No draft clock: add, drop and swap players as often as you like until the season starts. ${dupes}`);
    out.push(`The $${e.cap}M cap is $${(e.cap / r.active).toFixed(1)}M a player on average${e.scale === "card" ? "" : `; a 5-win star costs about $${priceOf(s, 5).toFixed(0)}M`}.`);
    if (e.capType === "soft") out.push(`It's a soft cap: a club may go over it${e.apron ? `, up to $${Math.round(e.cap * (1 + e.apron))}M` : ""}, ${e.luxuryTax ? `but every $10M over costs $${Number((10 * e.luxuryTax).toFixed(1))}M of next season's cap, and` : "but"} until it's back under it signs only minimum-salary players.`);
    if (e.floor > 0) out.push(`Every club spends at least $${Math.round(e.floor * e.cap)}M by Opening Day.`);
    if (r.minRealPa || r.minRealIp) out.push(`Every club's real seasons add up to at least ${[r.minRealPa ? `${num(r.minRealPa)} plate appearances` : "", r.minRealIp ? `${num(r.minRealIp)} innings` : ""].filter(Boolean).join(" and ")}, so nobody wins with a roster of hot weeks.`);
    if (r.maxPitchers > 0) out.push(`At most ${r.maxPitchers} of the ${r.active} are pitchers.`);
  }
  out.push(`${SEES[s.draft.scouting] ?? SEES.stats}${s.draft.ratings ? " Every player shows 0-100 ratings too." : ""}`);

  // The games.
  const env = s.rules.environment === "average" ? "the average big-league season since 1947, about 4.4 runs a game for each club" : s.rules.environment === "neutral" ? "the world of the 2019 American League, about 4.8 runs a game for each club" : `the world of the ${s.rules.environmentYear} ${leagueName(s.rules.environmentLeague)}`;
  out.push(`Games are played in ${env}, ${s.rules.dh ? "with the designated hitter" : "with no designated hitter: pitchers bat"}. Players are judged against their own time, so every era competes.`);
  if (season.games === 0) out.push(s.basics.teams === 2 ? "No regular season: the two clubs go straight to the series." : "No regular season: seeds are drawn at random and the playoffs start at once.");
  else if (season.advance === "manual") out.push(`${season.games} games, played when the commissioner presses play: a day, a week, a month or the rest of the season at once.`);
  if (season.advance === "scheduled") out.push(`The league plays ${plural(season.simsPerDay, "day")} of games every day by itself. ${paceLine(s)}`);
  if (season.games > 0 && season.usageCap > 0) out.push(`A player can play ${Math.round(season.usageCap * 100)}% of his real season${season.games === 162 ? "" : `, scaled to ${season.games} games`}; past that he plays tired. A 120-inning reliever can't start every fifth day.`);
  if (p.teams > 1) out.push(`The top ${p.teams} make the playoffs${p.byes ? `, and the top ${p.byes === 1 ? "seed skips" : `${p.byes} skip`} the first round` : ""}: ${p.rounds.map((g) => `best of ${g}`).join(", then ")}.`);
  else out.push("No playoffs: the best record takes the pennant.");
  if (s.rules.parkStrength !== 1) out.push(s.rules.parkStrength ? `Parks matter ${Math.round(s.rules.parkStrength * 100)}% as much as they really do.` : "Parks make no difference.");
  if (s.basics.multiClub) out.push(`One person may run several clubs.${s.moves.trades ? (s.moves.selfTrades ? " They may trade between their own clubs." : " Their clubs can't trade with each other.") : ""}`);
  if (s.dynasty.on) out.push(`When a season ends, ${s.dynasty.carry === "all" ? "every club keeps its whole roster" : `each club keeps its best ${s.dynasty.keepers}`} for the next one${s.dynasty.agingCards ? ", every player a year older and priced again for what he is now" : ""}.${s.dynasty.rookieRounds > 0 ? ` A ${s.dynasty.rookieRounds}-round rookie draft, worst record first, stocks each club's ${r.reserve}-man reserve.` : ""}`);
  return out;
}
