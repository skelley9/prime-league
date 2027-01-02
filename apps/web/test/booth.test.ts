import type { Card } from "@prime/draft";
import { NEUTRAL, type ParkSpec } from "@prime/parks";
import { describe, expect, it } from "vitest";
import { batLine, CALL_LONG, CALL_MAX, callGame, dayOf, outsMade, pitLine, sampleShow, sideNames, underLights, voiceOf, type Broadcast, type Show, type Voice } from "../src/game/booth.js";
import { ASIDES, MANNERS, OUTS, PLAYS, RUNS, SHOT, SPONSOR, TRADES, WALKOFF } from "../src/game/boothwords.js";
import { fenceOf, fielders, planPlay } from "../src/game/flight.js";
import { basesBefore, isPA } from "../src/game/runners.js";
import { someGames, SPOTS } from "./somegames.js";

const named = (b: string) => /^(K|BB|IBB|HBP|1B|2B|3B|HR|ROE|SH|SUB)/.test(b);
const banks: [who: string, bank: string, line: string][] = [
  ...Object.entries(PLAYS).flatMap(([k, l]) => l.map((x): [string, string, string] => ["anybody", k, x])),
  ...MANNERS.flatMap((m) => [
    ...[m.lines.plays, m.lines.ours, m.lines.theirs].flatMap((p) => Object.entries(p ?? {}).flatMap(([k, l]) => l.map((x): [string, string, string] => [m.id, k, x]))),
    ...[...m.lines.k, ...(m.lines.got ?? []), ...(m.lines.lost ?? [])].map((x): [string, string, string] => [m.id, "K", x]),
  ]),
];

describe("what the radio can say (D-210)", () => {
  it("knows every blank it leaves, stops once at most, and says whose hit, walk or strikeout it was", () => {
    const blanks = new Set("B P Ps F Fs C Cs G H R X old ups base bag N O n m day to in dir deep line hole wall far kn kth inn hn wn num numw nd nums".split(" "));
    for (const [who, bank, line] of banks) {
      const at = `${who} ${bank}: ${line}`;
      for (const [, k] of line.matchAll(/\{(\w+)\}/g)) expect(blanks.has(k!), at).toBe(true);
      expect(line.split("|").length, at).toBeLessThanOrEqual(2);
      if (named(bank)) expect(line, at).toMatch(/^SUB:P(:new)?$/.test(bank) ? /\{P\}/ : /\{B\}/);
      // Nothing gives the end away before the bar on a ball that could still be caught.
      expect(line.split("|").at(-1), at).toMatch(/[.!?}]$/);
    }
    for (const m of MANNERS) {
      for (const x of m.calls) expect(x.length, x).toBeLessThanOrEqual(CALL_MAX);
      for (const l of [m.calls, m.lines.open, m.lines.ouch, m.lines.gem, m.lines.won, m.lines.beaten, m.lines.aside.map((a) => a.say)]) { expect(l.length).toBeGreaterThan(1); expect(new Set(l).size).toBe(l.length); }
    }
  });

  it("borrows nobody's famous call", () => {
    const all = [...banks.map((b) => b[2]), ...MANNERS.flatMap((m) => [...m.calls, ...m.lines.open, ...m.lines.ouch, ...m.lines.gem, ...m.lines.won, ...m.lines.beaten, ...m.lines.aside.map((a) => a.say)]), ...ASIDES.map((a) => a.say), ...OUTS.flat(), ...Object.values(RUNS).flat(), ...SHOT, ...WALKOFF, ...SPONSOR, ...TRADES.flat()];
    const theirs = /holy cow|going, going|back,? back|outta here|get outta|touch '?em all|kiss it|bye[- ]?bye|how about that|it might be|aunt minnie|on the board,? yes|he gone|long gone|she is gone|see you later|see ya|in the books?!|mercy!|rye bread|cadillac|swing and a (long|drive)|hey,? hey|hit it here|whoa|boom goes|goodnight|good night, |fly ball, deep|forget it|oh,? doctor|suitcase|tater|hasta|adios|oh,? my\b|house by the side|you can put it/i;
    for (const x of all) expect(x).not.toMatch(theirs);
  });
});

// ---- whole games -----------------------------------------------------------

const games = someGames(360, "radio");
const card = (id: string) => ({ id, name: id, bats: "R", person: id, year: 1950, pline: { w: 20, l: 9, era: 2.5 } }) as unknown as Card;
const PARK: ParkSpec = { ...NEUTRAL, name: "Lantern Field", look: { wall: "ivy", setting: "waterfront" } };
const own = [undefined, "away", "home"] as const;
const setUp = (g: number, k = g): Broadcast => {
  const r = games[g]!, m = MANNERS[k % MANNERS.length]!;
  const gloves = (side: "away" | "home") => Object.fromEntries(r[side].batting.filter((b) => !b.sub && b.pos! >= 2 && b.pos! <= 9).map((b) => [SPOTS[b.pos! - 2], b.id]));
  const voice: Voice = { name: "Ned Halloran", manner: m.id, call: m.calls[g % m.calls.length]!, sponsor: "Baxter Pickles", slogan: "A crunch you can hear from the cheap seats." };
  const o = own[k % 3];
  return { key: `L:r:${g}`, pbp: r.pbp!, voice, away: { name: "Anglers", gloves: gloves("away") }, home: { name: "Streetcars", gloves: gloves("home") }, ...(o ? { own: o } : {}), night: g % 2 === 0, spec: g % 5 ? PARK : { ...PARK, roof: "dome" }, built: g % 4 > 0, park: "Lantern Field", ...(g % 3 ? { temp: 71, wind: { mph: g % 14, toward: -30 }, crowd: 18204 } : {}), card };
};
const shows: Show[] = games.map((_, g) => callGame(setUp(g)));

describe("a game on the radio (D-210)", () => {
  it("has something to say about every play, in whole sentences that fit", () => {
    const odd = /[{}|]|undefined|NaN|\bnull\b| {2,}| [.,!?]|\.\.|!\.|the runner|^\W|[a-z0-9]$/;
    let chars = 0, n = 0;
    shows.forEach((s, g) => {
      expect(s.calls).toHaveLength(games[g]!.pbp!.length);
      for (const t of [s.open, s.close]) { expect(t).not.toMatch(odd); expect(t).toMatch(/^[A-Z0-9]/); }
      s.calls.forEach((c, i) => {
        const e = games[g]!.pbp![i]!, at = `${games[g]!.seed} ${i} ${e.event}: ${c.lead} | ${c.rest}`;
        expect(c.rest, at).toMatch(/[.!?]$/);
        expect(`${c.lead} ${c.rest}`.trim(), at).not.toMatch(odd);
        expect(c.lead || c.rest, at).toMatch(/^["A-Z0-9]/);
        expect(c.lead.length + c.rest.length, at).toBeLessThanOrEqual(CALL_LONG + 40);
        if (e.event.startsWith("SUB") || c.flight.kind === "pitch" && !c.flight.take) expect(c.lead, at).toBe("");
        chars += c.lead.length + c.rest.length; n++;
      });
    });
    expect(chars / n).toBeGreaterThan(45);
    expect(chars / n).toBeLessThan(85);
    // Hardly any call runs over, and only for what has to be said: a run, the score, a club's own home run call.
    expect(shows.flatMap((s) => s.calls).filter((c) => c.lead.length + c.rest.length > CALL_LONG).length / n).toBeLessThan(0.005);
  });

  it("gets the score, the outs and the end right", () => {
    let told = 0, runs = 0;
    shows.forEach((s, g) => {
      const r = games[g]!, pbp = r.pbp!, score = [0, 0], outs = outsMade(pbp);
      s.calls.forEach((c, i) => {
        const e = pbp[i]!, at = `${r.seed} ${i} ${e.event}: ${c.rest}`, now = e.outsBefore + outs[i]!;
        score[e.top ? 0 : 1]! += e.runs;
        const [a, h] = score as [number, number], ends = pbp[i + 1]?.top !== e.top || pbp[i + 1]?.inning !== e.inning;
        if (e.runs) { runs++; if (c.rest.includes(`${a}-${h}`) || c.rest.includes(`${h}-${a}`) || c.rest.includes(`tied at ${a}`) || /Anglers \d+, Streetcars \d+|Streetcars \d+, Anglers \d+/.test(c.rest)) told++; }
        for (const [x, y] of [...c.rest.matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])])) expect([x, y].sort((p, q) => p! - q!), at).toEqual([a, h].sort((p, q) => p - q));
        if (/\bOne (away|down|out)\b/.test(c.rest)) expect(now, at).toBe(1);
        if (/\bTwo (away|down|out)\./.test(c.rest)) expect(now, at).toBe(2);
        if (/That's the side|that's the inning|Side retired|Three up/.test(c.rest)) { expect(ends, at).toBe(true); expect(now, at).toBe(3); }
        if (/Bases loaded/.test(c.rest)) expect(pbp[i + 1]!.basesBefore, at).toBe(7);
        if (i < pbp.length - 1) expect(c.rest, at).not.toMatch(/ballgame\b(?!!)|closes it out|win it|wins it|this one is over|goes the distance|no-hitter!|perfect game/);
      });
      const hi = Math.max(r.away.runs, r.home.runs), lo = Math.min(r.away.runs, r.home.runs);
      expect(s.close).toContain(r.winner === "home" ? `The Streetcars beat the Anglers, ${hi}-${lo}` : `The Anglers beat the Streetcars, ${hi}-${lo}`);
      // A win on the last swing says so.
      const end = pbp.at(-1)!;
      if (!end.top && r.winner === "home" && end.runs) expect(s.calls.at(-1)!.rest, r.seed as string).toMatch(/win it|wins it/);
      expect(s.calls.at(-1)!.big).toBe(2);
    });
    expect(told).toBe(runs);
  });

  it("counts everybody's day as the box score does", () => {
    for (const r of games) {
      const d = dayOf(r.pbp!, Infinity);
      for (const t of [r.away, r.home]) {
        for (const b of t.batting) {
          const x = d.bat.get(b.id) ?? { pa: 0, ab: 0, h: 0, d2: 0, d3: 0, hr: 0, bb: 0, k: 0, rbi: 0, sb: 0 };
          expect([x.pa, x.ab, x.h, x.d2, x.d3, x.hr, x.bb, x.k, x.rbi, x.sb], `${r.seed} ${b.id}`).toEqual([b.PA, b.AB, b.H, b["2B"], b["3B"], b.HR, b.BB, b.SO, b.RBI, b.SB]);
        }
        for (const p of t.pitching) {
          const x = d.pit.get(p.id) ?? { bf: 0, outs: 0, h: 0, r: 0, bb: 0, hbp: 0, k: 0 };
          expect([x.bf, x.outs, x.h, x.r, x.bb, x.hbp, x.k], `${r.seed} ${p.id}`).toEqual([p.BF, p.outs, p.H, p.R, p.BB, p.HBP, p.SO]);
        }
      }
    }
    const one = { pa: 4, ab: 3, h: 2, d2: 0, d3: 0, hr: 1, bb: 1, k: 0, rbi: 3, sb: 0 };
    expect(batLine(one)).toBe("2-for-3, HR, BB, 3 RBI");
    expect(batLine(undefined)).toBe("First time up");
    expect(batLine({ ...one, ab: 0, h: 0, hr: 0, pa: 1, rbi: 0 })).toBe("No at-bats, BB");
    expect(pitLine({ bf: 20, outs: 17, h: 4, r: 2, bb: 1, hbp: 0, k: 6, row: 0 })).toBe("5.2 IP, 4 H, 2 R, 6 K");
  });

  it("gives nothing away: a call is the same whatever happens after the next man steps in", () => {
    let n = 0;
    for (let g = 0; g < 40; g++) {
      const b = setUp(g), full = shows[g]!;
      for (let i = g % 9; i < b.pbp.length - 2; i += 9) {
        if (!isPA(b.pbp[i + 1]!)) continue;
        // Who is on third, left and right matters to the names: the box of names is the whole game's.
        const cut = callGame({ ...b, pbp: b.pbp.slice(0, i + 2) });
        expect(cut.calls[i], `${games[g]!.seed} ${i}`).toEqual(full.calls[i]);
        n++;
      }
    }
    expect(n).toBeGreaterThan(200);
  });

  it("sounds the same every time, and different on another voice", () => {
    expect(callGame(setUp(3))).toEqual(shows[3]);
    const a = callGame(setUp(3, 0)).calls.map((c) => c.rest), b = callGame(setUp(3, 1)).calls.map((c) => c.rest);
    expect(a.filter((x, i) => x !== b[i]).length).toBeGreaterThan(a.length / 2);
  });

  it("uses a club's own home run call for its own home runs, and not for the other club's", () => {
    let mine = 0, other = 0;
    games.forEach((r, g) => {
      const b = setUp(g), call = "Hang a lantern on it!", s = callGame({ ...b, voice: { ...b.voice, call } });
      r.pbp!.forEach((e, i) => {
        if (e.event !== "HR") return;
        const ours = (e.top ? "away" : "home") === b.own, heard = s.calls[i]!.rest.includes(call);
        expect(heard, `${r.seed} ${i}`).toBe(ours);
        if (ours) mine++; else other++;
      });
    });
    expect(mine).toBeGreaterThan(50);
    expect(other).toBeGreaterThan(50);
  });

  it("thanks whoever pays for it once or twice a game, and tells no story twice", () => {
    const stories = [...ASIDES, ...MANNERS.flatMap((m) => m.lines.aside)].map((a) => a.say).filter((x) => !x.includes("{"));
    let twice = 0;
    shows.forEach((s, g) => {
      const all = s.calls.map((c) => c.rest).join(" "), ads = all.split("Baxter Pickles").length - 1;
      expect(ads, games[g]!.seed as string).toBeGreaterThan(0);
      expect(ads, games[g]!.seed as string).toBeLessThan(3);
      if (ads === 2) twice++;
      for (const x of stories) expect(all.split(x).length, `${games[g]!.seed} ${x}`).toBeLessThan(3);
    });
    expect(twice).toBeGreaterThan(shows.length / 4);
  });

  it("sends the ball where the words say, to a man who plays there", () => {
    const F = fenceOf(PARK), spots = fielders(F), by: Record<string, number> = {};
    let grounders = 0;
    for (const r of games) r.pbp!.forEach((e, i) => {
      const f = planPlay(e, F, `${r.seed}:${i}`, i % 2 ? "L" : "R");
      if (f.chase) expect(spots[f.who!], e.event).toBeDefined();
      if (["1B", "2B", "3B", "HR"].includes(e.event)) expect(["LF", "CF", "RF"], e.event).toContain(f.who);
      if (["OUT:GB", "DP", "FC", "ROE"].includes(e.event)) { grounders++; by[f.who!] = (by[f.who!] ?? 0) + 1; expect(["P", "1B", "2B", "SS", "3B"]).toContain(f.who); }
      expect(f.tell).toBeLessThanOrEqual(1);
      if (f.kind !== "none") expect(f.ms).toBeGreaterThan(300);
    });
    // Short and second get more than half of them, the pitcher about one in eleven.
    expect((by.SS! + by["2B"]!) / grounders).toBeGreaterThan(0.48);
    expect(by.P! / grounders).toBeLessThan(0.13);
  });

  it("knows who is thrown out on the bases", () => {
    let n = 0;
    games.forEach((r, g) => {
      const outs = outsMade(r.pbp!), on = basesBefore(r.pbp!);
      r.pbp!.forEach((e, i) => {
        if (!["1B", "2B"].includes(e.event) || !outs[i]) return;
        n++;
        const gone = e.event === "1B" && on[i]![1] && !e.scored?.includes(on[i]![1]!) ? on[i]![1]! : on[i]![0]!, next = r.pbp![i + 1];
        expect(shows[g]!.calls[i]!.rest, `${r.seed} ${i}`).toContain(`${gone} is thrown out at`);
        // And he isn't on base any more.
        if (next?.top === e.top && next.inning === e.inning) expect(on[i + 1], `${r.seed} ${i}`).not.toContain(gone);
      });
    });
    expect(n).toBeGreaterThan(20);
  });
});

describe("the voices (D-210)", () => {
  const club = (i: number, more: object = {}) => ({ id: `c${i}`, name: `Club ${i}`, ...more }) as never;
  const league = (seed: string, n = 12) => ({ seed, clubs: Array.from({ length: n }, (_, i) => club(i)) }) as never;
  it("gives every club one of its own, the same every season, and lets its manager choose", () => {
    const real = [card("Ned Halloran"), card("Bob Baxter")], L = league("abc#2"), all = Array.from({ length: 12 }, (_, i) => voiceOf(L, club(i), real));
    expect(new Set(all.map((v) => v.name)).size).toBe(12);
    expect(new Set(all.slice(0, 6).map((v) => v.manner)).size).toBe(6);
    expect(all.map((v) => v.name)).not.toContain("Ned Halloran");
    for (const v of all) { expect(MANNERS.find((m) => m.id === v.manner)!.calls).toContain(v.call); expect(v.sponsor).toMatch(/^[A-Z]\S* [A-Z]/); }
    expect(voiceOf(league("abc#3"), club(4), real)).toEqual(all[4]);
    const mine = voiceOf(L, club(4, { identity: { radio: { name: " Aunt Flo ", manner: "siren", call: "Bake a cake!" } } }), real);
    expect(mine).toMatchObject({ name: "Aunt Flo", manner: "siren", call: "Bake a cake!", sponsor: all[4]!.sponsor });
    expect(voiceOf(L, club(4, { identity: { radio: { name: " ", call: "" } } }), real)).toEqual(all[4]);
    // A real club keeps its own from league to league.
    const yanks = { real: { year: 1927, id: "NYA", lg: "AL" } };
    expect(voiceOf(L, club(0, yanks), real)).toEqual(voiceOf(league("zzz"), club(7, yanks), real));
  });

  it("lets a manager hear it in the club builder, with or without a roster", () => {
    const nine = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "P"].map((pos, i) => ({ ...card(`Own Man${"abcdefghijk"[i]}`), pos }) as unknown as Card), heard = new Set<string>();
    for (const m of MANNERS) for (let take = 0; take < 12; take++) for (const roster of [[], nine]) {
      const voice = voiceOf(league("abc"), club(2, { identity: { radio: { manner: m.id, call: "Hang a lantern on it" } } }), nine);
      const x = sampleShow(voice, { ...(club(2, { park: { kind: "neutral" } }) as object), name: "Dayton Streetcars" } as never, PARK, roster, "Anglers", take);
      expect(x.map((y) => y.label)).toEqual(["First pitch", "A strikeout", "An out", "A base hit", "Our home run", "Good night"]);
      for (const y of x) { expect(y.text, `${m.id} ${take} ${y.label}`).toMatch(/^[A-Z0-9].*[.!?]$/); expect(y.text).not.toMatch(/[{}|]|undefined|the runner| {2}/); }
      expect(x[4]!.text).toContain("Hang a lantern on it!");
      expect(x[5]!.text).toContain("The Streetcars beat the Anglers, 2-0.");
      if (roster.length) { expect(x[3]!.text, x[3]!.text).toMatch(/Man[b-j]/); expect(x[0]!.text).toMatch(/Mana/); }
      heard.add(x[3]!.text.replace(/Man[a-k]/g, ""));
    }
    expect(heard.size).toBeGreaterThan(20);
  });

  it("calls two clubs with one nickname by their whole names, and turns the lights on only once there were any", () => {
    expect(sideNames({ name: "1998 Yankees" }, { name: "1927 Yankees" })).toEqual(["1998 Yankees", "1927 Yankees"]);
    expect(sideNames({ name: "Silver Lake Anglers" }, { name: "Dayton Streetcars" })).toEqual(["Anglers", "Streetcars"]);
    const nights = (home: object) => Array.from({ length: 60 }, (_, i) => underLights(`x:r:${i}`, { park: { kind: "neutral" }, ...home } as never)).filter(Boolean).length;
    expect(nights({})).toBeGreaterThan(25);
    expect(nights({ real: { year: 1927, id: "NYA", lg: "AL" } })).toBe(0);
    expect(nights({ real: { year: 1932, id: "PC", lg: "EWL" } })).toBeGreaterThan(0);
    expect(nights({ real: { year: 1969, id: "CHN", lg: "NL" }, park: { kind: "real", key: "CHI11-1960", name: "Wrigley Field" } })).toBe(0);
    expect(nights({ real: { year: 1998, id: "CHN", lg: "NL" }, park: { kind: "real", key: "CHI11-1990", name: "Wrigley Field" } })).toBeGreaterThan(0);
  });
});
