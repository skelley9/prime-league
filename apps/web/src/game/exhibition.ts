/**
 * The exhibition (D-208): any two real clubs that ever were, one game or a best
 * of seven, with no account and no league. Inside it is a two-club series that
 * nobody keeps. The home club's season sets the scoring and the DH rule, each
 * club plays its home games in its own park, and both field the men they really
 * had, in the jobs they really had (`regulars`).
 *
 * The same two clubs, pitchers and seed always play the same game, so a link
 * brings a friend the very game you watched.
 */
import { clubShare, eligible, isHitter, isPitcher, isStarter, leagueFamily, regulars, type Card, type Pool, type TeamIndex, type TeamSeason } from "@prime/draft";
import { fromPreset, hadDh, leaguesIn, nicknameOf, withDefaults, type LeagueSettings } from "@prime/league";
import type { GameData } from "../data/load.js";
import { cardIdOf } from "@prime/season";
import { hash } from "./avatar.js";
import { simPostDay, startSeason, type StoredGame } from "./league.js";
import { PENNANTS, SAVE_VERSION, type ClubSave, type LeagueSave } from "./model.js";
import { parkOfClub } from "./parks.js";
import { mainClubs } from "./real.js";
import { environment, leaguePool, shapeRange } from "./rules.js";

/** A game to play: two club-seasons ("1927NYA"), the luck it's played with, and how many games. */
export interface Match {
  away: string;
  home: string;
  seed: string;
  bestOf: 1 | 7;
  /** Who starts, by his place in each club's rotation: 0 is the ace. */
  arms?: [number, number];
}

export const clubKey = (t: TeamSeason) => `${t.year}${t.id}`;
export const clubAt = (teams: TeamIndex, key: string): TeamSeason | undefined => teams.get(Number(key.slice(0, 4)), key.slice(4));
/** Clubs with enough men on file to take the field. */
export const canPlay = (t: TeamSeason) => t.players >= 9;
export const newSeed = () => Math.random().toString(36).slice(2, 8);

/** A match as it goes in a link: "1998NYA.1927NYA.k3f9x2", with the length and the starters only when they aren't the usual. */
export const writeMatch = (m: Match) =>
  [m.away, m.home, m.seed, ...(m.bestOf === 7 || m.arms?.some((x) => x > 0) ? [String(m.bestOf)] : []), ...(m.arms?.some((x) => x > 0) ? [m.arms.join("-")] : [])].join(".");

export function readMatch(text: string): Match | null {
  const m = /^(\d{4}[A-Z0-9]{1,4})\.(\d{4}[A-Z0-9]{1,4})\.([a-z0-9]{1,16})(?:\.(1|7)(?:\.(\d)-(\d))?)?$/.exec(text.trim());
  if (!m || m[1] === m[2]) return null;
  return { away: m[1]!, home: m[2]!, seed: m[3]!, bestOf: m[4] === "7" ? 7 : 1, ...(m[5] ? { arms: [Number(m[5]), Number(m[6])] } : {}) };
}

/** Clubs whose whole name is the nickname, or whose last word alone says little. */
const WHOLE = /^(cuban|all cubans|page fence|stars of|pollock)/i;
/** The club's nickname: "Yankees", "American Giants", "Cuban X Giants". */
export function nick(t: TeamSeason): string {
  const n = t.name.replace(/\s*\(.*\)$/, "").replace(/ of Havana$/, "");
  return WHOLE.test(n) ? n : n.includes("/") && !n.includes(" ") ? n : / Club$/.test(n) ? n.replace(/ Club$/, "") : nicknameOf(n);
}
/** "1927 Yankees". */
export const shortName = (t: TeamSeason) => `${t.year} ${nick(t)}`;

/** Where they played, as their name has it: "New York" for the Yankees, nothing for the Cuban X Giants. */
export const placeOf = (t: TeamSeason) => { const n = t.name.replace(/\s*\(.*\)$/, ""), i = n.lastIndexOf(nick(t)); return i > 0 ? n.slice(0, i).trim() : ""; };

/** What the season came to, in a few words. */
export function honors(t: TeamSeason): string {
  if (t.won.ws) return leagueFamily(t.lg) === "mlb" ? "Won the World Series" : "Won the Negro World Series";
  return t.won.pennant ? "Won the pennant" : t.won.div ? "Won the division" : t.won.wc ? "Wild card" : t.rank ? `Finished ${t.rank}${t.rank % 10 === 1 && t.rank % 100 !== 11 ? "st" : t.rank % 10 === 2 && t.rank % 100 !== 12 ? "nd" : t.rank % 10 === 3 && t.rank % 100 !== 13 ? "rd" : "th"}` : "";
}
export const record = (t: TeamSeason) => (t.w !== undefined && t.l !== undefined ? `${t.w}-${t.l}` : "");
export const pct = (t: TeamSeason) => (t.w ?? 0) / Math.max(1, (t.w ?? 0) + (t.l ?? 0));

/** A game worth seeing, and why in a line. Every number in these is on the clubs' or the players' own pages. */
export interface Dream { away: string; home: string; names: [string, string]; bestOf?: 7; arms?: [number, number]; title: string; line: string }
export const DREAMS: Dream[] = [
  { away: "1998NYA", home: "1927NYA", names: ["1998 Yankees", "1927 Yankees"], title: "Two sweeps", line: "Each of these Yankee clubs won its World Series in four straight." },
  { away: "2001SEA", home: "1906CHN", names: ["2001 Mariners", "1906 Cubs"], title: "116 and 116", line: "Nobody has won more games in a season. Neither club won the World Series." },
  { away: "1943HG", home: "1942KCM", names: ["1943 Grays", "1942 Monarchs"], arms: [0, 1], title: "Gibson against Paige", line: "Josh Gibson's Grays, in Satchel Paige's park." },
  { away: "1884PRO", home: "2024LAN", names: ["1884 Grays", "2024 Dodgers"], title: "Old Hoss meets Ohtani", line: "A man who won 60 games pitches to a man who hit 54 home runs." },
  { away: "1935PC", home: "1935DET", names: ["1935 Crawfords", "1935 Tigers"], title: "Champions of 1935", line: "The best of two leagues that the color line kept apart." },
  { away: "1968DET", home: "1968SLN", names: ["1968 Tigers", "1968 Cardinals"], title: "31 wins against 1.12", line: "Denny McLain and Bob Gibson, both in the year of the pitcher." },
  { away: "2004BOS", home: "2004NYA", names: ["2004 Red Sox", "2004 Yankees"], bestOf: 7, title: "Seven more", line: "Boston came back from three games down that October. Play it over." },
  { away: "1972OAK", home: "1975CIN", names: ["1972 Athletics", "1975 Reds"], title: "Mustaches and the Machine", line: "The A's won three World Series in a row. Then the Reds won two." },
  { away: "1986BOS", home: "1986NYN", names: ["1986 Red Sox", "1986 Mets"], title: "Back to Shea", line: "Boston was one strike away there in Game 6. Once more." },
  { away: "2024CHA", home: "1962NYN", names: ["2024 White Sox", "1962 Mets"], title: "121 losses at 120", line: "Somebody has to win this one." },
  { away: "1929KCM", home: "1929PHA", names: ["1929 Monarchs", "1929 Athletics"], title: "The best of 1929", line: "The Monarchs went 62-17 in their league, the A's 104-46 in theirs." },
  { away: "1954CLE", home: "1954NY1", names: ["1954 Indians", "1954 Giants"], title: "111 wins, then none", line: "Cleveland won 111 and was swept in the World Series." },
  { away: "1969NYN", home: "1969BAL", names: ["1969 Mets", "1969 Orioles"], arms: [1, 0], title: "The miracle, again", line: "Baltimore won 109. The Mets won the World Series." },
  { away: "1899CL4", home: "1927NYA", names: ["1899 Spiders", "1927 Yankees"], title: "A mismatch for the ages", line: "The Spiders went 20-134. It's only one game." },
];

/** Tonight's game: the same for everybody who looks on the same day. */
export function tonight(now = new Date()): { dream: Dream; match: Match } {
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000), dream = DREAMS[day % DREAMS.length]!;
  return { dream, match: matchOf(dream, `d${day}`) };
}
export const matchOf = (d: Dream, seed: string): Match => ({ away: d.away, home: d.home, seed, bestOf: d.bestOf ?? 1, ...(d.arms ? { arms: d.arms } : {}) });

/** Any two clubs, one of them a winner about half the time, so the surprise is often a good one. */
export function surprise(teams: TeamIndex, random = Math.random): Match {
  const all = teams.teams.filter((t) => canPlay(t) && t.players >= 15 && record(t)), won = all.filter((t) => t.won.pennant);
  const draw = (xs: TeamSeason[]) => xs[Math.floor(random() * xs.length)]!;
  const a = draw(random() < 0.5 ? won : all);
  let b = draw(random() < 0.5 ? won : all);
  while (clubKey(b) === clubKey(a)) b = draw(all);
  return { away: clubKey(a), home: clubKey(b), seed: newSeed(), bestOf: 1 };
}

/** Two clubs on paper, filled and priced for the home club's season: what every game between them starts from. */
export interface Fixture { save: LeagueSave; pool: Pool; away: TeamSeason; home: TeamSeason }

/** The letters each club gets on the scoreboard: NYY and BOS, or '27 and '98 for two clubs with the same ones. */
export function scoreboard(away: TeamSeason, home: TeamSeason): [string, string] {
  const code = (t: TeamSeason) => (t.br ?? t.id).slice(0, 4), yy = (t: TeamSeason) => `'${String(t.year).slice(2)}`;
  return code(away) !== code(home) ? [code(away), code(home)] : yy(away) !== yy(home) ? [yy(away), yy(home)] : ["VIS", "HOM"];
}

const rgb = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
const apart = (a: number, b: number) => { const [p, q] = [rgb(PENNANTS[a]![0]), rgb(PENNANTS[b]![0])]; return Math.hypot(...p.map((x, i) => x - q[i]!)); };
/** The colors each club wears here: dealt by the club, since its real ones aren't ours to use, and never two that look alike. */
export function colors(away: TeamSeason, home: TeamSeason): [number, number] {
  const n = PENNANTS.length, h = hash(home.franch) % n;
  let a = hash(away.franch) % n;
  while (apart(a, h) < 110) a = (a + 5) % n;
  return [a, h];
}

const FIELD = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"] as const;
const cache = new Map<string, Fixture>();

/**
 * A club's own men in their own jobs. The spots it had nobody for stay open:
 * Al Spalding started 60 of Chicago's 66 games in 1876, and nobody else's
 * pitcher should turn up to start one here.
 */
function own(t: TeamSeason, men: Card[], s: LeagueSettings): Pick<ClubSave, "shape"> & { slots: Record<string, Card> } {
  const range = shapeRange(s), starts = men.filter(isStarter).map((c) => (c.pline?.gs ?? 0) * clubShare(c, t.id)), all = starts.reduce((a, b) => a + b, 0);
  const turns = Math.min(s.roster.rotation, Math.max(1, starts.filter((x) => x > all * (t.year < 1893 ? 1 / 9 : 1 / 50)).length));
  // The game counts three starters at least, so a club with fewer carries empty turns.
  const rotation = Math.max(range.rotation[0], turns), arms = men.filter((c) => isPitcher(c) && (c.pos === "P" || c.twoWay)).length;
  const pitchers = Math.min(range.pitchers[1], Math.max(range.pitchers[0], arms + rotation - turns));
  return { shape: { pitchers, rotation }, slots: regulars(men, t.id, { dh: s.rules.dh, rotation: turns, bullpen: pitchers - rotation, bench: s.roster.active - range.lineup - pitchers }) };
}

export function fixture(data: GameData, away: TeamSeason, home: TeamSeason): Fixture {
  const key = `${clubKey(away)}.${clubKey(home)}`, hit = cache.get(key);
  if (hit) return hit;
  // Independent clubs had no league to take the scoring from: the visitors' then, or an average season.
  const world = [home, away].find((t) => leaguesIn(t.year).some((l) => l.lg === t.lg));
  const settings = withDefaults({
    rules: { dh: hadDh(home.year, home.lg), environment: world ? "season" : "average", environmentYear: world?.year ?? home.year, environmentLeague: world?.lg ?? "AL", extraInningsRunner: false, fatigue: true },
    pool: { yearFrom: 1871, yearTo: 2100, includeNegroLeagues: true, includeFederal: true, include19th: true, includeMlb: true, minCareerGames: 0, minSeasonAb: 0, minSeasonIp: 0 },
  }, fromPreset("series", "Exhibition"));
  const clubs = [away, home], spots = [...FIELD.filter((p) => p !== "DH" || settings.rules.dh), "SP1"];
  // A man who played for both that year is with the one he played more for.
  const main = away.year === home.year ? mainClubs(data.season, home.year, new Set([away.id, home.id])) : null;
  const men = clubs.map((t) => (c: Card) => c.year === t.year && c.stints.some(([x]) => x === t.id) && (main?.get(c.person) ?? t.id) === t.id);
  // Seven clubs in all of history are a man short, six of them only where there's a DH: somebody of their own year stands in.
  const year = (t: TeamSeason) => (c: Card) => c.year === t.year && leagueFamily(c.lg) === leagueFamily(t.lg);
  const short = clubs.filter((t, i) => { const x = own(t, data.season.filter(men[i]!), settings).slots; return spots.some((k) => !x[k]); });
  const cards = data.season.filter((c) => men.some((f) => f(c)) || short.some((t) => year(t)(c)));
  const pool = leaguePool(cards, settings, environment(settings, data.envs), data.teams, data.spread);
  const letters = scoreboard(away, home), worn = colors(away, home), taken = new Set<string>();
  const sides = clubs.map((t, i) => {
    const x = own(t, pool.cards.filter(men[i]!), settings);
    for (const c of Object.values(x.slots)) taken.add(c.person);
    return x;
  });
  const save: LeagueSave = {
    v: SAVE_VERSION, id: "exhibition", name: "Exhibition", presetId: "series", settings, dataset: data.meta.dataset, seed: key, created: 0, updated: 0,
    clubs: clubs.map((t, i): ClubSave => {
      const { shape, slots } = sides[i]!;
      for (const k of spots) if (!slots[k]) {
        const can = (c: Card) => (k === "SP1" ? isStarter(c) : k === "DH" ? isHitter(c) : isHitter(c) && eligible(c, k as (typeof FIELD)[number]));
        const c = pool.cards.filter((x) => year(t)(x) && !taken.has(x.person) && can(x)).sort((a, b) => a.salary - b.salary || (b.pa ?? 0) - (a.pa ?? 0))[0];
        if (c) { slots[k] = c; taken.add(c.person); }
      }
      return {
        id: `c${i}`, name: shortName(t), abbr: letters[i]!, human: false, manager: "", style: "balanced", color: worn[i]!, shape,
        slots: Object.fromEntries(Object.entries(slots).map(([k, c]) => [k, c.id])), orderStyle: "real", tactics: { hook: 1, steal: 1, bunt: 0.02 },
        // The regulars start against either hand: with no season to pace, a part-timer who hit .350 in May would start every game.
        plan: { platoons: FIELD.filter((k) => slots[k]).map((k) => ({ pos: k, vsR: slots[k]!.id, vsL: slots[k]!.id })), ...(t.year < 1893 ? { starterRest: 3 } : {}) },
        park: parkOfClub(t, data.parks), real: { year: t.year, id: t.id, lg: t.lg, w: t.w, l: t.l, ...(t.mgr ? { mgr: t.mgr } : {}) },
      };
    }),
    phase: "build", seasonNo: 1, history: [], active: 0, news: [],
  };
  const out: Fixture = { save, pool, away, home };
  if (cache.size > 7) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

/** Each club's starters in turn, the ace first. */
export const starters = (f: Fixture, side: 0 | 1): Card[] =>
  Object.keys(f.save.clubs[side]!.slots).filter((k) => /^SP\d/.test(k)).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2))).map((k) => f.pool.byId.get(f.save.clubs[side]!.slots[k]!)!).filter(Boolean);

/** A man picked to start goes to the front of the rotation; the others keep their turns. */
function arm(c: ClubSave, n: number): ClubSave {
  const turn = Object.keys(c.slots).filter((k) => /^SP\d/.test(k)).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  if (n < 1 || n >= turn.length) return c;
  const ids = turn.map((k) => c.slots[k]!), [pick] = ids.splice(n, 1);
  return { ...c, slots: { ...c.slots, ...Object.fromEntries([pick!, ...ids].map((id, i) => [turn[i]!, id])) } };
}

/** The series before its first pitch, at the home club's park. */
export function begin(f: Fixture, m: Match, data: GameData): LeagueSave {
  const settings = { ...f.save.settings, playoffs: { ...f.save.settings.playoffs, rounds: [m.bestOf] } };
  const clubs = f.save.clubs.map((c, i) => arm(c, m.arms?.[i as 0 | 1] ?? 0));
  const s = startSeason({ ...f.save, id: `x${m.seed}`, seed: `${m.away}|${m.home}|${m.seed}`, settings, clubs }, f.pool, data);
  return { ...s, post: { ...s.post!, seeds: [1, 0], series: [{ ...s.post!.series[0]!, a: 1, b: 0 }] } };
}

/** The next game of it, with every play. */
export function play(s: LeagueSave, f: Fixture, data: GameData): { save: LeagueSave; game: StoredGame | undefined } {
  const r = simPostDay(s, f.pool, data);
  return { save: r.save, game: r.games[0] };
}

/** One club's nine in the order they bat (1 to 9 as scorers count the field, 10 the DH), and who starts. */
export interface Nine { order: { card: Card; pos: number }[]; arm: Card }
/** Who plays, read off the first game itself, so the card on the page is the card that's played. */
export function lineups(f: Fixture, m: Match, data: GameData): [Nine, Nine] | null {
  const box = play(begin(f, { ...m, bestOf: 1 }, data), f, data).game?.box;
  if (!box) return null;
  const card = (id: string) => f.pool.byId.get(cardIdOf(id))!;
  // The first man listed in each spot started there; a reliever has the spot of the man he came in for.
  const nine = (t: typeof box.away): Nine => ({
    order: Array.from({ length: 9 }, (_, i) => t.batting.find((b) => b.slot === i)!).filter(Boolean).map((b) => ({ card: card(b.id), pos: b.pos ?? 0 })),
    arm: card(t.pitching[0]!.id),
  });
  return [nine(box.away), nine(box.home)];
}
/** How big a season a man had, as a fan counts it: how far above the ordinary (OPS+, ERA+), for how long, and the home runs. */
const fame = (c: Card, arm: boolean) => (arm ? (((c.pline?.eraPlus ?? 100) - 80) * (c.ip ?? 0)) / 220 : (((c.line?.opsPlus ?? 100) - 80) * (c.pa ?? 0)) / 600 + (c.line?.hr ?? 0) / 2);
/** The man on the poster and the bats with him. A pitcher somebody picked out of turn is always the one. */
export function billing(n: Nine, picked = false): { star: Card; cast: Card[] } {
  const bats = n.order.filter((x) => x.pos !== 1).map((x) => x.card).sort((a, b) => fame(b, false) - fame(a, false));
  const star = picked || fame(n.arm, true) > fame(bats[0]!, false) ? n.arm : bats[0]!;
  return { star, cast: bats.filter((c) => c !== star).slice(0, 3) };
}

/** Wins so far: the visitors', then the home club's. */
export const wins = (s: LeagueSave): [number, number] => [s.post?.series[0]?.winsB ?? 0, s.post?.series[0]?.winsA ?? 0];

/** The same first game over again with other luck, `n` times from `from` on: the visitors' runs and the home club's, each time. */
export function again(f: Fixture, m: Match, data: GameData, from: number, n: number): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const { box } = play(begin(f, { ...m, bestOf: 1, seed: `${m.seed}t${from + i}` }, data), f, data).game!;
    return [box.away.runs, box.home.runs];
  });
}
