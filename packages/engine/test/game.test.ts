import { describe, expect, it } from "vitest";
import { RUN_EXP, simulateGame, winExp } from "../src/index.js";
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

  it("charges earned runs by the book: nothing earned after the out that should have ended the inning (D-197)", () => {
    // Scored a second time from the play-by-play alone, with errors ten times as common as in 2019.
    const ctx = { ...CTX_2019, roePerBipOut: 0.2 };
    let unearned = 0, runs = 0, helped = 0;
    for (let g = 0; g < 300; g++) {
      const r = simulateGame({ away: avgTeam("A", ctx), home: avgTeam("H", ctx), context: ctx, rules: { dh: true }, seed: `er${g}`, recordPlayByPlay: true });
      const earned = new Map<string, number>();
      let half = "", lost = 0, clean = 0, on = new Map<string, { pitcher: string; clean: number; earned: boolean }>();
      for (const e of r.pbp!) {
        if (half !== `${e.inning}${e.top}`) { half = `${e.inning}${e.top}`; lost = 0; clean = 0; on = new Map(); }
        // A new pitcher isn't helped by the errors before him.
        if (e.event === "SUB:P") { clean = lost; continue; }
        const error = e.event === "ROE";
        // Steals name the runner, not a batter; a runner stays his own pitcher's.
        if (e.batter && !/^(SB|CS)/.test(e.event)) on.set(e.batter, { pitcher: e.pitcher, clean, earned: !error });
        const outs = e.outsBefore + (e.event === "DP" ? 2 : /^(OUT|SF|FC|SH)/.test(e.event) ? 1 : 0);
        for (const id of e.scored ?? []) {
          const who = on.get(id)!, over = outs + lost - who.clean >= 3;
          runs++;
          if (who.earned && !error && !over) earned.set(who.pitcher, (earned.get(who.pitcher) ?? 0) + 1);
          else { unearned++; if (who.earned && !error) helped++; }
        }
        if (error) lost++;
      }
      for (const side of [r.away, r.home]) for (const p of side.pitching) expect(p.ER, `${p.id} in game ${g}`).toBe(earned.get(p.id) ?? 0);
    }
    expect(helped / runs).toBeGreaterThan(0.1);
    expect(unearned / runs).toBeGreaterThan(0.3);
  });

  it("ends a walk-off at the winning run, in the box score and the play-by-play alike (D-197)", () => {
    let walkoffs = 0, homers = 0;
    for (let g = 0; g < 700; g++) {
      const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `wo${g}`, recordPlayByPlay: true });
      const told = (top: boolean) => r.pbp!.filter((e) => e.top === top).reduce((a, e) => a + e.runs, 0);
      expect([told(true), told(false)], `game ${g}`).toEqual([r.away.runs, r.home.runs]);
      for (const e of r.pbp!) expect(e.scored?.length ?? 0).toBe(e.runs);
      const last = r.pbp!.at(-1)!;
      if (last.top || !last.runs || r.home.runs <= r.away.runs) continue;
      if (last.event === "HR") { homers++; continue; }
      walkoffs++;
      expect(r.home.runs - r.away.runs, `game ${g}: ${last.event}`).toBe(1);
    }
    expect(walkoffs).toBeGreaterThan(20);
    expect(homers).toBeGreaterThan(5);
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

describe("win expectancy and WPA (D-135)", () => {
  it("reads sensibly and ends every game at 0 or 1", () => {
    expect(winExp(1, true, 0, 0, 0)).toBeCloseTo(0.5, 6);
    expect(winExp(9, false, 1, 0, 1)).toBe(1);
    expect(winExp(9, true, 0, 0, 1)).toBeGreaterThan(winExp(5, true, 0, 0, 1));
    expect(winExp(9, false, 2, 7, -1)).toBeGreaterThan(winExp(9, false, 2, 0, -1));
    for (let o = 0; o < 3; o++) for (let b = 0; b < 8; b++) for (const d of [-30, -3, 0, 3, 30]) {
      const v = winExp(7, o % 2 === 0, o, b, d);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    let wpaSum = 0, wpaAbs = 0;
    for (let i = 0; i < 60; i++) {
      const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `we-${i}`, recordPlayByPlay: true, recordSplits: true });
      const last = r.pbp!.filter((e) => e.we !== undefined).at(-1)!;
      expect(last.we).toBe(r.winner === "home" ? 1 : 0);
      for (const t of [r.away, r.home]) for (const l of [...t.batting, ...t.pitching]) { wpaSum += l.wpa ?? 0; wpaAbs += Math.abs(l.wpa ?? 0); }
    }
    // What a batter gains, the pitcher loses.
    expect(Math.abs(wpaSum)).toBeLessThan(1e-9);
    expect(wpaAbs).toBeGreaterThan(30);
  });

  it("RE24 adds up to the runs scored, less what each half starts with", () => {
    let gap = 0, n = 0, sum = 0;
    for (let i = 0; i < 80; i++) {
      const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `re-${i}`, recordSplits: true });
      for (const t of [r.away, r.home]) {
        const re = t.batting.reduce((a, l) => a + (l.re24 ?? 0), 0);
        sum += re + t.pitching.reduce((a, l) => a + (l.re24 ?? 0), 0);
        const halves = t.lineScore.filter(Number.isFinite).length;
        gap += re - (t.runs - halves * RUN_EXP[0]!);
        n++;
      }
    }
    // Steals, wild pitches and outs on the bases move run expectancy outside plate appearances: a small share.
    expect(Math.abs(gap / n)).toBeLessThan(0.35);
    expect(Math.abs(sum)).toBeLessThan(1e-6);
  });

  it("recording WPA changes no result", () => {
    const base = { away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: "same" };
    const a = simulateGame(base), b = simulateGame({ ...base, recordSplits: true, recordPlayByPlay: true });
    expect([b.away.runs, b.home.runs, b.innings]).toEqual([a.away.runs, a.home.runs, a.innings]);
  });
});
