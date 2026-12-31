/**
 * Real leagues (D-161): one real league-season's clubs with their real rosters.
 * In Real Season your drafted club takes one club's place; in Manager you run
 * one of them. Real club names here are factual labels for historical teams
 * (what a record book does), never names a person picks for a club.
 */
import { teamKey, type Card, type TeamIndex, type TeamSeason } from "@prime/draft";
import type { LeagueSettings } from "@prime/league";

export type RealMode = "off" | "join" | "manage";
export const realMode = (s: LeagueSettings): RealMode => s.real?.mode ?? "off";

/** Leagues the record book calls major; the rest are the Negro Leagues and the independent Black clubs. */
const LEAGUE_NAMES: Record<string, string> = {
  AL: "American League", NL: "National League", AA: "American Association", UA: "Union Association", PL: "Players' League",
  FL: "Federal League", NA: "National Association", NNL: "Negro National League", NN2: "Negro National League II", NAL: "Negro American League",
  ECL: "Eastern Colored League", ANL: "American Negro League", NSL: "Negro Southern League", EWL: "East-West League", IND: "Independent clubs",
};
export const leagueName = (lg: string) => LEAGUE_NAMES[lg] ?? lg;

export interface RealLeague { year: number; lg: string; teams: TeamSeason[]; games: number }

/** Clubs that make a league worth playing: at least four, each with enough carded players to field a team. */
const playable = (ts: TeamSeason[]) => ts.length >= 4 && ts.length <= 30 && ts.every((t) => t.players >= 9);

/** Every playable real league-season, newest first. */
export function realLeagues(index: TeamIndex): RealLeague[] {
  const by = new Map<string, TeamSeason[]>();
  for (const t of index.teams) {
    if (!(t.lg in LEAGUE_NAMES) || t.lg === "IND") continue; // independent clubs never played a league schedule
    const k = `${t.year}|${t.lg}`;
    const a = by.get(k);
    if (a) a.push(t); else by.set(k, [t]);
  }
  const out: RealLeague[] = [];
  for (const [k, ts] of by) {
    if (!playable(ts)) continue;
    const [y, lg] = k.split("|");
    out.push({ year: Number(y), lg: lg!, teams: [...ts].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.name.localeCompare(b.name)), games: realGames(ts) });
  }
  return out.sort((a, b) => b.year - a.year || a.lg.localeCompare(b.lg));
}

/** The season's length: the median club's decisions, rounded to an even number. */
function realGames(ts: TeamSeason[]): number {
  const g = ts.map((t) => (t.w ?? 0) + (t.l ?? 0)).sort((a, b) => a - b);
  const m = g[Math.floor(g.length / 2)] ?? 154;
  return Math.max(20, Math.round(m / 2) * 2);
}

export function findLeague(index: TeamIndex, year: number, lg: string): RealLeague | undefined {
  return realLeagues(index).find((l) => l.year === year && l.lg === lg);
}

/** The club a person takes: the named one, else the last-place club (Real Season) or the champion (Manager). */
export function realTarget(l: RealLeague, mode: RealMode, team: string): TeamSeason {
  return l.teams.find((t) => t.id === team) ?? (mode === "manage" ? l.teams[0]! : l.teams[l.teams.length - 1]!);
}

/**
 * Every person's club (D-171): the first person's, then `more` in order,
 * keeping only clubs of this league that nobody else took.
 */
export function realTargets(l: RealLeague, mode: RealMode, real: { team: string; more?: string[] }): TeamSeason[] {
  const out = [realTarget(l, mode, real.team)];
  // A club that isn't in this league (the year changed) or is taken goes to the next free club, so nobody loses their seat.
  for (const id of real.more ?? []) {
    const t = l.teams.find((x) => x.id === id && !out.some((o) => o.id === x.id)) ?? nextRealClub(l, mode, out);
    if (t) out.push(t);
  }
  return out;
}

/** The next club a new person would take: the best (manage) or worst (join) club nobody has yet. */
export function nextRealClub(l: RealLeague, mode: RealMode, taken: TeamSeason[]): TeamSeason | undefined {
  const free = l.teams.filter((t) => !taken.some((x) => x.id === t.id));
  return mode === "manage" ? free[0] : free[free.length - 1];
}

/** Did that league use the designated hitter? (AL from 1973, NL from 2022.) */
export const realDh = (year: number, lg: string) => (lg === "AL" && year >= 1973) || (lg === "NL" && year >= 2022);

/** Playoffs as close to that season's as one league allows: none before 1969, then a pennant series, then wild cards. */
function realPlayoffs(year: number): Pick<LeagueSettings["playoffs"], "teams" | "rounds" | "byes"> {
  if (year < 1969) return { teams: 0, rounds: [], byes: 0 };
  if (year < 1985) return { teams: 2, rounds: [5], byes: 0 };
  if (year < 1995) return { teams: 2, rounds: [7], byes: 0 };
  if (year < 2012) return { teams: 4, rounds: [5, 7], byes: 0 };
  return { teams: 6, rounds: [3, 5, 7], byes: 2 };
}

/**
 * What a real league can't do without, whatever its settings say: the clubs of
 * that league-season, in one table, and a real club for every person.
 */
export function seatReal(s: LeagueSettings, index: TeamIndex): LeagueSettings {
  const mode = realMode(s);
  if (mode === "off" || !s.real) return s;
  const l = findLeague(index, s.real.year, s.real.lg) ?? realLeagues(index)[0];
  if (!l) return s;
  const targets = realTargets(l, mode, s.real);
  return {
    ...s,
    real: { ...s.real, year: l.year, lg: l.lg, team: targets[0]!.id, more: targets.slice(1).map((t) => t.id) },
    basics: { ...s.basics, teams: l.teams.length, divisions: 0 },
  };
}

/**
 * A real league sized to the season just picked: its clubs, its schedule, its
 * year's game (the environment and the DH) and its playoff format. A person
 * may still change the schedule, the DH and the playoffs on the review step,
 * and the league keeps what they set (D-200).
 */
export function applyReal(s: LeagueSettings, index: TeamIndex): LeagueSettings {
  const out = seatReal(s, index);
  const l = out.real && realMode(out) !== "off" ? findLeague(index, out.real.year, out.real.lg) : undefined;
  if (!l) return out;
  const po = realPlayoffs(l.year);
  return {
    ...out,
    season: { ...out.season, games: l.games },
    playoffs: { ...out.playoffs, ...(po.teams > l.teams.length ? { teams: 0, rounds: [], byes: 0 } : po) },
    rules: { ...out.rules, environment: "season", environmentYear: l.year, dh: realDh(l.year, l.lg) },
  };
}

/** Of the players who appeared for several of a league's clubs that season, each plays for the one where he played most. */
export function mainClubs(cards: readonly Card[], year: number, ids: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of cards) {
    if (c.year !== year) continue;
    let best = "", g = -1;
    for (const [t, , n] of c.stints) if (ids.has(t) && n > g) { best = t; g = n; }
    if (best) out.set(c.person, best);
  }
  return out;
}

/** The record-book filter for one club-season's players. */
export const realFilter = (year: number, id: string) => ({ teams: [teamKey(year, id)] });
