/**
 * Team-season lookup: "1986 red sox", "86 sox", "BOS 1986", "boston 1986",
 * "1984-86 tigers", "homestead grays 1931", or "yankees" for every season of a
 * franchise.
 *
 * Real club names are used here as factual labels for real historical teams
 * (what a record book does). They are never offered as names for user teams.
 */
import { fold, tokens } from "./text.js";
import type { TeamSeason } from "./types.js";

/** Nicknames fans use that the record book doesn't. */
const NICKNAMES: Record<string, string[]> = {
  yanks: ["yankees"], cards: ["cardinals"], phils: ["phillies"], nats: ["nationals"], os: ["orioles"],
  bucs: ["pirates"], halos: ["angels"], jays: ["blue", "jays"], dbacks: ["diamondbacks"], cubbies: ["cubs"],
  tribe: ["indians"], rox: ["rockies"], stros: ["astros"], mariners: ["mariners"], ms: ["mariners"],
  as: ["athletics"], athletics: ["athletics"], bums: ["dodgers"], redlegs: ["reds"], barons: ["barons"],
  sox: ["sox"], redsox: ["red", "sox"], bosox: ["red", "sox"], whitesox: ["white", "sox"], chisox: ["white", "sox"], bluejays: ["blue", "jays"],
  pads: ["padres"], philly: ["philadelphia"], ny: ["new", "york"], kc: ["kansas", "city"], stl: ["st", "louis"], sf: ["san", "francisco"],
};

export interface TeamMatch {
  team: TeamSeason;
  score: number;
}

export interface TeamQuery {
  years: number[];
  /** Tokens that matched a team (consumed). */
  teamTokens: string[];
  /** Tokens left for name search. */
  rest: string[];
  matches: TeamMatch[];
}

export class TeamIndex {
  readonly teams: TeamSeason[];
  private readonly words: Map<TeamSeason, Set<string>>;
  private readonly byKey = new Map<string, TeamSeason>();
  readonly minYear: number;
  readonly maxYear: number;

  constructor(teams: TeamSeason[]) {
    this.teams = teams;
    this.words = new Map();
    for (const t of teams) {
      const w = new Set<string>([...tokens(t.name), ...tokens(t.franchName ?? ""), fold(t.id), fold(t.franch)]);
      if (t.br) w.add(fold(t.br));
      if (t.retro) w.add(fold(t.retro));
      this.words.set(t, w);
      this.byKey.set(teamKey(t.year, t.id), t);
    }
    this.minYear = Math.min(...teams.map((t) => t.year));
    this.maxYear = Math.max(...teams.map((t) => t.year));
  }

  get(year: number, id: string): TeamSeason | undefined {
    return this.byKey.get(teamKey(year, id));
  }

  /** Every season of the franchise this club-season belongs to. */
  franchise(franch: string): TeamSeason[] {
    return this.teams.filter((t) => t.franch === franch);
  }

  /**
   * Parse a free-text query into years, team matches and leftover name tokens.
   * A team match needs every team token to hit the club's words; a token can
   * be a prefix of 3+ letters ("yank" -> Yankees).
   */
  query(text: string): TeamQuery {
    // An apostrophe inside a word is part of it ("A's", "O'Neil"); one in front of a number isn't ("'86").
    const raw = text.replace(/(\p{L})[’'](?=\p{L})/gu, "$1").replace(/[’']/g, " ").split(/\s+/).filter(Boolean);
    const years: number[] = [];
    const words: string[] = [];
    for (const r of raw) {
      const range = /^(\d{2,4})\s*[-–]\s*(\d{2,4})$/.exec(r);
      if (range) {
        const a = this.year(range[1]!), b = this.year(range[2]!, a ?? undefined);
        if (a && b) {
          for (let y = Math.min(a, b); y <= Math.max(a, b); y++) years.push(y);
          continue;
        }
      }
      const y = /^\d{2}$|^\d{4}$/.test(r) ? this.year(r) : null;
      if (y) years.push(y);
      else words.push(...tokens(r));
    }
    const expanded = words.map((w) => NICKNAMES[w] ?? [w]);
    const yearSet = new Set(years);
    const scored: TeamMatch[] = [];
    let used: string[] = [];
    if (expanded.length) {
      // Longest run of leading-or-trailing tokens that names a team wins.
      for (let k = expanded.length; k >= 1 && !scored.length; k--) {
        for (const start of new Set([0, expanded.length - k])) {
          const group = expanded.slice(start, start + k).flat();
          const hits = this.teams.filter((t) => (!yearSet.size || yearSet.has(t.year)) && group.every((g) => this.hit(t, g)));
          if (hits.length) {
            used = words.slice(start, start + k);
            for (const t of hits) scored.push({ team: t, score: k + (t.won.ws ? 0.2 : 0) + t.players / 1000 });
            break;
          }
        }
      }
    } else if (yearSet.size) {
      // Years only: no team filter; the caller filters by year.
    }
    scored.sort((a, b) => b.score - a.score || b.team.year - a.team.year || a.team.name.localeCompare(b.team.name));
    const rest = words.filter((w) => !used.includes(w));
    return { years: [...yearSet].sort((a, b) => a - b), teamTokens: used, rest, matches: scored };
  }

  private hit(t: TeamSeason, token: string): boolean {
    const w = this.words.get(t)!;
    if (w.has(token)) return true;
    if (token.length >= 3) for (const x of w) if (x.startsWith(token)) return true;
    return false;
  }

  /** "1986" or "86" (-> the latest matching year with data; "05" -> 2005). */
  private year(s: string, near?: number): number | null {
    if (s.length === 4) {
      const y = Number(s);
      return y >= this.minYear && y <= this.maxYear ? y : null;
    }
    const n = Number(s);
    if (near !== undefined) {
      const c = Math.floor(near / 100) * 100 + n;
      return c >= near ? c : c + 100;
    }
    for (const c of [2000 + n, 1900 + n, 1800 + n]) if (c >= this.minYear && c <= this.maxYear) return c;
    return null;
  }
}

export const teamKey = (year: number, id: string) => `${year}:${id}`;

/** "1986 Boston Red Sox (95-66, AL pennant)". */
export function describeTeam(t: TeamSeason): string {
  const rec = t.w !== undefined && t.l !== undefined ? `${t.w}-${t.l}` : "";
  const honors = t.won.ws ? "won the World Series" : t.won.pennant ? `${t.lg} pennant` : t.won.div ? "division title" : "";
  const bits = [rec, honors].filter(Boolean).join(", ");
  return `${t.year} ${t.name}${bits ? ` (${bits})` : ""}`;
}
