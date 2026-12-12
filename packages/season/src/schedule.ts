/**
 * Schedule: every club plays `games` games in series, as evenly as the numbers
 * allow (each pair meets about equally often, home and away alternate), one
 * game per club per day, with a league-wide off day after every second series
 * so starters and relievers get the rest a real calendar gives them.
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

export function makeSchedule(clubs: number, opts: ScheduleOptions): ScheduledGame[] {
  if (clubs < 2) throw new Error("a schedule needs at least 2 clubs");
  const len = Math.max(1, opts.seriesLength ?? 3);
  const offEvery = opts.offDayEvery ?? 2;
  const rng = new Rng(`schedule|${opts.seed ?? 0}`);
  const base = rounds(clubs);
  const played = new Array<number>(clubs).fill(0);
  const homeCount = new Array<number>(clubs).fill(0);
  const out: ScheduledGame[] = [];
  let day = 0;
  let series = 0;
  let cycle = 0;
  while (Math.min(...played) < opts.games) {
    const order = base.map((_, i) => i);
    // Shuffle the round order each cycle so the calendar does not repeat exactly.
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    for (const r of order) {
      if (Math.min(...played) >= opts.games) break;
      const pairs = base[r]!.map(([a, b]) => {
        // Alternate home field by cycle; then balance clubs that drifted.
        let [away, home] = cycle % 2 ? [b, a] : [a, b];
        if (homeCount[home]! - homeCount[away]! > 1) [away, home] = [home, away];
        return [away, home] as const;
      });
      for (let g = 0; g < len; g++) {
        let any = false;
        for (const [away, home] of pairs) {
          if (played[away]! >= opts.games || played[home]! >= opts.games) continue;
          out.push({ day, away, home });
          played[away]!++;
          played[home]!++;
          homeCount[home]!++;
          any = true;
        }
        if (any) day++;
      }
      series++;
      if (offEvery > 0 && series % offEvery === 0) day++;
    }
    cycle++;
  }
  return out;
}
