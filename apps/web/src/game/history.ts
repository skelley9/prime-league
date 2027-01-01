/**
 * League history (D-101): when a season ends it goes into the league's
 * archive (champion, final table, awards, leaders), and the league can start
 * its next season with the same clubs. The record book is read from the
 * archive: champions by year, award winners, single-season records and each
 * club's all-time totals.
 */
import type { Pool } from "@prime/draft";
import { cardIdOf, table } from "@prime/season";
import { analyze, type Analytics } from "./analytics.js";
import { awards, type Award } from "./stats.js";
import { openLine, type ClubLogo, type LeagueSave } from "./model.js";
import { inductions, playerLines, type PlayerSeasonLine } from "./hall.js";
import { books, nextBonus } from "./money.js";
import { clubCards, cardLabel } from "./rules.js";
import { rivalArchive } from "./rivals.js";
import { almanacDays, type AlmanacNote } from "./almanac.js";
import { starGame, starLine, type StarLine } from "./allstar.js";
import { letGo, runBy, skipperOf } from "./skippers.js";

const fmtM = (x: number) => `$${x.toFixed(1)}M`;

export interface ClubLine {
  club: string; name: string; abbr: string; manager: string; human: boolean; color: number; logo?: ClubLogo;
  w: number; l: number; rs: number; ra: number;
  /** Playoff seed (1 = best), when the club made it. */
  seed?: number;
}

/** One stat's top players for a season, best first. */
export interface LeaderList { stat: string; label: string; rows: { who: string; club: string; value: number }[] }

export interface SeasonRecord {
  /** 1 for the league's first season. */
  n: number;
  ended: number;
  games: number;
  /** Club ids. */
  champion?: string;
  runnerUp?: string;
  /** Best regular-season record. */
  pennant: string;
  standings: ClubLine[];
  awards: Award[];
  leaders: LeaderList[];
  lg: { rpg: number; avg: number; era: number };
  /** The last series, game by game (club ids; a = the higher seed). */
  final?: { a: string; b: string; winsA: number; winsB: number; bestOf: number; games: { away: string; home: string; ar: number; hr: number; inn: number }[] };
  /** Each player worth remembering, for the Hall of Fame (D-115). Older saves lack it. */
  players?: PlayerSeasonLine[];
  /** Head to head (D-183), by pair key "idA|idB" (ids sorted): [wins of A, wins of B, close games (one run, extra innings or a walk-off)]. Playoffs included. */
  h2h?: Record<string, [number, number, number]>;
  /** Playoff series (D-183): club ids, a = the higher seed. */
  meetings?: { a: string; b: string; winner: string; round: number; winsA: number; winsB: number; bestOf: number; final: boolean }[];
  /** Divisions that season (D-183): club id -> division name. */
  divs?: Record<string, string>;
  /** The almanac's day-by-day log (D-186): feats and each day's best game. Older saves lack it. */
  days?: AlmanacNote[];
  /** The All-Star Game (D-206): the score, the MVP and everyone who was there. */
  star?: StarLine;
}

/** The stats the archive keeps, with how to read and show each. Low = lower is better. */
export const RECORD_STATS: { stat: string; label: string; kind: "bat" | "pit"; low?: boolean; qual?: boolean; fmt: (v: number) => string }[] = [
  { stat: "HR", label: "Home runs", kind: "bat", fmt: String },
  { stat: "RBI", label: "Runs batted in", kind: "bat", fmt: String },
  { stat: "H", label: "Hits", kind: "bat", fmt: String },
  { stat: "SB", label: "Stolen bases", kind: "bat", fmt: String },
  { stat: "AVG", label: "Batting average", kind: "bat", qual: true, fmt: (v) => v.toFixed(3).replace(/^0/, "") },
  { stat: "OPS+", label: "OPS+", kind: "bat", qual: true, fmt: (v) => v.toFixed(0) },
  { stat: "bWAR", label: "WAR (hitters)", kind: "bat", fmt: (v) => v.toFixed(1) },
  { stat: "W", label: "Wins", kind: "pit", fmt: String },
  { stat: "SO", label: "Strikeouts", kind: "pit", fmt: String },
  { stat: "SV", label: "Saves", kind: "pit", fmt: String },
  { stat: "ERA", label: "ERA", kind: "pit", low: true, qual: true, fmt: (v) => v.toFixed(2) },
  { stat: "pWAR", label: "WAR (pitchers)", kind: "pit", fmt: (v) => v.toFixed(1) },
];

const name = (pool: Pool, id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? `${cardLabel(c)}` : id; };

function leaders(a: Analytics, pool: Pool, top = 5): LeaderList[] {
  return RECORD_STATS.map((s) => {
    let rows: { id: string; club: string; value: number }[];
    if (s.kind === "bat") {
      const list = s.qual ? a.bat.filter((b) => b.t.PA >= a.lg.qPa) : a.bat;
      const get: Record<string, (b: (typeof a.bat)[number]) => number> = { HR: (b) => b.t.HR, RBI: (b) => b.t.RBI, H: (b) => b.t.H, SB: (b) => b.t.SB, AVG: (b) => b.avg, "OPS+": (b) => b.opsPlus, bWAR: (b) => b.war };
      rows = list.map((b) => ({ id: b.id, club: b.club, value: get[s.stat]!(b) }));
    } else {
      const list = s.qual ? a.pit.filter((p) => p.t.outs >= a.lg.qOuts) : a.pit;
      const get: Record<string, (p: (typeof a.pit)[number]) => number> = { W: (p) => p.t.W, SO: (p) => p.t.SO, SV: (p) => p.t.SV, ERA: (p) => p.era, pWAR: (p) => p.war };
      rows = list.map((p) => ({ id: p.id, club: p.club, value: get[s.stat]!(p) }));
    }
    rows = rows.filter((r) => Number.isFinite(r.value)).sort((x, y) => (s.low ? x.value - y.value : y.value - x.value)).slice(0, top);
    return { stat: s.stat, label: s.label, rows: rows.map((r) => ({ who: name(pool, r.id), club: r.club, value: r.value })) };
  });
}

/** The archive entry for a finished (or, at worst, partly played) season. */
export function seasonRecord(save: LeagueSave, pool: Pool): SeasonRecord {
  const st = save.season!;
  const t = table(st);
  const seeds = save.post?.seeds ?? [];
  const byId = new Map(save.clubs.map((c, i) => [c.id, { c, i }]));
  const standings: ClubLine[] = t.map((r) => {
    const { c, i } = byId.get(r.club)!;
    const seed = seeds.indexOf(i);
    return { club: c.id, name: c.name, abbr: c.abbr, manager: runBy(save, c, pool), human: c.human, color: c.color, ...(c.logo ? { logo: c.logo } : {}), w: r.w, l: r.l, rs: r.rs, ra: r.ra, ...(seed >= 0 ? { seed: seed + 1 } : {}) };
  });
  const a = analyze(save, st, pool);
  const champ = save.post?.champion;
  // The runner-up lost the last series.
  const final = save.post?.series.filter((s) => s.winner !== undefined).sort((x, y) => y.round - x.round)[0];
  const star = starLine(save, pool), sides = starGame(save), named = new Set(sides?.g ? [...sides.old, ...sides.new].map((x) => x.id) : []);
  const runnerUp = final && champ !== undefined ? (final.winner === final.a ? final.b : final.a) : undefined;
  return {
    n: save.seasonNo ?? 1,
    ended: Date.now(),
    games: st.games.length,
    champion: champ !== undefined ? save.clubs[champ]!.id : save.phase === "done" ? t[0]?.club : undefined,
    runnerUp: runnerUp !== undefined ? save.clubs[runnerUp]!.id : undefined,
    pennant: t[0]?.club ?? "",
    standings,
    awards: awards(save, pool),
    leaders: leaders(a, pool),
    players: playerLines(a, pool).map((p) => (named.has(`${p.card}@${p.club}`) ? { ...p, star: true } : p)),
    ...(final && save.post ? { final: {
      a: save.clubs[final.a]!.id, b: save.clubs[final.b]!.id, winsA: final.winsA, winsB: final.winsB, bestOf: final.bestOf,
      games: final.games.map((i) => save.post!.state.games[i]).filter((g) => !!g).map((g) => ({ away: g.away, home: g.home, ar: g.awayRuns, hr: g.homeRuns, inn: g.innings })),
    } } : {}),
    // Runs per team game: every game has two teams.
    lg: { rpg: a.lg.runs / Math.max(1, 2 * a.lg.games), avg: a.lg.avg, era: a.lg.era },
    ...rivalArchive(save, st),
    days: almanacDays(save, st),
    ...(star ? { star } : {}),
  };
}

/**
 * Close the season into the archive and open the next one: same clubs, same
 * settings, rosters kept (people can change them all before Opening Day, as
 * in any Standard build). With `rebuildCpu`, CPU clubs empty their rosters so
 * they can be built fresh; the caller runs the CPU build.
 */
export function nextSeason(save: LeagueSave, pool: Pool, opts: { rebuildCpu: boolean }): LeagueSave {
  const rec = seasonRecord(save, pool);
  const n = (save.seasonNo ?? 1) + 1;
  const base = save.seed.split("#")[0]!;
  const champ = rec.champion ? save.clubs.find((c) => c.id === rec.champion)?.name : undefined;
  // The books close (D-138): luxury tax and rollover set each club's cap for the new season;
  // trade cash, dead money and the moves log belong to the season that ended.
  const money: string[] = [];
  const clubs = save.clubs.map((c) => {
    const b = books(save.settings, c, clubCards(c, pool));
    const bonus = nextBonus(save.settings, b);
    if (b.tax > 0) money.push(`The ${c.name} owe ${fmtM(b.tax)} of luxury tax: their cap next season is ${fmtM(b.leagueCap + bonus)}.`);
    else if (bonus > 0) money.push(`The ${c.name} roll ${fmtM(bonus)} of unspent room into next season.`);
    // Everybody says they're done again (D-200): last season's word let a season open before a friend had touched a roster.
    const kept = { ...c, capAdj: undefined, dead: undefined, capBonus: bonus || undefined, ready: undefined, autoPick: undefined };
    // A town the league found for it is home by now (D-204).
    if (kept.home?.late) kept.home = { ...kept.home, late: undefined };
    return opts.rebuildCpu && !c.human ? { ...kept, slots: {} } : kept;
  });
  const moneyNews = money.map((text) => ({ day: 0, kind: "league" as const, clubs: [], text }));
  const { season: _s, post: _p, clock: _c, notes: _n, tx: _t, done: _d, star: _a, ...rest } = save;
  const history = [...(save.history ?? []), rec];
  // A CPU club that had that kind of season has somebody new in the dugout (D-205).
  const hires = clubs.flatMap((c) => {
    const r = rec.standings.find((x) => x.club === c.id);
    const was = r && letGo(rec, c.id) ? skipperOf(save, c, pool) : null, now = was ? skipperOf({ seed: save.seed, seasonNo: n, history }, c, pool) : null;
    return r && was && now ? [{ day: 0, kind: "league" as const, clubs: [c.id], text: `The ${c.name} let skipper ${was} go after a ${r.w}-${r.l} season. ${now} takes over.` }] : [];
  });
  const inducted = inductions(save, history);
  const hallNews = inducted.map((h) => ({ day: 0, kind: "league" as const, clubs: [], text: `HALL OF FAME: ${h.name} (${h.clubs.join(", ")}) is inducted. ${h.line}` }));
  return {
    ...rest, clubs, phase: "build", seasonNo: n, seed: `${base}#${n}`, history, updated: Date.now(),
    ...(inducted.length ? { hall: [...(save.hall ?? []), ...inducted] } : {}),
    news: [{ day: 0, kind: "league" as const, clubs: [], text: `${openLine(n, save.name)}${champ ? `. The ${champ} are the champions to beat` : ""}.` }, ...hires, ...moneyNews, ...hallNews, ...save.news].slice(0, 300),
  };
}

// --- The record book ----------------------------------------------------------

export interface ClubAllTime { club: string; name: string; abbr: string; color: number; logo?: ClubLogo; human: boolean; manager: string; seasons: number; w: number; l: number; titles: number; pennants: number; playoffs: number; bestW: number }

export interface BookRecord { label: string; who: string; club: string; abbr?: string; season: number; value: string }

export interface RecordBook {
  seasons: SeasonRecord[];
  clubs: ClubAllTime[];
  /** Single-season records, one best per stat, plus the next four. */
  records: { stat: string; label: string; rows: BookRecord[] }[];
  teamRecords: BookRecord[];
}

/** Build the record book from the archive (and the finished season on screen, if it isn't archived yet). */
export function recordBook(save: LeagueSave, current?: SeasonRecord): RecordBook {
  const seasons = [...(save.history ?? []), ...(current ? [current] : [])];
  const line = (id: string, rec: SeasonRecord) => rec.standings.find((s) => s.club === id) ?? save.clubs.find((c) => c.id === id);
  const clubs: ClubAllTime[] = save.clubs.map((c) => {
    const lines = seasons.map((s) => s.standings.find((x) => x.club === c.id)).filter((x): x is ClubLine => !!x);
    return {
      club: c.id, name: c.name, abbr: c.abbr, color: c.color, logo: c.logo, human: c.human, manager: c.manager,
      seasons: lines.length, w: lines.reduce((s, x) => s + x.w, 0), l: lines.reduce((s, x) => s + x.l, 0),
      titles: seasons.filter((s) => s.champion === c.id).length, pennants: seasons.filter((s) => s.pennant === c.id).length,
      playoffs: lines.filter((x) => x.seed !== undefined).length, bestW: Math.max(0, ...lines.map((x) => x.w)),
    };
  }).sort((a, b) => b.titles - a.titles || b.w / Math.max(1, b.w + b.l) - a.w / Math.max(1, a.w + a.l));
  const records = RECORD_STATS.map((s) => {
    const all = seasons.flatMap((rec) => (rec.leaders.find((l) => l.stat === s.stat)?.rows ?? []).map((r) => ({ ...r, season: rec.n, clubName: line(r.club, rec)?.name ?? r.club, abbr: line(r.club, rec)?.abbr })));
    all.sort((x, y) => (s.low ? x.value - y.value : y.value - x.value));
    return { stat: s.stat, label: s.label, rows: all.slice(0, 5).map((r) => ({ label: s.label, who: r.who, club: r.clubName, abbr: r.abbr, season: r.season, value: s.fmt(r.value) })) };
  });
  const lines = seasons.flatMap((rec) => rec.standings.map((x) => ({ ...x, season: rec.n, pct: x.w / Math.max(1, x.w + x.l), g: x.w + x.l })));
  const best = <T,>(list: T[], f: (x: T) => number) => list.reduce<T | null>((m, x) => (!m || f(x) > f(m) ? x : m), null);
  const teamRecords: BookRecord[] = [];
  const push = (label: string, x: (typeof lines)[number] | null, value: (x: (typeof lines)[number]) => string) => { if (x) teamRecords.push({ label, who: x.name, club: x.manager, season: x.season, value: value(x) }); };
  push("Best record", best(lines, (x) => x.pct), (x) => `${x.w}-${x.l}`);
  push("Worst record", best(lines, (x) => -x.pct), (x) => `${x.w}-${x.l}`);
  push("Most runs per game", best(lines, (x) => x.rs / Math.max(1, x.g)), (x) => `${x.rs} (${(x.rs / Math.max(1, x.g)).toFixed(2)})`);
  push("Fewest runs allowed per game", best(lines, (x) => -x.ra / Math.max(1, x.g)), (x) => `${x.ra} (${(x.ra / Math.max(1, x.g)).toFixed(2)})`);
  push("Best run differential per game", best(lines, (x) => (x.rs - x.ra) / Math.max(1, x.g)), (x) => `${x.rs - x.ra > 0 ? "+" : ""}${x.rs - x.ra}`);
  return { seasons, clubs, records, teamRecords };
}
