/**
 * Changing one setting by hand (D-200). A few settings hang on others: the
 * game times on the pace, the byes and series on how many clubs make the
 * playoffs, divisions and playoff places on the size of the league, the league
 * a season's scoring comes from on the year, one club per player on a dynasty.
 * Those follow by themselves, so a person never has to repair a bracket or a
 * timetable. Anything they set themselves stays.
 */
import { fromPreset } from "./presets.js";
import { DEFAULTS, setPath, type LeagueSettings } from "./settings.js";
import { leagueThatYear } from "./seasons.js";
import { bracketFor, spreadHours } from "./validate.js";

/** Divisions a league this size starts with: the format's own while each has at least 3 clubs. */
export function divisionsFor(teams: number, base: LeagueSettings = DEFAULTS): number {
  let d = base.basics.divisions;
  while (d > 1 && teams / d < 3) d--;
  return d > 1 ? d : 0;
}

/** Playoff clubs a league this size starts with: the format's own while that's no more than half the league. */
export function playoffClubsFor(teams: number, base: LeagueSettings = DEFAULTS): number {
  const n = base.playoffs.teams;
  return n <= 2 || n <= teams / 2 ? Math.min(n, teams) : teams >= 8 ? 4 : 2;
}

/** The settings after a person changes one, with the ones that hang on it kept in step. `base` is the format they started from. */
export function change(s: LeagueSettings, path: string, value: unknown, base: LeagueSettings = DEFAULTS): LeagueSettings {
  const out = setPath(s, path, value);
  const whole = typeof value === "number" && Number.isInteger(value);
  const playoffs = (teams: number, lengths: number[]) => Object.assign(out.playoffs, { teams }, teams > 1 ? bracketFor(teams, lengths) : {});
  if (path === "season.simsPerDay" && whole && value >= 1 && value <= 24) out.season.simHours = spreadHours(value);
  if (path === "season.simHours" && Array.isArray(value)) {
    const hours = [...new Set(value as number[])].sort((a, b) => a - b);
    // Somebody has to play the games: the last time left stays.
    if (!hours.length) return s;
    out.season.simHours = hours;
    out.season.simsPerDay = hours.length;
  }
  if (path === "playoffs.teams" && whole) playoffs(value, s.playoffs.rounds);
  // A year without the league that was picked plays in one it had (D-201).
  if (path === "rules.environmentYear" && whole) out.rules.environmentLeague = leagueThatYear(value, s.rules.environmentLeague);
  if (path === "basics.teams" && whole && value >= 2) {
    const was = s.basics.teams;
    if (s.basics.divisions === divisionsFor(was, base)) out.basics.divisions = divisionsFor(value, base);
    const now = playoffClubsFor(value, base);
    if (s.playoffs.teams === playoffClubsFor(was, base) && now !== s.playoffs.teams) playoffs(now, base.playoffs.rounds);
  }
  if (path === "dynasty.on" && value !== s.dynasty.on) {
    if (value) {
      const d = fromPreset("dynasty");
      out.dynasty = { ...d.dynasty };
      out.roster.reserve = s.roster.reserve || d.roster.reserve;
      out.pool.duplicates = "perLeague";
    } else {
      out.roster.reserve = 0;
      if (!base.dynasty.on) out.pool.duplicates = base.pool.duplicates;
    }
  }
  // A made-up league's players are season cards that grow and age (D-166).
  if (path === "dynasty.world" && value === "created") { out.pool.mode = "season"; out.dynasty.agingCards = true; }
  return out;
}
