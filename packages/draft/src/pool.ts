/**
 * The draft pool and its search. One query box understands names, years and
 * team-seasons ("babe ruth 1927", "1986 red sox", "86 sox lefties" is a
 * filter chip away); everything else is structured filters.
 */
import { eligible, isHitter, isPitcher, type SlotPos } from "./positions.js";
import { teamKey, type TeamIndex, type TeamMatch } from "./teams.js";
import { fold, tokens } from "./text.js";
import { clubSeasons, leagueFamily, type Card, type Hand, type TeamSeason } from "./types.js";

export interface Filters {
  /** Free text: names, years, teams. */
  text?: string;
  /** Club-seasons ("1986:BOS"); a card matches if the player appeared for any of them (any season of his career, for a Prime card). */
  teams?: string[];
  /** Franchise ids ("BOS"): every season of the franchise. */
  franchises?: string[];
  yearMin?: number;
  yearMax?: number;
  family?: ("mlb" | "negro")[];
  leagues?: string[];
  role?: "hitter" | "pitcher" | "any";
  /** Eligible at any of these (C, SS, SP, RP, ...). */
  positions?: SlotPos[];
  bats?: Hand[];
  throws?: Hand[];
  salaryMin?: number;
  salaryMax?: number;
  warMin?: number;
  ovrMin?: number;
  /** Season minimums. */
  minPA?: number;
  minIP?: number;
  /** Season games at a 162-game pace. */
  minG162?: number;
  /** Career games at a 162-game pace ("pool depth"). */
  minCareerG162?: number;
  ageMin?: number;
  ageMax?: number;
  /** People already on a roster in this league. */
  excludePersons?: Set<string>;
  /** A dynasty's made-up players pass the year and league filters (D-166): they belong to no real season. */
  gen?: boolean;
}

export type SortKey = "war" | "salary" | "value" | "ovr" | "year" | "name";

export interface SearchResult {
  cards: Card[];
  /** Team-seasons the text resolved to, best first. */
  teams: TeamMatch[];
  years: number[];
  /** Plain-language echo of what was searched. */
  understood: string;
}

const push = (m: Map<string, Card[]>, k: string, c: Card) => { const l = m.get(k); if (l) l.push(c); else m.set(k, [c]); };

export class Pool {
  readonly cards: Card[];
  readonly byId = new Map<string, Card>();
  // The other ways in are made the first time somebody asks (D-211): a league opens without waiting for them.
  private persons?: Map<string, Card[]>;
  private clubs?: Map<string, Card[]>;
  private names?: Map<Card, string>;

  constructor(cards: Card[], readonly teams?: TeamIndex) {
    this.cards = cards;
    for (const c of cards) this.byId.set(c.id, c);
  }

  /** Everybody's seasons, in the pool's order. */
  get byPerson(): Map<string, Card[]> {
    if (!this.persons) { this.persons = new Map(); for (const c of this.cards) push(this.persons, c.person, c); }
    return this.persons;
  }

  private get byTeam(): Map<string, Card[]> {
    if (!this.clubs) { this.clubs = new Map(); for (const c of this.cards) for (const [year, team] of clubSeasons(c)) push(this.clubs, teamKey(year, team), c); }
    return this.clubs;
  }

  /** Names as a search reads them: plain letters. */
  private get folded(): Map<Card, string> {
    if (!this.names) {
      this.names = new Map();
      const plain = new Map<string, string>();
      for (const c of this.cards) {
        let n = plain.get(c.name);
        if (n === undefined) plain.set(c.name, (n = fold(c.name)));
        this.names.set(c, n);
      }
    }
    return this.names;
  }

  /** A new pool of the cards that pass (a league's eligibility rules, such as pool depth). */
  subset(keep: (c: Card) => boolean): Pool {
    return new Pool(this.cards.filter(keep), this.teams);
  }

  /** Cards of everyone who appeared for a club-season (their Prime card, in a Prime pool). */
  roster(year: number, team: string): Card[] {
    return this.byTeam.get(teamKey(year, team)) ?? [];
  }

  /** Cards that pass, in order; `sort` null leaves them in the pool's own order, for a caller that sorts them itself. */
  search(f: Filters, sort: SortKey | null = "war", limit = Infinity): SearchResult {
    let teamKeys: Set<string> | null = f.teams?.length ? new Set(f.teams) : null;
    let years: number[] = [];
    let nameTokens: string[] = [];
    let matches: TeamMatch[] = [];
    if (f.text?.trim()) {
      if (this.teams) {
        const q = this.teams.query(f.text);
        years = q.years;
        nameTokens = q.rest;
        matches = q.matches;
        // "Red Ruffing" is a name, not "Red(s) + ruffing": when the words left
        // over after a team match would also work as a full name, read it as one.
        if (matches.length && q.rest.length) {
          const all = [...q.teamTokens, ...q.rest];
          if (this.cards.some((c) => all.every((t) => this.folded.get(c)!.includes(t)))) {
            matches = [];
            nameTokens = all;
          }
        }
        if (matches.length) {
          const keys = matches.map((m) => teamKey(m.team.year, m.team.id));
          teamKeys = teamKeys ? new Set(keys.filter((k) => teamKeys!.has(k))) : new Set(keys);
        }
      } else {
        nameTokens = tokens(f.text);
      }
    }
    const franch = f.franchises?.length && this.teams
      ? new Set(this.teams.teams.filter((t) => f.franchises!.includes(t.franch)).map((t) => teamKey(t.year, t.id)))
      : null;
    const yearSet = years.length && !matches.length ? new Set(years) : null;

    const out = this.cards.filter((c) => {
      if (f.excludePersons?.has(c.person)) return false;
      if (teamKeys && !clubSeasons(c).some(([y, t]) => teamKeys!.has(teamKey(y, t)))) return false;
      if (franch && !clubSeasons(c).some(([y, t]) => franch.has(teamKey(y, t)))) return false;
      if (yearSet && !yearSet.has(c.year)) return false;
      if (nameTokens.length) {
        const n = this.folded.get(c)!;
        if (!nameTokens.every((t) => n.includes(t))) return false;
      }
      const free = f.gen && !!c.dyn?.gen;
      if (!free && f.yearMin !== undefined && c.year < f.yearMin) return false;
      if (!free && f.yearMax !== undefined && c.year > f.yearMax) return false;
      if (!free && f.family?.length && !f.family.includes(leagueFamily(c.lg))) return false;
      if (!free && f.leagues?.length && !c.stints.some(([, lg]) => f.leagues!.includes(lg))) return false;
      if (f.role === "hitter" && !isHitter(c)) return false;
      if (f.role === "pitcher" && !isPitcher(c)) return false;
      if (f.positions?.length && !f.positions.some((p) => eligible(c, p))) return false;
      if (f.bats?.length && !f.bats.includes(c.bats)) return false;
      if (f.throws?.length && !f.throws.includes(c.throws)) return false;
      if (f.salaryMin !== undefined && c.salary < f.salaryMin) return false;
      if (f.salaryMax !== undefined && c.salary > f.salaryMax) return false;
      if (f.warMin !== undefined && c.war < f.warMin) return false;
      if (f.ovrMin !== undefined && (c.ovr ?? 0) < f.ovrMin) return false;
      if (f.minPA !== undefined && (c.pa ?? 0) < f.minPA) return false;
      if (f.minIP !== undefined && (c.ip ?? 0) < f.minIP) return false;
      if (f.minG162 !== undefined && (c.g162 ?? 0) < f.minG162) return false;
      if (f.minCareerG162 !== undefined && (c.careerG162 ?? 0) < f.minCareerG162) return false;
      if (f.ageMin !== undefined && (c.age === undefined || c.age < f.ageMin)) return false;
      if (f.ageMax !== undefined && (c.age === undefined || c.age > f.ageMax)) return false;
      return true;
    });
    if (sort) out.sort(SORTS[sort]);
    const understood = describeQuery(matches, years, nameTokens);
    return { cards: Number.isFinite(limit) ? out.slice(0, limit) : out, teams: matches, years, understood };
  }
}

const SORTS: Record<SortKey, (a: Card, b: Card) => number> = {
  war: (a, b) => b.war - a.war,
  salary: (a, b) => b.salary - a.salary,
  value: (a, b) => b.war / Math.max(b.salary, 0.5) - a.war / Math.max(a.salary, 0.5),
  ovr: (a, b) => (b.ovr ?? 0) - (a.ovr ?? 0) || b.war - a.war,
  year: (a, b) => a.year - b.year || b.war - a.war,
  name: (a, b) => a.name.localeCompare(b.name) || a.year - b.year,
};

function describeQuery(matches: TeamMatch[], years: number[], names: string[]): string {
  const parts: string[] = [];
  if (matches.length) {
    const top = matches.slice(0, 3).map((m) => `${m.team.year} ${m.team.name}`);
    parts.push(matches.length > 3 ? `${top.join(", ")} and ${matches.length - 3} more club-seasons` : top.join(", "));
  } else if (years.length) {
    parts.push(years.length > 2 ? `${years[0]}-${years[years.length - 1]}` : years.join(", "));
  }
  if (names.length) parts.push(`name contains "${names.join(" ")}"`);
  return parts.join(" · ");
}

export type { TeamSeason };
