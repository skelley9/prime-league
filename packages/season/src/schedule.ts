/**
 * Schedule: every club plays `games` games in series, as evenly as the numbers
 * allow (each pair meets about equally often and takes turns hosting), one
 * game per club per day, with a league-wide off day after every second series
 * so starters and relievers get the rest a real calendar gives them. An odd
 * number of clubs can't all play an odd number of games: one plays one fewer.
 */
import { Rng } from "@prime/engine";

export interface ScheduledGame {
  day: number;
  away: number;
  home: number;
}

export interface ScheduleOptions {
  games: number;
  seriesLength?: number;
  /** A league-wide off day after this many series (0 = none). */
  offDayEvery?: number;
  seed?: string | number;
}

/** Circle-method rounds: each round pairs every club once (one sits out when the count is odd). */
function rounds(n: number): [number, number][][] {
  const ids = Array.from({ length: n % 2 ? n + 1 : n }, (_, i) => i);
  const m = ids.length;
  const out: [number, number][][] = [];
  for (let r = 0; r < m - 1; r++) {
    const pairs: [number, number][] = [];
    for (let i = 0; i < m / 2; i++) {
      const a = ids[i]!, b = ids[m - 1 - i]!;
      if (a < n && b < n) pairs.push(r % 2 ? [a, b] : [b, a]);
    }
    out.push(pairs);
    ids.splice(1, 0, ids.pop()!);
  }
  return out;
}

/**
 * Who hosts one more series than the other, for the pairs that meet an odd number of times: walking the pairs in
 * closed loops, each club hosts as many of them as it travels for, or one off when it has an odd number.
 */
function extraHosts(clubs: number, odd: [number, number][]): Map<number, number> {
  const near = Array.from({ length: clubs + 1 }, () => new Set<number>());
  const link = (a: number, b: number) => { near[a]!.add(b); near[b]!.add(a); };
  for (const [a, b] of odd) link(a, b);
  for (let c = 0; c < clubs; c++) if (near[c]!.size % 2) link(c, clubs);
  const host = new Map<number, number>();
  for (let from = 0; from <= clubs; from++) for (let at = from; near[at]!.size; ) {
    const to: number = near[at]!.values().next().value!;
    near[at]!.delete(to);
    near[to]!.delete(at);
    host.set(Math.min(at, to) * clubs + Math.max(at, to), to);
    at = to;
  }
  return host;
}

export function makeSchedule(clubs: number, opts: ScheduleOptions): ScheduledGame[] {
  if (clubs < 2) throw new Error("a schedule needs at least 2 clubs");
  const len = Math.max(1, opts.seriesLength ?? 3);
  const offEvery = opts.offDayEvery ?? 2;
  const rng = new Rng(`schedule|${opts.seed ?? 0}`);
  const base = rounds(clubs);
  const played = new Array<number>(clubs).fill(0);
  const series: { a: number; b: number; days: number[] }[] = [];
  let day = 0;
  let count = 0;
  while (Math.min(...played) < opts.games) {
    const before = series.length, order = base.map((_, i) => i);
    // Shuffle the round order each cycle so the calendar does not repeat exactly.
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    for (const r of order) {
      if (Math.min(...played) >= opts.games) break;
      const set = base[r]!.map(([a, b]) => ({ a, b, days: [] as number[] }));
      for (let g = 0; g < len; g++) {
        const on = set.filter((x) => played[x.a]! < opts.games && played[x.b]! < opts.games);
        for (const x of on) { x.days.push(day); played[x.a]!++; played[x.b]!++; }
        if (on.length) day++;
      }
      series.push(...set.filter((x) => x.days.length));
      count++;
      if (offEvery > 0 && count % offEvery === 0) day++;
    }
    // An odd number of clubs can leave one with games to play and nobody left to play them.
    if (series.length === before) break;
  }

  // Home field (D-199). Two clubs split the series they play; an odd one goes where every club's home games come out even.
  const pairs = new Map<number, number[]>(), mine: number[][] = Array.from({ length: clubs }, () => []);
  series.forEach(({ a, b }, i) => {
    const k = Math.min(a, b) * clubs + Math.max(a, b), all = pairs.get(k);
    if (all) all.push(i); else pairs.set(k, [i]);
    mine[a]!.push(i);
    mine[b]!.push(i);
  });
  const extra = extraHosts(clubs, [...pairs].filter(([, all]) => all.length % 2).map(([k]) => [Math.floor(k / clubs), k % clubs]));
  const host = new Array<number>(series.length).fill(0);
  for (const [k, all] of pairs) {
    const a = Math.floor(k / clubs), b = k % clubs, first = extra.get(k) ?? a;
    all.forEach((i, n) => { host[i] = n % 2 ? a + b - first : first; });
  }
  // Which of their series each one hosts is then dealt so nobody is home, or away, for long: 1 for a stand's first series, 2 for its second and so on.
  const strain = (c: number) => { let sum = 0, run = 0, was = false; for (const i of mine[c]!) { const at = host[i] === c; run = at === was ? run + 1 : 1; sum += run; was = at; } return sum; };
  for (let better = true; better; ) {
    better = false;
    for (const all of pairs.values()) for (let p = 0; p < all.length; p++) for (let q = p + 1; q < all.length; q++) {
      const i = all[p]!, j = all[q]!, { a, b } = series[i]!;
      if (host[i] === host[j]) continue;
      const before = strain(a) + strain(b);
      [host[i], host[j]] = [host[j]!, host[i]!];
      if (strain(a) + strain(b) < before) better = true; else [host[i], host[j]] = [host[j]!, host[i]!];
    }
  }
  const out: ScheduledGame[] = series.flatMap(({ a, b, days }, i) => days.map((d) => ({ day: d, away: a + b - host[i]!, home: host[i]! })));
  out.sort((x, y) => x.day - y.day);

  // The club with nobody left to play: two others give up a late game with each other and each plays it instead, one
  // away and one at home, as the lost game was.
  const short = played.findIndex((p) => p < opts.games);
  for (; short >= 0 && opts.games - played[short]! > 1; day += 2) {
    let i = out.length - 1;
    while (out[i]!.away === short || out[i]!.home === short) i--;
    const [g] = out.splice(i, 1);
    out.push({ day, away: g!.away, home: short }, { day: day + 1, away: short, home: g!.home });
    played[short]! += 2;
  }
  return out;
}
