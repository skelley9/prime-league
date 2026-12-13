import { describe, expect, it } from "vitest";
import { simulateGame } from "../src/index.js";
import { avgTeam, CTX_2019 } from "./helpers.js";

describe("simulateGame", () => {
  it("is deterministic for a seed (replayable)", () => {
    const input = { away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: "s1", recordPlayByPlay: true };
    const a = simulateGame(input);
    const b = simulateGame(input);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = simulateGame({ ...input, seed: "s2" });
    expect(JSON.stringify(c.pbp)).not.toBe(JSON.stringify(a.pbp));
  });

  it("plays whole games in a park with no limits (D-103): Everest in a gale, and a 200-ft wall", () => {
    const moon = { pf: [0.5, 1.2, 1, 1.4, 1.7, 3.3, 9.1, 1] }, vault = { pf: [1, 1, 1, 0.9, 0.8, 0.5, 0, 1] };
    let moonRuns = 0, vaultHr = 0;
    for (let g = 0; g < 60; g++) {
      for (const park of [moon, vault]) {
        const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, park, seed: `x${g}` });
        for (const side of [r.away, r.home]) {
          expect(Number.isFinite(side.runs)).toBe(true);
          expect(side.batting.reduce((a, b) => a + b.R, 0)).toBe(side.runs);
          if (park === moon) moonRuns += side.runs; else vaultHr += side.batting.reduce((a, b) => a + b.HR, 0);
        }
      }
    }
    expect(moonRuns / 120).toBeGreaterThan(9);
    expect(vaultHr).toBe(0);
  });

  it("plays home runs by batter hand in a park with hand splits (D-120)", () => {
    const park = { pf: [1, 1, 1, 1, 1, 1, 1, 1], hrByHand: { L: 1.6, R: 0.6 } };
    const handed = (id: string, bats: "L" | "R") => {
      const t = avgTeam(id, CTX_2019);
      return { ...t, lineup: t.lineup.map((s) => ({ ...s, player: { ...s.player, bats } })) };
    };
    let lefty = 0, righty = 0;
    for (let g = 0; g < 80; g++) {
      const r = simulateGame({ away: handed("A", "L"), home: handed("H", "R"), context: CTX_2019, rules: { dh: true }, park, seed: `h${g}` });
      lefty += r.away.batting.reduce((a, b) => a + b.HR, 0);
      righty += r.home.batting.reduce((a, b) => a + b.HR, 0);
    }
    expect(lefty).toBeGreaterThan(righty * 1.8);
  });

  it("produces consistent box scores", () => {
    for (let g = 0; g < 200; g++) {
      const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: g });
      for (const side of [r.away, r.home]) {
        const runs = side.batting.reduce((a, b) => a + b.R, 0);
        expect(runs).toBe(side.runs);
        const line = side.lineScore.filter((x) => !Number.isNaN(x)).reduce((a, b) => a + b, 0);
        expect(line).toBe(side.runs);
        for (const b of side.batting) {
          expect(b.PA).toBe(b.AB + b.BB + b.HBP + b.SF + b.SH);
        }
      }
      const outsA = r.away.pitching.reduce((a, p) => a + p.outs, 0);
      expect(outsA).toBeGreaterThanOrEqual(24);
      expect(r.winner === "tie" ? r.away.runs === r.home.runs : r.away.runs !== r.home.runs).toBe(true);
      if (r.winner !== "tie") {
        expect(r.winningPitcher).toBeTruthy();
        expect(r.losingPitcher).toBeTruthy();
      }
    }
  });

  it("average teams score close to the league run environment (2019 AL ~4.9 R/G)", () => {
    let runs = 0;
    let homeWins = 0;
    const n = 3000;
    for (let g = 0; g < n; g++) {
      const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `rg${g}` });
      runs += r.away.runs + r.home.runs;
      if (r.winner === "home") homeWins++;
    }
    const rpg = runs / (2 * n);
    expect(rpg).toBeGreaterThan(4.3);
    expect(rpg).toBeLessThan(5.5);
    expect(homeWins / n).toBeGreaterThan(0.48);
    expect(homeWins / n).toBeLessThan(0.6);
  });
});

describe("play-by-play state", () => {
  it("records the base-out state before each event", () => {
    let hrs = 0;
    for (let i = 0; i < 40; i++) {
      const res = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, seed: `pbp-state-${i}`, recordPlayByPlay: true });
      expect(Number.isInteger(res.home.pitching[0]!.pitches)).toBe(true);
      for (const e of res.pbp ?? []) {
        expect(e.outsBefore).toBeLessThan(3);
        if (e.event === "HR") {
          hrs++;
          const onBase = [1, 2, 4].filter((m) => (e.basesBefore & m) !== 0).length;
          expect(e.runs).toBe(onBase + 1);
        }
      }
    }
    expect(hrs).toBeGreaterThan(0);
  });
});
