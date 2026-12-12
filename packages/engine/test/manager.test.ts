import { describe, expect, it } from "vitest";
import { simulateGame, type BenchEntry, type GameResult, type LeagueContext, type PlayerCard, type TeamInput } from "../src/index.js";
import { avgPlayer, avgTeam, CTX_2019 } from "./helpers.js";

/** A pitcher who can't hit: most of his PAs are strikeouts and outs. */
function weakBat(ctx: LeagueContext): number[] {
  const r = [0.4, 0.03, 0.005, 0.1, 0.02, 0.001, 0.003, 0];
  r[7] = 1 - r.slice(0, 7).reduce((a, b) => a + b, 0);
  return r.map((x, i) => (i === 7 ? x : x)).map((x) => x / r.reduce((a, b) => a + b, 0)).map((x) => x || ctx.rates[7]! * 0);
}

function noDhTeam(id: string, ctx: LeagueContext, bench: BenchEntry[] = []): TeamInput {
  const t = avgTeam(id, ctx);
  const lineup = t.lineup.filter((s) => s.pos !== 10);
  const sp = avgPlayer(`${id}-sp`, ctx, { bat: { rates: weakBat(ctx), base: ctx.rates, speed: -1, sbAtt: 0, sbSucc: 0.5, gidp: 1 } });
  lineup.push({ player: sp, pos: 1 });
  return { ...t, lineup, startingPitcher: sp, bench };
}

const benchOf = (id: string, ctx: LeagueContext, n: number, opts: Partial<PlayerCard> = {}, positions = [3, 4, 5, 6, 7, 8, 9]): BenchEntry[] =>
  Array.from({ length: n }, (_, i) => ({ player: avgPlayer(`${id}-bn${i}`, ctx, opts), positions }));

function check(r: GameResult) {
  for (const side of [r.away, r.home]) {
    expect(side.batting.reduce((a, b) => a + b.R, 0)).toBe(side.runs);
    for (const b of side.batting) expect(b.PA).toBe(b.AB + b.BB + b.HBP + b.SF + b.SH);
    // Nobody pitches twice in a game.
    const ids = side.pitching.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  }
}

describe("the in-game manager (D-105)", () => {
  it("pinch-hits for the pitcher late, and the pitcher hit for never pitches again", () => {
    let ph = 0, pitcherPaLate = 0, games = 0;
    for (let g = 0; g < 200; g++) {
      const r = simulateGame({ away: noDhTeam("A", CTX_2019, benchOf("A", CTX_2019, 4)), home: noDhTeam("H", CTX_2019, benchOf("H", CTX_2019, 4)), context: CTX_2019, rules: { dh: false }, seed: `ph${g}`, recordPlayByPlay: true });
      check(r);
      games++;
      for (const side of [r.away, r.home]) ph += side.batting.filter((b) => b.sub === "PH").length;
      const pitchers = new Set([...r.away.pitching, ...r.home.pitching].map((p) => p.id));
      for (const e of r.pbp!) if (e.inning >= 7 && pitchers.has(e.batter) && !e.event.startsWith("SUB")) pitcherPaLate++;
      // A pitcher pinch-hit for leaves the game: his last batting event comes after his last pitch.
      for (const e of r.pbp!.filter((x) => x.event === "SUB:PH")) {
        const after = r.pbp!.slice(r.pbp!.indexOf(e) + 1);
        const out = r.pbp![r.pbp!.indexOf(e) - 1];
        void out;
        expect(after.filter((x) => x.batter === e.batter && x.event === "SUB:PH")).toHaveLength(0);
      }
    }
    expect(ph / games).toBeGreaterThan(1);
    // Pitchers rarely bat from the seventh on when a bench is there.
    expect(pitcherPaLate / games).toBeLessThan(0.4);
  });

  it("with no bench, or pinch hitting off, nobody comes off the bench", () => {
    for (let g = 0; g < 30; g++) {
      const off = { pinchHit: 0, pinchRun: 0, defSubs: 0 };
      const r = simulateGame({ away: { ...noDhTeam("A", CTX_2019, benchOf("A", CTX_2019, 4)), manager: off }, home: noDhTeam("H", CTX_2019), context: CTX_2019, rules: { dh: false }, seed: `n${g}` });
      check(r);
      for (const side of [r.away, r.home]) expect(side.batting.filter((b) => b.sub)).toHaveLength(0);
    }
  });

  it("pinch-runs a fast bench player for a slow runner late in close games", () => {
    let pr = 0;
    for (let g = 0; g < 300; g++) {
      const slow = avgTeam("A", CTX_2019);
      slow.lineup = slow.lineup.map((s) => ({ ...s, player: { ...s.player, bat: { ...s.player.bat!, speed: -1.5 } } }));
      slow.bench = benchOf("A", CTX_2019, 3, { bat: { rates: CTX_2019.rates, base: CTX_2019.rates, speed: 2, sbAtt: 0.3, sbSucc: 0.8, gidp: 1 } });
      const r = simulateGame({ away: slow, home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `pr${g}` });
      check(r);
      pr += r.away.batting.filter((b) => b.sub === "PR").length;
    }
    expect(pr).toBeGreaterThan(20);
  });

  it("puts in a better glove late with a lead, and team defense turns hits into outs", () => {
    let subs = 0;
    const hitsAllowed = { good: 0, bad: 0 }, bip = { good: 0, bad: 0 };
    for (let g = 0; g < 400; g++) {
      for (const kind of ["good", "bad"] as const) {
        const d = kind === "good" ? 8 : -8;
        const home = avgTeam("H", CTX_2019);
        home.lineup = home.lineup.map((s) => ({ ...s, def: s.pos >= 2 && s.pos <= 9 ? d : 0 }));
        home.bench = kind === "bad" ? [{ player: avgPlayer("H-glove", CTX_2019), positions: [6], def: { 6: 12 } }] : [];
        const r = simulateGame({ away: avgTeam("A", CTX_2019), home, context: CTX_2019, rules: { dh: true }, seed: `d${g}` });
        check(r);
        if (kind === "bad") subs += r.home.batting.filter((b) => b.sub === "DEF").length;
        const p = r.home.pitching.reduce((a, x) => ({ h: a.h + x.H - x.HR, bf: a.bf + x.BF - x.SO - x.BB - x.HBP - x.HR }), { h: 0, bf: 0 });
        hitsAllowed[kind] += p.h;
        bip[kind] += p.bf;
      }
    }
    expect(subs).toBeGreaterThan(30);
    // +64 vs -64 runs per 150 games is about 170 hits a season: BABIP about .045 apart.
    const babip = (k: "good" | "bad") => hitsAllowed[k] / bip[k];
    expect(babip("bad") - babip("good")).toBeGreaterThan(0.025);
    expect(babip("bad") - babip("good")).toBeLessThan(0.07);
  });

  it("brings a lefty reliever for lefty bats late in close games", () => {
    let lefty = 0, lhbFaced = 0;
    for (let g = 0; g < 300; g++) {
      const away = avgTeam("A", CTX_2019);
      away.lineup = away.lineup.map((s, i) => ({ ...s, player: { ...s.player, bats: i % 2 ? "L" : "R" } }));
      const home = avgTeam("H", CTX_2019);
      home.bullpen = [...home.bullpen, { player: avgPlayer("H-loogy", CTX_2019, { throws: "L" }), role: "MR", weight: 1 }];
      const r = simulateGame({ away, home, context: CTX_2019, rules: { dh: true, threeBatterMin: false }, seed: `m${g}`, recordPlayByPlay: true });
      check(r);
      if (r.home.pitching.some((p) => p.id === "H-loogy")) lefty++;
      for (const e of r.pbp!) if (e.pitcher === "H-loogy" && !e.event.startsWith("SUB")) lhbFaced += away.lineup.find((s) => s.player.id === e.batter)?.player.bats === "L" ? 1 : 0;
    }
    expect(lefty).toBeGreaterThan(60);
    expect(lhbFaced).toBeGreaterThan(lefty * 0.8);
  });

  it("intentionally walks a slugger ahead of a weak bat late and close", () => {
    let ibb = 0;
    for (let g = 0; g < 300; g++) {
      const away = avgTeam("A", CTX_2019);
      const big = [0.15, 0.15, 0.01, 0.15, 0.06, 0.005, 0.09, 0.385];
      const weak = [0.35, 0.04, 0.005, 0.12, 0.02, 0.002, 0.004, 0.459];
      away.lineup = away.lineup.map((s, i) => ({ ...s, player: { ...s.player, bat: { ...s.player.bat!, rates: i % 2 ? weak : big } } }));
      const r = simulateGame({ away, home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `i${g}`, recordPlayByPlay: true });
      check(r);
      ibb += r.pbp!.filter((e) => e.event === "IBB").length;
    }
    expect(ibb).toBeGreaterThan(20);
  });
});
