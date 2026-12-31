import { describe, expect, it } from "vitest";
import type { Card, Pos } from "@prime/draft";
import { SPLIT_KEYS, type LeagueContext } from "@prime/engine";
import { addSplits, BAT_SPLIT_KEYS, clubRecords, PIT_SPLIT_KEYS, monthOf, cardIdOf, clubCards, createSeason, hitterAvailability, makeSchedule, paBudget, pitcherAvailability, probableStarters, runSeason, simDays, table, type SeasonClub, type SeasonSettings, type SeasonState } from "../src/index.js";

const BASE = [0.23, 0.085, 0.011, 0.14, 0.045, 0.005, 0.035, 0.449];
const CTX: LeagueContext = {
  rates: BASE, pitRates: BASE, roePerBipOut: 0.012, wpPbBkPerPA: 0.008, sbPerPA: 0.012, gidpPerPA: 0.02,
  startOuts: 16, reliefOutsPerApp: 3.3, bfPerOut: 1.42,
};

/** Rates nudged by `edge` (positive = better) on walks, homers and strikeouts. */
const tilt = (edge: number, bat: boolean) => {
  const r = [...BASE];
  const s = bat ? 1 : -1;
  r[0] = BASE[0]! * (1 - s * edge);
  r[1] = BASE[1]! * (1 + s * edge);
  r[6] = BASE[6]! * (1 + s * edge);
  r[7] = 1 - r.slice(0, 7).reduce((a, b) => a + b, 0);
  return r;
};

let n = 0;
function hitter(pos: Pos, opts: { edge?: number; pa?: number; bats?: "L" | "R" } = {}): Card {
  const id = `h${n++}`;
  return {
    id, person: id, year: 2000, name: id, bats: opts.bats ?? "R", throws: "R", pos, lg: "AL", war: 2 + 10 * (opts.edge ?? 0),
    batWar: 2 + 10 * (opts.edge ?? 0), salary: 5, twoWay: false, g162: 150, stints: [["XXX", "AL", 150]], posG: { [pos]: 140 },
    pa: opts.pa ?? 620, bat: { rates: tilt(opts.edge ?? 0, true), base: BASE, speed: 0, sbAtt: 0.05, sbSucc: 0.7, ratings: {} },
  };
}
function pitcher(role: "SP" | "RP", opts: { edge?: number; ip?: number } = {}): Card {
  const id = `p${n++}`;
  const sp = role === "SP";
  return {
    id, person: id, year: 2000, name: id, bats: "R", throws: "R", pos: "P", lg: "AL", war: 2 + 10 * (opts.edge ?? 0), pitWar: 2 + 10 * (opts.edge ?? 0),
    salary: 5, twoWay: false, g162: 32, stints: [["XXX", "AL", 162]], posG: { P: sp ? 32 : 65 }, ip: opts.ip ?? (sp ? 190 : 65),
    pline: { g: sp ? 32 : 65, gs: sp ? 32 : 0 },
    pit: { rates: tilt(opts.edge ?? 0, false), base: BASE, startOuts: sp ? 17 : undefined, reliefOuts: sp ? undefined : 3.5, bfPerOut: 1.42, ratings: {} },
  };
}
const FIELD: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
function club(id: string, extra: Card[] = [], edge = 0): SeasonClub {
  const lineup = [...FIELD.map((p) => hitter(p, { edge })), hitter("1B", { edge })];
  const bench = [hitter("C"), hitter("SS"), hitter("CF"), hitter("1B")];
  const staff = [...Array.from({ length: 5 }, () => pitcher("SP", { edge })), ...Array.from({ length: 8 }, () => pitcher("RP", { edge }))];
  return { id, name: id, roster: [...lineup, ...bench, ...staff, ...extra] };
}
const SETTINGS: SeasonSettings = { games: 60, seriesLength: 3, dh: true, usageCap: 1.1, fatigue: true, platoon: true, rotation: 5 };

describe("schedule", () => {
  it("every club plays its games, one a day, home and away balanced", () => {
    for (const clubs of [4, 7, 12]) {
      const s = makeSchedule(clubs, { games: 60, seriesLength: 3, seed: 1 });
      const g = new Array(clubs).fill(0), h = new Array(clubs).fill(0);
      const perDay = new Map<number, Set<number>>();
      for (const x of s) {
        g[x.away]++; g[x.home]++; h[x.home]++;
        const d = perDay.get(x.day) ?? new Set();
        expect(d.has(x.away) || d.has(x.home)).toBe(false);
        d.add(x.away).add(x.home);
        perDay.set(x.day, d);
      }
      expect(g.every((v) => v === 60), `${clubs}: ${g}`).toBe(true);
      expect(Math.max(...h) - Math.min(...h), `${clubs}: ${h}`).toBeLessThanOrEqual(8);
    }
  });

  it("finishes for any number of clubs and games, one club a game short when it can't come out even (D-199)", () => {
    for (let clubs = 2; clubs <= 15; clubs++) for (const games of [1, 20, 32, 40, 44, 68, 81, 100, 154, 162]) for (const seriesLength of [1, 2, 3, 4]) {
      const s = makeSchedule(clubs, { games, seriesLength, seed: clubs * games }), what = `${clubs} clubs, ${games} games, series of ${seriesLength}`;
      const n = new Array(clubs).fill(0), h = new Array(clubs).fill(0), pair = new Map<string, number>();
      const busy = new Set<number>();
      let last = 0, wrong = 0;
      for (const x of s) {
        for (const c of [x.away, x.home]) { const k = x.day * 100 + c; if (busy.has(k)) wrong++; busy.add(k); n[c]++; }
        h[x.home]++;
        const k = [x.home, x.away].sort().join("|");
        pair.set(k, (pair.get(k) ?? 0) + (x.home < x.away ? 1 : -1));
        if (x.day < last) wrong++;
        last = x.day;
      }
      expect(wrong, `${what}: a club twice in a day, or days out of order`).toBe(0);
      expect(n.reduce((a, b) => a + b, 0), `${what}: ${n}`).toBe(clubs * games - ((clubs * games) % 2));
      expect(Math.min(...n), `${what}: ${n}`).toBeGreaterThanOrEqual(games - 1);
      expect(Math.max(...n)).toBe(games);
      // As many at home as away, give or take a series (more when the last ones are cut short); and any two clubs share the hosting.
      for (let c = 0; c < clubs; c++) expect(Math.abs(2 * h[c] - n[c]), `${what}: club ${c} at home ${h[c]} of ${n[c]}`).toBeLessThanOrEqual(games % seriesLength ? 3 * seriesLength : seriesLength);
      for (const [k, d] of pair) expect(Math.abs(d), `${what}: ${k}`).toBeLessThanOrEqual(2 * seriesLength);
    }
    for (const clubs of [4, 5, 7, 8, 10, 12, 16]) {
      const h = new Array(clubs).fill(0);
      for (const x of makeSchedule(clubs, { games: 162, seriesLength: 3, seed: "even" })) h[x.home]++;
      expect(h, `${clubs} clubs`).toEqual(new Array(clubs).fill(81));
    }
  });
});

describe("playing time", () => {
  it("budgets scale the real season to the schedule and the cap", () => {
    const c = hitter("SS", { pa: 30 });
    expect(paBudget(c, { cap: 1.1, games: 162 })).toBeCloseTo(1.1 * 30 * (150 / 150), 5);
    expect(paBudget(c, { cap: 0, games: 162 })).toBe(Infinity);
    expect(hitterAvailability(c, { cap: 1.1, games: 162 })).toBeLessThan(0.05);
    expect(hitterAvailability(hitter("SS", { pa: 700 }), { cap: 1.1, games: 162 })).toBe(1);
    expect(pitcherAvailability(pitcher("SP", { ip: 60 }), { cap: 1, games: 162, rotation: 5 }, true)).toBeLessThan(0.5);
  });

  it("a 30-PA hot streak plays about his budget; with no cap he plays every day", () => {
    const star = hitter("SS", { edge: 0.4, pa: 30 });
    const mk = () => [club("A", [star]), club("B"), club("C"), club("D")];
    // Make the star the club's shortstop in its depth chart.
    const capped = runSeason({ clubs: mk().map((c) => (c.id === "A" ? { ...c, depth: { lineup: depthWith(c, star) } } : c)), settings: SETTINGS, seed: 3, context: CTX });
    const budget = paBudget(star, { cap: 1.1, games: 60 });
    expect(capped.bat[star.id]?.PA ?? 0).toBeLessThanOrEqual(budget + 6);
    const free = runSeason({ clubs: mk().map((c) => (c.id === "A" ? { ...c, depth: { lineup: depthWith(c, star) } } : c)), settings: { ...SETTINGS, usageCap: 0, fatigue: false }, seed: 3, context: CTX });
    expect(free.bat[star.id]!.GS).toBe(60);
  });
});

function depthWith(c: SeasonClub, star: Card) {
  const field = c.roster.filter((x) => x.bat && x.pos !== "P").slice(0, 9);
  return field.map((x, i) => (i === 4 ? { id: star.id, pos: "SS" as Pos } : { id: x.id, pos: (i === 8 ? "DH" : FIELD[i]) as Pos }));
}

describe("fatigue", () => {
  const clubs = [club("A"), club("B"), club("C"), club("D"), club("E"), club("F")];
  const gs = new Map<string, number[]>();
  const relief = new Map<string, number[]>();
  const st = createSeason({ clubs, settings: SETTINGS, seed: 9 });
  simDays(st, {
    clubs, context: CTX, days: Infinity,
    onGame: (g, r) => {
      for (const box of [r.away, r.home]) for (const l of box.pitching) {
        const m = l.GS ? gs : relief;
        m.set(l.id, [...(m.get(l.id) ?? []), g.day]);
      }
    },
  });

  it("starters get four days of rest unless no one else is rested", () => {
    let short = 0, total = 0;
    for (const days of gs.values()) for (let i = 1; i < days.length; i++) { total++; if (days[i]! - days[i - 1]! < 5) short++; }
    expect(total).toBeGreaterThan(100);
    expect(short / total).toBeLessThan(0.05);
  });

  it("no reliever pitches three days in a row", () => {
    for (const days of relief.values()) {
      const set = new Set(days);
      for (const d of days) expect(set.has(d - 1) && set.has(d - 2), `${days}`).toBe(false);
    }
  });

  it("catchers rest; with fatigue off they never do", () => {
    const catcher = st.depth[0]!.lineup.find((l) => l.pos === "C")!.id;
    expect(st.bat[catcher]!.GS).toBeLessThan(57);
    expect(st.bat[catcher]!.GS).toBeGreaterThan(40);
    const off = runSeason({ clubs, settings: { ...SETTINGS, fatigue: false, usageCap: 0 }, seed: 9, context: CTX });
    expect(off.bat[catcher]!.GS).toBe(60);
  });

  it("standings add up and scoring is in a real range", () => {
    const t = table(st);
    expect(t.reduce((s, r) => s + r.w, 0)).toBe(t.reduce((s, r) => s + r.l, 0));
    const rpg = t.reduce((s, r) => s + r.rs, 0) / (st.games.length * 2);
    expect(rpg).toBeGreaterThan(3);
    expect(rpg).toBeLessThan(6.5);
  });
});

describe("state", () => {
  it("a season stored as JSON and resumed plays out exactly like one run straight through", () => {
    const clubs = [club("A"), club("B"), club("C"), club("D")];
    const straight = runSeason({ clubs, settings: SETTINGS, seed: 5, context: CTX });
    let st = createSeason({ clubs, settings: SETTINGS, seed: 5 });
    st = simDays(st, { clubs, context: CTX, days: 17 });
    st = JSON.parse(JSON.stringify(st));
    st = simDays(st, { clubs, context: CTX, days: Infinity });
    expect(st.standings).toEqual(straight.standings);
    expect(st.games.length).toBe(straight.games.length);
  });

  it("rival clubs can hold the same card (D-096): each copy keeps its own stats and rest", () => {
    const a = club("A"), b = club("B");
    const shared = { ...b, roster: a.roster };
    expect(() => createSeason({ clubs: [a, shared], settings: SETTINGS, seed: 1 })).toThrow(/own copy/);
    const st = runSeason({ clubs: [{ ...a, roster: clubCards("A", a.roster) }, { ...shared, roster: clubCards("B", a.roster) }], settings: SETTINGS, seed: 4, context: CTX });
    const star = a.roster[0]!;
    const mine = st.bat[`${star.id}@A`]!, theirs = st.bat[`${star.id}@B`]!;
    expect(mine.G).toBeGreaterThan(40);
    expect(theirs.G).toBeGreaterThan(40);
    expect(mine.PA + theirs.PA).toBeGreaterThan(mine.PA);
    expect(st.bat[star.id]).toBeUndefined();
    expect(cardIdOf(`${star.id}@B`)).toBe(star.id);
    // Neither copy's playing time counts against the other: each stays near a full season.
    expect(Math.abs(mine.PA - theirs.PA)).toBeLessThan(0.25 * mine.PA);
  });

  it("better clubs outscore their opponents more", () => {
    const clubs = [club("Good", [], 0.15), club("B"), club("C"), club("D"), club("Bad", [], -0.15), club("F")];
    const st = runSeason({ clubs, settings: { ...SETTINGS, games: 90 }, seed: 11, context: CTX });
    const byRd = [...st.standings].sort((a, b) => (b.rs - b.ra) - (a.rs - a.ra));
    expect(byRd[0]!.club).toBe("Good");
    expect(byRd[byRd.length - 1]!.club).toBe("Bad");
    expect(table(st)[0]!.club).toBe("Good");
  });
});

describe("the manager's plan (D-105)", () => {
  it("plays a hand-set platoon, batting order, and rest plan; the bench pinch-hits", () => {
    const a = club("A"), b = club("B");
    // Make the other club's rotation all lefties on even slots so both platoon sides play.
    b.roster.filter((c) => c.pos === "P").forEach((c, i) => { c.throws = i % 2 ? "L" : "R"; });
    const st0 = createSeason({ clubs: [a, b], settings: { ...SETTINGS, games: 40, usageCap: 0 }, seed: "plan" });
    const d = st0.depth[0]!;
    const firstBase = d.lineup.find((l) => l.pos === "1B")!.id;
    const other = d.bench.find((id) => a.roster.find((c) => c.id === id)!.pos === "1B")!;
    const order = [...d.lineup.map((l) => l.id)].reverse();
    const catcher = d.lineup.find((l) => l.pos === "C")!.id;
    a.plan = { platoons: [{ pos: "1B", vsR: firstBase, vsL: other }], orderR: order, orderL: order, restAfter: { [catcher]: 0 } };
    const st = simDays(createSeason({ clubs: [a, b], settings: { ...SETTINGS, games: 40, usageCap: 0 }, seed: "plan" }), { clubs: [a, b], context: CTX, days: Infinity, onGame: (g, r) => {
      const box = g.away === "A" ? r.away : g.home === "A" ? r.home : null;
      if (!box) return;
      const starters = box.batting.filter((l) => !l.sub && l.slot !== undefined).sort((x, y) => x.slot! - y.slot!).map((l) => l.id);
      // Hand-set order: the starters appear in the plan's order (the fill-in takes his man's spot).
      const want = order.filter((id) => starters.includes(id));
      expect(starters.filter((id) => want.includes(id))).toEqual(want);
    } });
    // The platoon split the first-base starts between the two.
    expect(st.bat[firstBase]!.GS).toBeGreaterThan(8);
    expect(st.bat[other]!.GS).toBeGreaterThan(8);
    // A catcher set to never rest starts every game, and wears down (the log says so).
    expect(st.bat[catcher]!.GS).toBe(40);
    expect(st.log.some(([, c, n]) => c === "A" && n.includes("worn down"))).toBe(true);
    // The bench comes off it: somebody pinch-hit or pinch-ran.
    const benchPA = d.bench.reduce((t, id) => t + (st.bat[id]?.PA ?? 0), 0);
    expect(benchPA).toBeGreaterThan(0);
  });
});

describe("injuries (D-113)", () => {
  const mk = () => ["A", "B", "C", "D"].map((id) => ({ ...club(id), roster: clubCards(id, club(id).roster) }));
  it("off by default: nobody gets hurt and the season plays exactly as before", () => {
    const clubs = mk();
    const a = runSeason({ clubs, settings: SETTINGS, seed: 21, context: CTX });
    const b = runSeason({ clubs, settings: { ...SETTINGS, injuries: false }, seed: 21, context: CTX });
    expect(a.injuries).toBeUndefined();
    expect(JSON.stringify(b.standings)).toBe(JSON.stringify(a.standings));
  });
  it("on: players get hurt, sit out while hurt, and the same seed hurts the same players", () => {
    const clubs = mk();
    const s = { ...SETTINGS, games: 120, injuries: true };
    const st = runSeason({ clubs, settings: s, seed: 22, context: CTX });
    const again = runSeason({ clubs, settings: s, seed: 22, context: CTX });
    expect((st.injuries ?? []).length).toBeGreaterThan(0);
    expect(JSON.stringify(again.injuries)).toBe(JSON.stringify(st.injuries));
    // Replay day by day: an injured player never appears in a game before he's back, unless
    // nobody healthy is left to play his position, and then the manager's log says so.
    let day = createSeason({ clubs, settings: s, seed: 22 });
    const seen: string[] = [];
    while (day.next < day.schedule.length) {
      const before = structuredClone(day.injured ?? {});
      const d = day.schedule[day.next]!.day;
      day = simDays(day, { clubs, context: CTX, days: 1, onGame: (_g, r) => { for (const l of [...r.away.batting, ...r.home.batting, ...r.away.pitching, ...r.home.pitching]) if ((before[l.id]?.until ?? -1) > d) seen.push(`${l.id}|${d}`); } });
    }
    const unexplained = seen.filter((x) => { const [id, d] = x.split("|"); return !day.log.some(([dd, , n]) => dd === Number(d) && n.startsWith(`${cardIdOf(id!)} plays hurt`)); });
    expect(unexplained).toEqual([]);
    expect(seen.length).toBeLessThan(5);
  });
});

describe("probable starters (D-199)", () => {
  it("names the pitchers who start: the next game's always, and nearly always two games further on", () => {
    // Thin staffs, a manager who skips the fifth starter, one who starts them on short rest, and injuries: all the ways a turn is missed.
    const staff = (id: string, ips: number[], plan?: SeasonClub["plan"]): SeasonClub => {
      const c = club(id);
      return { ...c, plan, roster: clubCards(id, [...c.roster.filter((k) => k.pos !== "P" || !k.pline?.gs), ...ips.map((ip) => pitcher("SP", { ip }))]) };
    };
    const clubs = [staff("A", [200, 190, 180, 170, 160]), staff("B", [230, 60, 45, 30, 20]), staff("C", [90, 80, 70, 60, 50], { skipFifth: true }), staff("D", [200, 190, 180, 170, 160], { skipFifth: true, starterRest: 3 })];
    let st = createSeason({ clubs, settings: { ...SETTINGS, games: 120, offDayEvery: 4, injuries: true }, seed: 31 });
    let next = 0, odd = 0, ahead = 0, right = 0;
    while (st.next < st.schedule.length) {
      const mine = (id: string) => st.schedule.slice(st.next).filter((g) => st.clubs[g.away] === id || st.clubs[g.home] === id).slice(0, 3).map((g) => g.day);
      const calls = new Map(clubs.map((c) => [c.id, probableStarters(st, c, mine(c.id))])), days = new Map(clubs.map((c) => [c.id, mine(c.id)]));
      const before = JSON.stringify(st), hurt = st.injuries?.length ?? 0, from = st.games.length;
      for (const c of clubs) probableStarters(st, c, mine(c.id));
      expect(JSON.stringify(st), "asking changes nothing").toBe(before);
      const one = simDays(structuredClone(st), { clubs, context: CTX, days: 1 });
      for (const g of one.games.slice(from)) for (const [k, id] of [g.away, g.home].entries()) {
        if (days.get(id)![0] !== g.day) continue;
        next++;
        expect(g.sp![k], `${id}, day ${g.day}`).toBe(calls.get(id)![0]);
        if (!st.depth[st.clubs.indexOf(id)]!.rotation.includes(g.sp![k]!)) odd++;
      }
      // The third game down the road, every other day. Who relieves in between can't be known, so a spot start may differ.
      if (st.next % 4 === 0) {
        const three = simDays(structuredClone(st), { clubs, context: CTX, days: 4 });
        if ((three.injuries?.length ?? 0) === hurt) for (const g of three.games.slice(from)) for (const [k, id] of [g.away, g.home].entries()) if (days.get(id)![2] === g.day) { ahead++; if (g.sp![k] === calls.get(id)![2]) right++; }
      }
      st = one;
    }
    expect(next).toBeGreaterThan(400);
    expect(odd, "relievers pressed into a start").toBeGreaterThan(20);
    expect(ahead).toBeGreaterThan(40);
    expect(right / ahead, `${right} of ${ahead}`).toBeGreaterThan(0.9);
  });
});

describe("starters in the playoffs (D-200)", () => {
  /** Seven games on a best-of-seven's days (a day to travel after the second and the fifth): who starts for each side, as places in the rotation. */
  const series = (set: Partial<SeasonSettings> = {}, plan?: SeasonClub["plan"]) => {
    const clubs = [club("A"), { ...club("B"), plan }];
    const st = createSeason({ clubs, settings: { ...SETTINGS, usageCap: 0, playoffs: true, ...set }, seed: 5 });
    // Mid-turn when the season ended, and nobody has had a day off for weeks.
    st.rotIdx = [3, 3];
    for (const c of clubs) for (const k of c.roster) st.use[k.id] = { pa: 600, outs: 500, starts: 150, gs: 30, lastStart: 99, streak: 40, lastGs: -99, recent: [] };
    st.schedule = [100, 101, 103, 104, 105, 107, 108].map((day, g) => ({ day, away: [2, 3, 4].includes(g) ? 0 : 1, home: [2, 3, 4].includes(g) ? 1 : 0 }));
    const nines: Set<string>[] = [];
    simDays(st, { clubs, context: CTX, days: 7, onGame: (g, r) => { nines.push(new Set((g.home === "A" ? r.home : r.away).batting.map((b) => b.id))); } });
    const turns = (id: string) => st.games.map((g) => st.depth[st.clubs.indexOf(id)]!.rotation.indexOf(g.sp![g.home === id ? 1 : 0]!) + 1);
    return { st, turns, nines };
  };

  it("the ace opens, and the best rested man starts each game after that", () => {
    const { turns, st } = series();
    expect(turns("A")).toEqual([1, 2, 3, 4, 1, 2, 3]);
    expect(st.log.filter(([, , n]) => /starts on|starts tired|spot start/.test(n))).toEqual([]);
  });

  it("men brought back on three days' rest go shorter, and say so", () => {
    const { turns, st } = series({}, { starterRest: 3 });
    expect(turns("B")).toEqual([1, 2, 3, 1, 2, 3, 1]);
    expect(turns("A")).toEqual([1, 2, 3, 4, 1, 2, 3]);
    expect(st.log.filter(([, c, n]) => c === "B" && n.endsWith("starts on 3 days' rest"))).toHaveLength(4);
  });

  it("keeps the turns where nobody tires, and in the regular season", () => {
    expect(series({ fatigue: false }).turns("A")).toEqual([4, 5, 1, 2, 3, 4, 5]);
    expect(series({ playoffs: undefined }).turns("A")).toEqual([4, 5, 1, 2, 3, 4, 5]);
  });

  it("rests no regular: the same nine play every game", () => {
    const { st, nines } = series();
    for (const l of st.depth[0]!.lineup) expect(nines.filter((x) => x.has(l.id)), l.pos).toHaveLength(7);
    expect(st.log.filter(([, , n]) => / rests; /.test(n))).toEqual([]);
    expect(series({ playoffs: undefined }).st.log.some(([, , n]) => / rests; /.test(n))).toBe(true);
  });
});

describe("season splits (D-130)", () => {
  it("every split adds up to the season line, and the box scores stay small", () => {
    const lefty = (c: Card): Card => ({ ...c, throws: "L", bats: "L" });
    const clubs = [club("A"), club("B"), club("C"), club("D")].map((c, i) => ({ ...c, roster: c.roster.map((k, j) => (j % 3 === i % 3 ? lefty(k) : k)) }));
    const st = createSeason({ clubs, settings: SETTINGS, seed: 21 });
    let leaked = 0;
    simDays(st, { clubs, context: CTX, days: Infinity, onGame: (_g, r) => { for (const b of [r.away, r.home]) for (const l of [...b.batting, ...b.pitching]) if (l.sp) leaked++; } });
    expect(leaked).toBe(0);
    const PA = SPLIT_KEYS.indexOf("PA"), H = SPLIT_KEYS.indexOf("H"), HR = SPLIT_KEYS.indexOf("HR");
    const sum = (a: (number[] | null | undefined)[], i: number) => a.reduce((s, x) => s + (x?.[i] ?? 0), 0);
    let checked = 0;
    for (const [id, t] of Object.entries(st.bat)) {
      const s = st.splits![id]!.bat!;
      for (const i of [PA, H, HR]) {
        const k = SPLIT_KEYS[i]!;
        expect(sum([s.sp.L, s.sp.R], i)).toBe(t[k]);
        expect(sum([s.sp.E, s.sp.O], i)).toBe(t[k]);
      }
      const bi = (k: (typeof BAT_SPLIT_KEYS)[number]) => BAT_SPLIT_KEYS.indexOf(k);
      for (const k of ["G", "PA", "H", "HR", "RBI", "SB"] as const) {
        expect(sum([s.home, s.away], bi(k))).toBe(t[k]);
        expect(sum(s.month, bi(k))).toBe(t[k]);
      }
      checked++;
    }
    for (const [id, t] of Object.entries(st.pit)) {
      const s = st.splits![id]!.pit!;
      expect(sum([s.sp.L, s.sp.R], PA)).toBe(t.BF);
      const pi = (k: (typeof PIT_SPLIT_KEYS)[number]) => PIT_SPLIT_KEYS.indexOf(k);
      for (const k of ["G", "outs", "ER", "SO", "W"] as const) expect(sum(s.month, pi(k))).toBe(t[k]);
    }
    expect(checked).toBeGreaterThan(50);
    // 60 games span more than one month of the calendar.
    expect(Object.values(st.splits!).some((p) => (p.bat?.month.filter(Boolean).length ?? 0) >= 2)).toBe(true);
    expect(monthOf(0)).toBe(0);
    expect(monthOf(30)).toBe(1);
    expect(monthOf(400)).toBe(5);

    // Record splits (D-134): each family of rows covers every game once.
    const hand = new Map(clubs.flatMap((c) => c.roster.map((k) => [k.id, k.throws] as const)));
    for (const sd of st.standings) {
      const { rows, path } = clubRecords(st.games, sd.club, { handOf: (id) => hand.get(cardIdOf(id)) ?? hand.get(id) });
      const by = (g: string) => rows.filter((r) => r.group === g);
      const games = (rs: { w: number; l: number; t: number }[]) => rs.reduce((a, r) => a + r.w + r.l + r.t, 0);
      const all = rows.find((r) => r.key === "all")!;
      expect([all.w, all.l, all.rs, all.ra]).toEqual([sd.w, sd.l, sd.rs, sd.ra]);
      for (const g of ["site", "hand", "month", "opp"]) expect(games(by(g))).toBe(games([all]));
      expect(games(rows.filter((r) => ["lead6", "trail6", "tied6"].includes(r.key)))).toBe(games([all]));
      expect(path.games.length).toBe(games([all]));
      expect(path.longestW).toBeGreaterThan(0);
    }

    // WPA (D-135): a club's batters' and pitchers' WPA follow its wins.
    const wpa = st.standings.map((sd) => {
      const ids = new Set(clubs.find((c) => c.id === sd.club)!.roster.map((k) => k.id));
      return Object.entries(st.splits!).filter(([id]) => ids.has(cardIdOf(id))).reduce((a, [, p]) => a + (p.bat?.wpa ?? 0) + (p.pit?.wpa ?? 0), 0);
    });
    const wl = st.standings.map((sd) => (sd.w - sd.l) / 2);
    expect(wpa.some((v) => Math.abs(v) > 1)).toBe(true);
    wpa.forEach((v, i) => expect(Math.abs(v - wl[i]!)).toBeLessThan(4));
  });
});

describe("clubs with the same record (D-200)", () => {
  /** A season's standings from its games: [away, home, away runs, home runs]. */
  const played = (ids: string[], games: [string, string, number, number][], ties?: SeasonSettings["ties"]): SeasonState => {
    const st = createSeason({ clubs: ids.map((id) => ({ ...club(id) })), settings: { ...SETTINGS, ties }, seed: "ties" });
    for (const [away, home, awayRuns, homeRuns] of games) {
      st.games.push({ away, home, awayRuns, homeRuns, day: 0, innings: 9 } as SeasonState["games"][number]);
      const a = st.standings.find((r) => r.club === away)!, h = st.standings.find((r) => r.club === home)!;
      if (awayRuns > homeRuns) { a.w++; h.l++; } else { h.w++; a.l++; }
      a.rs += awayRuns; a.ra += homeRuns; h.rs += homeRuns; h.ra += awayRuns;
    }
    return st;
  };
  const order = (st: SeasonState, among?: (c: string) => boolean) => table(st, among).map((r) => r.club).join("");

  type Games = [away: string, home: string, awayRuns: number, homeRuns: number][];
  it("their own games decide where the league says so, run difference where it doesn't", () => {
    // A and B both finish 3-2. A won two of three from B; B has much the better run difference.
    const games: Games = [["A", "B", 2, 1], ["B", "A", 9, 0], ["A", "B", 3, 2], ["A", "C", 0, 4], ["A", "C", 1, 0], ["B", "C", 8, 0], ["B", "C", 8, 0]];
    expect(order(played(["A", "B", "C"], games, "headToHead"))).toBe("ABC");
    expect(order(played(["A", "B", "C"], games, "runDiff"))).toBe("BAC");
    // A season begun before the setting did anything keeps what it had.
    expect(order(played(["A", "B", "C"], games))).toBe("BAC");
    expect(table(played(["A", "B", "C"], games, "headToHead")).map((r) => r.gb)).toEqual([0, 0, 1.5]);
  });

  it("several level clubs: the games among them all, then again among those still level", () => {
    // A, B and C all finish 5-4. Among the three: A 3-1, B 2-2, C 1-3. By runs it would be C, B, A.
    const st = played(["A", "B", "C", "D"], [
      ["A", "B", 1, 0], ["B", "A", 1, 0], ["A", "C", 1, 0], ["C", "A", 0, 1], ["B", "C", 1, 0], ["C", "B", 1, 0],
      ["A", "D", 0, 1], ["A", "D", 0, 1], ["A", "D", 0, 1], ["A", "D", 1, 0], ["A", "D", 1, 0],
      ["B", "D", 5, 0], ["B", "D", 5, 0], ["B", "D", 0, 1], ["B", "D", 0, 1], ["B", "D", 1, 0],
      ["C", "D", 9, 0], ["C", "D", 9, 0], ["C", "D", 9, 0], ["C", "D", 0, 1], ["C", "D", 1, 0],
    ], "headToHead");
    expect(st.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["5-4", "5-4", "5-4", "6-9"]);
    expect(order(st)).toBe("ABCD");
    expect(order({ ...st, settings: { ...st.settings, ties: "runDiff" } })).toBe("CBAD");
    // All 5-3. Among the three A is 3-1 and B and C are 2-3 each; B won two of three from C, so B is ahead, whatever the runs say.
    const again = played(["C", "B", "A", "D"], [
      ["A", "B", 1, 0], ["A", "B", 1, 0], ["A", "C", 1, 0], ["C", "A", 1, 0], ["B", "C", 1, 0], ["B", "C", 1, 0], ["C", "B", 7, 0],
      ["A", "D", 1, 0], ["A", "D", 1, 0], ["A", "D", 0, 1], ["A", "D", 0, 1], ["B", "D", 1, 0], ["B", "D", 1, 0], ["B", "D", 1, 0], ["C", "D", 9, 0], ["C", "D", 9, 0], ["C", "D", 9, 0],
    ], "headToHead");
    expect(again.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["5-3", "5-3", "5-3", "2-8"]);
    expect(order(again)).toBe("ABCD");
  });

  it("a division's tie is settled by that division's games alone", () => {
    // A, B and C all finish 4-3. Among the three A leads (it swept C, who beat B); but B, in A's division, won both its games with A.
    const st = played(["A", "B", "C", "D"], [
      ["B", "A", 1, 0], ["B", "A", 1, 0], ["C", "B", 1, 0], ["C", "B", 1, 0], ["A", "C", 1, 0], ["A", "C", 1, 0], ["A", "C", 1, 0],
      ["A", "D", 1, 0], ["D", "A", 1, 0], ["B", "D", 1, 0], ["B", "D", 1, 0], ["D", "B", 1, 0], ["C", "D", 1, 0], ["C", "D", 1, 0],
    ], "headToHead");
    expect(st.standings.map((r) => `${r.w}-${r.l}`)).toEqual(["4-3", "4-3", "4-3", "2-5"]);
    expect(order(st)).toBe("ABCD");
    expect(order(st, (c) => c === "A" || c === "B")).toBe("BA");
  });
});

describe("running totals (D-201)", () => {
  it("a sum just under nothing is 0, not -0, so a season reads back from a save as it was", () => {
    const all: Parameters<typeof addSplits>[0] = {};
    const line = { id: "a", PA: 1, wpa: -0.00001, re24: -0.0001, swing: -0.00002 };
    addSplits(all, { bat: [{ ...line }], pit: [{ ...line }] } as unknown as Parameters<typeof addSplits>[1], true, 0);
    for (const s of [all.a!.bat!, all.a!.pit!]) for (const x of [s.wpa, s.re24, s.swing]) expect(Object.is(x, 0)).toBe(true);
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
  });
});

describe("platoon splits off (D-200)", () => {
  const flip = (c: Card): Card => ({ ...c, bats: c.bats === "L" ? "R" : "L", throws: c.throws === "L" ? "R" : "L" });
  const scores = (clubs: SeasonClub[], platoon: boolean) => {
    const st = createSeason({ clubs, settings: { ...SETTINGS, games: 24, platoon }, seed: "hands" });
    simDays(st, { clubs, context: CTX, days: 99 });
    return st.games.map((g) => `${g.awayRuns}-${g.homeRuns}`).join(" ");
  };
  // Lefties and righties mixed through every lineup, bench and staff.
  const clubs = ["A", "B", "C", "D"].map((id) => { const c = club(id); return { ...c, roster: c.roster.map((x, i) => (i % 3 ? x : flip(x))) }; });
  const mirror = clubs.map((c) => ({ ...c, roster: c.roster.map((x, i) => (i % 2 ? x : flip(x))) }));

  it("hands make no difference to any game; with splits on they do", () => {
    expect(scores(clubs, false)).toBe(scores(mirror, false));
    expect(scores(clubs, true)).not.toBe(scores(mirror, true));
  });
});
