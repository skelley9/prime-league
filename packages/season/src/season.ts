/**
 * Season: a schedule played a day at a time (D-094).
 *
 * `createSeason` sets the schedule and each club's depth chart; `simDays`
 * plays the next days and returns the updated state. State is plain JSON (card
 * ids, counters, totals), so the app can store it between scheduled sims and
 * replay any day from its seed. Cards are passed in each call, never stored.
 */
import { simulateGame, type BatLine, type GameResult, type LeagueContext, type ManagerSettings, type ParkFactors, type PitLine } from "@prime/engine";
import type { Card, OrderStyle } from "@prime/draft";
import { cpuDepth, newUse, pickStarter, planDay, type ClubSpec, type DayRules, type DepthChart, type PlayerUse } from "./manager.js";
import { makeSchedule, type ScheduledGame } from "./schedule.js";
import { INJURY_RATES, rollInjury, type Injury } from "./injury.js";
import { Rng } from "@prime/engine";
import { addSplits, type PlayerSplits } from "./splits.js";

export interface SeasonSettings {
  games: number;
  seriesLength: number;
  dh: boolean;
  /** Share of each card's real season it may play; 0 = no limit (season.usageCap). */
  usageCap: number;
  /** Rest between games for pitchers, catchers and everyday players (rules.fatigue). */
  fatigue: boolean;
  /** Bench bats start against the hand they hit best (rules.platoon). */
  platoon: boolean;
  rotation: number;
  /** League-wide off day after this many series. */
  offDayEvery?: number;
  /** A runner starts on second in extra innings (rules.extraInningsRunner). */
  extraInningsRunner?: boolean;
  /** Relievers face three batters or finish the inning (rules.threeBatterMin). */
  threeBatterMin?: boolean;
  /** Players get hurt and miss games (rules.injuries, D-113). */
  injuries?: boolean;
  /** These are playoff games (D-200): see `pickStarter`. */
  playoffs?: boolean;
  /** Clubs with the same record (playoffs.tiebreak, D-200). Seasons begun before the setting did anything have none and go by run difference. */
  ties?: "headToHead" | "runDiff";
}

export interface SeasonClub extends ClubSpec {
  park?: ParkFactors | null;
}

export interface Standing {
  club: string;
  w: number;
  l: number;
  t: number;
  rs: number;
  ra: number;
  homeW: number;
  homeL: number;
  /** Last results, newest last ("W" / "L" / "T"), at most 10. */
  last: string[];
}

export interface GameSummary {
  day: number;
  away: string;
  home: string;
  awayRuns: number;
  homeRuns: number;
  innings: number;
  wp: string | null;
  lp: string | null;
  sv: string | null;
  seed: string;
  /** Starting pitchers' card ids, [away, home] (absent in older saves). */
  sp?: [string, string];
  /** Runs by inning, [away, home]; a home half not batted is left off (absent in older saves). */
  ls?: [number[], number[]];
}

export type BatTotals = Omit<BatLine, "id"> & { G: number; GS: number };
export type PitTotals = Omit<PitLine, "id"> & { G: number };

export interface SeasonState {
  seed: string;
  /** The league's scoring calibration (D-158), set at Opening Day; absent in older saves and uncalibrated leagues. */
  calib?: number[];
  settings: SeasonSettings;
  clubs: string[];
  depth: DepthChart[];
  rotIdx: number[];
  schedule: ScheduledGame[];
  /** Index of the next unplayed game in `schedule`. */
  next: number;
  standings: Standing[];
  use: Record<string, PlayerUse>;
  bat: Record<string, BatTotals>;
  pit: Record<string, PitTotals>;
  games: GameSummary[];
  /** The manager's log: [day, club, note]. */
  log: [number, string, string][];
  /** Who is hurt now, by card id (D-113). */
  injured?: Record<string, Injury>;
  /** Every injury this season, oldest first. */
  injuries?: (Injury & { id: string; club: string })[];
  /** Season splits by player id (D-130); absent in saves made before them. */
  splits?: Record<string, PlayerSplits>;
}

/** Hurt on this game day? */
export const isInjured = (st: Pick<SeasonState, "injured">, id: string, day: number) => (st.injured?.[id]?.until ?? -1) > day;

/**
 * A club's own copy of its cards (D-096). Stats, rest and playing time are kept
 * by card id, so when rival clubs may hold the same player-season each club's
 * copy needs its own id: "ruthba01-1927@3". `cardIdOf` gives the real id back.
 */
export const clubCards = (clubId: string, roster: Card[]): Card[] => roster.map((c) => (c.id.includes("@") ? c : { ...c, id: `${c.id}@${clubId}` }));
export const cardIdOf = (id: string): string => { const i = id.indexOf("@"); return i < 0 ? id : id.slice(0, i); };

export function createSeason(args: { clubs: SeasonClub[]; settings: SeasonSettings; seed: string | number }): SeasonState {
  const owner = new Map<string, string>();
  for (const c of args.clubs) for (const k of c.roster) {
    const o = owner.get(k.id);
    if (o && o !== c.id) throw new Error(`${k.name} ${k.year} (${k.id}) is on ${o} and ${c.id}: give each club its own copy with clubCards().`);
    owner.set(k.id, c.id);
  }
  const s = args.settings;
  const seed = String(args.seed);
  return {
    seed, settings: s,
    clubs: args.clubs.map((c) => c.id),
    depth: args.clubs.map((c) => cpuDepth(c.roster, { dh: s.dh, rotation: s.rotation }, c.depth)),
    rotIdx: args.clubs.map(() => 0),
    schedule: makeSchedule(args.clubs.length, { games: s.games, seriesLength: s.seriesLength, offDayEvery: s.offDayEvery, seed }),
    next: 0,
    standings: args.clubs.map((c) => ({ club: c.id, w: 0, l: 0, t: 0, rs: 0, ra: 0, homeW: 0, homeL: 0, last: [] })),
    use: {}, bat: {}, pit: {}, games: [], log: [],
  };
}

const BAT_KEYS = ["PA", "AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "HBP", "SO", "SB", "CS", "SH", "SF", "GIDP", "ROE"] as const;
const PIT_KEYS = ["BF", "outs", "H", "2B", "3B", "HR", "BB", "HBP", "SO", "R", "ER", "pitches", "GS", "W", "L", "SV"] as const;

function addBat(t: Record<string, BatTotals>, l: BatLine, started: boolean) {
  const x = (t[l.id] ??= { G: 0, GS: 0, ...Object.fromEntries(BAT_KEYS.map((k) => [k, 0])) } as BatTotals);
  x.G++;
  if (started) x.GS++;
  for (const k of BAT_KEYS) x[k] += l[k];
}

function addPit(t: Record<string, PitTotals>, l: PitLine) {
  const x = (t[l.id] ??= { G: 0, ...Object.fromEntries(PIT_KEYS.map((k) => [k, 0])) } as PitTotals);
  x.G++;
  for (const k of PIT_KEYS) x[k] += l[k];
}

export interface SimOptions {
  clubs: SeasonClub[];
  context: LeagueContext;
  /** Days to play (default 1). */
  days?: number;
  config?: Parameters<typeof simulateGame>[0]["config"];
  /** Called with each game's full result (box score, play-by-play if asked). */
  onGame?: (g: GameSummary, r: GameResult) => void;
  recordPlayByPlay?: boolean;
  /** Keep season splits (D-130; default on). Benches turn them off for speed. */
  splits?: boolean;
}

export const isComplete = (st: SeasonState) => st.next >= st.schedule.length;

const NO_PLATOON = [0, 0, 0, 0, 0, 0, 0, 0];
const dayRules = (s: SeasonSettings): DayRules => ({ cap: s.usageCap, games: s.games, rotation: s.rotation, dh: s.dh, fatigue: s.fatigue, platoon: s.platoon, playoffs: s.playoffs });
const hurtOn = (st: SeasonState, day: number) => new Set(Object.entries(st.injured ?? {}).filter(([, x]) => x.until > day).map(([id]) => id));

/**
 * Who would start a club's next games, on these game days in order, if nothing
 * changes before then (D-199): the rule the games themselves are played by. A
 * start later in the list knows about the ones before it.
 */
export function probableStarters(st: SeasonState, club: Pick<SeasonClub, "id" | "roster" | "plan">, days: number[]): string[] {
  const ci = st.clubs.indexOf(club.id), cards = new Map(club.roster.map((c) => [c.id, c]));
  const use = { ...st.use };
  let rotIdx = st.rotIdx[ci]!;
  return days.map((day) => {
    const sp = pickStarter({ depth: st.depth[ci]!, cards, use, rotIdx, day, rules: dayRules(st.settings), plan: club.plan, out: hurtOn(st, day) });
    const was = use[sp.id] ?? newUse();
    use[sp.id] = { ...was, lastGs: day, outs: was.outs + (sp.outs ?? cards.get(sp.id)!.pit?.startOuts ?? 15), recent: [...was.recent, [day, 90]] };
    rotIdx = sp.rotIdx;
    return sp.id;
  });
}

/** Play the next `days` calendar days that have games. Mutates and returns the state. */
export function simDays(st: SeasonState, opts: SimOptions): SeasonState {
  const byId = new Map(opts.clubs.map((c) => [c.id, c]));
  const clubs = st.clubs.map((id) => {
    const c = byId.get(id);
    if (!c) throw new Error(`club ${id} missing from the call`);
    return c;
  });
  const cards = new Map<string, Card>();
  for (const c of clubs) for (const k of c.roster) cards.set(k.id, k);
  const s = st.settings;
  const rules = dayRules(s);
  // Platoon splits off (rules.platoon): hands make no difference in the games either (D-200).
  const config = s.platoon ? opts.config : { ...opts.config, platoon: NO_PLATOON };
  const played = st.standings.map((x) => x.w + x.l + x.t);

  for (let d = 0; d < (opts.days ?? 1) && !isComplete(st); d++) {
    const day = st.schedule[st.next]!.day;
    const today: ScheduledGame[] = [];
    while (!isComplete(st) && st.schedule[st.next]!.day === day) today.push(st.schedule[st.next++]!);
    for (const [i, g] of today.entries()) {
      const seed = `${st.seed}|d${day}|g${i}`;
      const out = hurtOn(st, day);
      const plan = (ci: number, oppSp: Card | undefined) => {
        const p = planDay({ out,
          depth: st.depth[ci]!, cards, use: st.use, rotIdx: st.rotIdx[ci]!, day, teamGames: played[ci]!, rules,
          vsHand: oppSp?.throws, orderStyle: clubs[ci]!.orderStyle as OrderStyle | undefined, seed: `${seed}|${ci}`, plan: clubs[ci]!.plan,
        });
        return p;
      };
      // Each side's starter is set first so the other side can set its lineup against his hand.
      const awayPre = plan(g.away, undefined);
      const homePre = plan(g.home, cards.get(awayPre.startingPitcher.id));
      const away = plan(g.away, cards.get(homePre.startingPitcher.id));
      const home = homePre;
      st.rotIdx[g.away] = away.rotIdx;
      st.rotIdx[g.home] = home.rotIdx;
      for (const n of away.notes) st.log.push([day, st.clubs[g.away]!, n]);
      for (const n of home.notes) st.log.push([day, st.clubs[g.home]!, n]);
      const team = (ci: number, p: typeof away) => ({
        id: st.clubs[ci]!, lineup: p.lineup, startingPitcher: p.startingPitcher, bullpen: p.bullpen, bench: p.bench,
        manager: clubs[ci]!.manager as Partial<ManagerSettings> | undefined, subOrders: clubs[ci]!.plan?.subs,
      });
      const r = simulateGame({
        away: team(g.away, away), home: team(g.home, home), park: clubs[g.home]!.park ?? null,
        context: st.calib ? { ...opts.context, calib: st.calib } : opts.context, rules: { dh: s.dh, extraInningsRunner: !!s.extraInningsRunner, threeBatterMin: !!s.threeBatterMin }, config, seed, recordPlayByPlay: opts.recordPlayByPlay, recordSplits: opts.splits !== false,
      });
      const started = [away, home].map((p) => new Set(p.lineup.filter((l) => l.pos !== 1).map((l) => l.player.id))) as [Set<string>, Set<string>];
      if (s.injuries) hurt(st, r, day, `${seed}|inj`, started, [st.clubs[g.away]!, st.clubs[g.home]!]);
      record(st, g, r, day, started, opts.splits !== false);
      played[g.away]!++;
      played[g.home]!++;
      const sum: GameSummary = {
        day, away: st.clubs[g.away]!, home: st.clubs[g.home]!, awayRuns: r.away.runs, homeRuns: r.home.runs, innings: r.innings,
        wp: r.winningPitcher, lp: r.losingPitcher, sv: r.savePitcher, seed,
        sp: [away.startingPitcher.id, home.startingPitcher.id], ls: [r.away.lineScore.filter(Number.isFinite), r.home.lineScore.filter(Number.isFinite)],
      };
      st.games.push(sum);
      opts.onGame?.(sum, r);
    }
  }
  return st;
}

/** After a game: who got hurt (D-113). Reads workloads before the game is recorded. */
function hurt(st: SeasonState, r: GameResult, day: number, seed: string, started: [Set<string>, Set<string>], clubs: [string, string]) {
  const rng = new Rng(seed);
  const R = INJURY_RATES;
  const add = (id: string, club: string, p: number, pitcher: boolean) => {
    const inj = rollInjury(rng, p, pitcher, day);
    if (!inj) return;
    (st.injured ??= {})[id] = inj;
    (st.injuries ??= []).push({ ...inj, id, club });
  };
  ([r.away, r.home] as const).forEach((box, side) => {
    const club = clubs[side]!;
    const pitchers = new Set(box.pitching.map((l) => l.id));
    for (const l of box.batting) {
      if (pitchers.has(l.id)) continue;
      const u = st.use[l.id];
      const start = started[side]!.has(l.id);
      // An everyday player deep into a run of starts (past his rest point) wears down.
      const worn = start && st.settings.fatigue && (u?.streak ?? 0) >= 18;
      add(l.id, club, (start ? R.hitterStart : R.hitterSub) * (worn ? R.overworked : 1), false);
    }
    for (const l of box.pitching) {
      const u = st.use[l.id];
      const short = l.GS > 0 && st.settings.fatigue && u && u.lastGs > -99 && day - u.lastGs < 5;
      const p = (R.pitcherBase + R.perPitch * l.pitches + R.perPitchPast110 * Math.max(0, l.pitches - 110)) * (short ? R.overworked : 1);
      add(l.id, club, p, true);
    }
  });
}

function record(st: SeasonState, g: ScheduledGame, r: GameResult, day: number, starters: [Set<string>, Set<string>], splits: boolean) {
  const sides: [number, typeof r.away, Set<string>][] = [[g.away, r.away, starters[0]], [g.home, r.home, starters[1]]];
  for (const [ci, box, started] of sides) {
    const opp = box === r.away ? r.home : r.away;
    const row = st.standings[ci]!;
    row.rs += box.runs;
    row.ra += opp.runs;
    const res = box.runs > opp.runs ? "W" : box.runs < opp.runs ? "L" : "T";
    if (res === "W") row.w++; else if (res === "L") row.l++; else row.t++;
    if (ci === g.home) { if (res === "W") row.homeW++; else if (res === "L") row.homeL++; }
    row.last = [...row.last, res].slice(-10);

    for (const l of box.batting) {
      addBat(st.bat, l, started.has(l.id));
      (st.use[l.id] ??= newUse()).pa += l.PA;
    }
    // Field streaks: starters extend theirs; everyone else on the depth chart rested today.
    const depth = st.depth[ci]!;
    for (const id of [...depth.lineup.map((x) => x.id), ...depth.bench]) {
      const u = (st.use[id] ??= newUse());
      if (started.has(id)) {
        // An off day since the last start counts as rest.
        const gap = day - u.lastStart;
        u.streak = gap > 1 ? Math.max(0, u.streak - 4 * (gap - 1)) + 1 : u.streak + 1;
        u.starts++;
        u.lastStart = day;
      } else u.streak = 0;
    }
    for (const l of box.pitching) {
      addPit(st.pit, l);
      const u = (st.use[l.id] ??= newUse());
      u.outs += l.outs;
      if (l.GS) { u.gs++; u.lastGs = day; }
      u.recent = [...u.recent, [day, l.pitches] as [number, number]].slice(-4);
    }
    if (splits) addSplits((st.splits ??= {}), { bat: box.batting, pit: box.pitching }, ci === g.home, day);
  }
}

export type TableRow = Standing & { pct: number; gb: number };

/** Wins and losses in the games these clubs played each other, by club. */
export function between(st: Pick<SeasonState, "games">, clubs: string[]): Map<string, { w: number; l: number }> {
  const own = new Map(clubs.map((id) => [id, { w: 0, l: 0 }]));
  for (const g of st.games) {
    const a = own.get(g.away), h = own.get(g.home);
    if (!a || !h || g.awayRuns === g.homeRuns) continue;
    (g.awayRuns > g.homeRuns ? a : h).w++;
    (g.awayRuns > g.homeRuns ? h : a).l++;
  }
  return own;
}

const byPct = <T,>(rows: T[], pct: (r: T) => number): T[][] => {
  const at = new Map<number, T[]>();
  for (const r of rows) { const p = pct(r), g = at.get(p); if (g) g.push(r); else at.set(p, [r]); }
  return [...at].sort((a, b) => b[0] - a[0]).map(([, g]) => g);
};

/**
 * Clubs with the same record, best first (D-200): the better record in the
 * games between them, then among whoever is still level, then run difference.
 */
function untie(st: SeasonState, level: TableRow[]): TableRow[] {
  if (level.length < 2) return level;
  const diff = [...level].sort((a, b) => (b.rs - b.ra) - (a.rs - a.ra));
  if (st.settings.ties !== "headToHead") return diff;
  const own = between(st, level.map((r) => r.club));
  const groups = byPct(diff, (r) => { const x = own.get(r.club)!; return x.w + x.l ? x.w / (x.w + x.l) : 0.5; });
  return groups.length === 1 ? diff : groups.flatMap((g) => untie(st, g));
}

/**
 * Standings sorted by winning percentage, with games behind the leader. With
 * `among`, only those clubs, so a tie in a division is settled by the
 * division's own games.
 */
export function table(st: SeasonState, among?: (club: string) => boolean): TableRow[] {
  const rows = st.standings.filter((r) => !among || among(r.club)).map((r) => ({ ...r, pct: r.w + r.l ? r.w / (r.w + r.l) : 0, gb: 0 }));
  const sorted = byPct(rows, (r) => r.pct).flatMap((g) => untie(st, g));
  const lead = sorted[0];
  return lead ? sorted.map((r) => ({ ...r, gb: ((lead.w - r.w) + (r.l - lead.l)) / 2 })) : [];
}

/** Play a whole season (tests, the balance harness, a solo league). */
/**
 * The league's scoring calibration (D-158). Plays a preseason of `days` game
 * days on a copy of a fresh season (its own seed, no injuries, no splits),
 * reads the league's per-PA outcome rates from the box scores and sets one
 * multiplier per outcome so the league's rates meet its environment's; a
 * second round measures with the first round's multipliers in place. Each
 * multiplier is kept within 0.5 to 2. Deterministic: the same clubs and seed
 * give the same calibration on any device.
 */
export function calibrate(st: SeasonState, opts: { clubs: SeasonClub[]; context: LeagueContext; days?: number; rounds?: number }): number[] {
  const env = opts.context.rates;
  let calib = env.map(() => 1);
  for (let round = 0; round < (opts.rounds ?? 2); round++) {
    const t: SeasonState = structuredClone(st);
    t.seed = `${st.seed}|calib${round}`;
    t.settings = { ...t.settings, injuries: false };
    t.calib = calib;
    simDays(t, { clubs: opts.clubs, context: opts.context, days: opts.days ?? 30, splits: false });
    const T = Object.values(t.bat).reduce((a, b) => { for (const k of ["PA", "SO", "BB", "HBP", "H", "2B", "3B", "HR", "SH"] as const) a[k] += b[k]; return a; }, { PA: 0, SO: 0, BB: 0, HBP: 0, H: 0, "2B": 0, "3B": 0, HR: 0, SH: 0 });
    if (T.PA < 1000) return calib;
    // An environment's rates leave sacrifice bunts out (D-201): counted in, they made every hit look scarcer than it was.
    const one = T.H - T["2B"] - T["3B"] - T.HR, pa = T.PA - T.SH;
    const obs = [T.SO, T.BB, T.HBP, one, T["2B"], T["3B"], T.HR].map((x) => x / pa);
    obs.push(1 - obs.reduce((a, b) => a + b, 0));
    calib = calib.map((c, i) => (env[i]! > 0 && obs[i]! > 0 ? Math.min(2, Math.max(0.5, (c * env[i]!) / obs[i]!)) : c));
  }
  return calib.map((c) => Math.round(c * 1e4) / 1e4);
}

export function runSeason(args: { clubs: SeasonClub[]; settings: SeasonSettings; seed: string | number; context: LeagueContext; config?: SimOptions["config"] }): SeasonState {
  const st = createSeason(args);
  return simDays(st, { clubs: args.clubs, context: args.context, days: Infinity, config: args.config });
}
