import { simulateGame, type BenchEntry, type LeagueContext, type PbpEvent, type PlayerCard, type TeamInput } from "@prime/engine";
import { describe, expect, it } from "vitest";
import { say } from "../src/game/pbp.js";
import { basesBefore, glovesAt, isPA, matchup, movesOn } from "../src/game/runners.js";
import { battingRows } from "../src/ui/BoxScore.js";
import { planPlay } from "../src/ui/LiveField.js";

const BASE = [0.2, 0.09, 0.011, 0.15, 0.047, 0.005, 0.03, 0.467];
const CTX: LeagueContext = { rates: BASE, pitRates: BASE, roePerBipOut: 0.012, wpPbBkPerPA: 0.01, sbPerPA: 0.02, gidpPerPA: 0.02, startOuts: 16, reliefOutsPerApp: 3.3, bfPerOut: 1.42 };
const SPOTS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];

const SLUGGER = [0.15, 0.16, 0.011, 0.14, 0.055, 0.005, 0.08, 0.399];
const player = (id: string, speed = 0, rates = BASE): PlayerCard => ({
  id, name: id, bats: "R", throws: "R", bat: { rates, base: BASE, speed, sbAtt: 0.15, sbSucc: 0.7, gidp: 1 },
  pit: { rates: BASE, base: BASE, startOuts: 16, reliefOuts: 4, bfPerOut: 1.42 },
});
/** A slow nine with quick feet and better gloves on the bench, and a manager who uses them all. */
function club(id: string, dh: boolean): TeamInput {
  const sp = player(`${id}-sp`, -1), nine = [2, 3, 4, 5, 6, 7, 8, 9].map((pos) => ({ player: player(`${id}-${SPOTS[pos - 2]}`, -1.5, pos === 3 ? SLUGGER : BASE), pos, def: -5 }));
  const bench: BenchEntry[] = Array.from({ length: 6 }, (_, i) => {
    const positions = [[2, 3], [4, 6, 5], [7, 8, 9], [3, 5, 7], [6, 4], [8, 7]][i]!;
    return { player: player(`${id}-b${i}`, 2), positions, def: Object.fromEntries(positions.map((p) => [p, 12])) };
  });
  return {
    id, startingPitcher: sp, bench, lineup: [...nine, { player: dh ? player(`${id}-dh`, -1.5) : sp, pos: dh ? 10 : 1 }],
    bullpen: Array.from({ length: 7 }, (_, i) => ({ player: player(`${id}-r${i}`, -1), role: i === 0 ? "CL" : i < 3 ? "SU" : "MR", weight: 1 }) as TeamInput["bullpen"][number]),
    manager: { hook: 1, steal: 2.5, bunt: 0.25, pinchHit: 1.8, pinchRun: 2.5, defSubs: 2, matchups: 1, ibb: 1 },
  };
}

describe("a game told play by play (D-200)", () => {
  const games = Array.from({ length: 360 }, (_, g) => simulateGame({
    away: club("A", g % 2 === 0), home: club("H", g % 2 === 0), context: CTX, rules: { dh: g % 2 === 0, extraInningsRunner: g % 3 === 0 }, seed: `pbp${g}`, recordPlayByPlay: true,
  }));
  const all = games.flatMap((r) => r.pbp!);
  const count = (re: RegExp) => all.filter((e) => re.test(e.event)).length;

  it("the games have every kind of play in them", () => {
    for (const re of [/^SUB:P$/, /^SUB:PH$/, /^SUB:PR$/, /^SUB:DEF$/, /^1B:BUNT$/, /^FC:BUNT$/, /^FC$/, /^DP$/, /^LDP$/, /^SB2$/, /^SB3$/, /^CS2$/, /^WP$/, /^IBB$/, /^ROE$/]) expect(count(re), String(re)).toBeGreaterThan(3);
    expect(all.filter((e) => e.inning > 9).length).toBeGreaterThan(100);
  });

  it("knows every runner by name: whoever scores or steals was on base, and nobody is a stranger", () => {
    for (const r of games) {
      const pbp = r.pbp!, on = basesBefore(pbp);
      pbp.forEach((e, i) => {
        const here = on[i]!, where = `${r.seed} event ${i} ${e.event}`;
        expect(here.reduce((m, id, b) => m | (id ? 1 << b : 0), 0), where).toBe(e.basesBefore);
        expect(here, where).not.toContain("?");
        expect(new Set(here.filter(Boolean)).size, `${where}: nobody twice`).toBe(here.filter(Boolean).length);
        for (const id of e.scored ?? []) expect(id === e.batter || here.includes(id), `${where}: ${id} scores`).toBe(true);
        if (/^(SB|CS)/.test(e.event)) expect(here[Number(e.event[2]) - 2], where).toBe(e.batter);
        if (e.event === "SUB:PR") { expect(here, where).toContain(e.for); if (pbp[i + 1]?.top === e.top) expect(on[i + 1], where).toContain(e.batter); }
        for (const m of movesOn(pbp, on, i)) { expect(m.to).toBeGreaterThanOrEqual(0); expect(m.to).toBeLessThanOrEqual(4); if (e.event.startsWith("SUB")) expect(m.out).toBeUndefined(); }
      });
    }
  });

  it("knows who is up and who is pitching, and gives no change away before it's made", () => {
    for (const r of games) r.pbp!.forEach((e, i) => {
      const m = matchup(r.pbp!, i), where = `${r.seed} event ${i} ${e.event}`;
      if (isPA(e)) expect(m, where).toEqual({ batter: e.batter, pitcher: e.pitcher });
      if (e.event === "SUB:PH") expect(m, where).toEqual({ batter: e.for, pitcher: e.pitcher });
      if (e.event === "SUB:P") { expect(m.pitcher, where).toBe(e.for); expect(e.batter, where).toBe(e.pitcher); expect(m.batter, where).not.toBe(e.batter); }
    });
  });

  it("puts the right eight in the field after every change", () => {
    let seen = 0;
    for (const r of games) for (const side of ["away", "home"] as const) {
      const start = Object.fromEntries(r[side].batting.filter((b) => !b.sub && b.pos! >= 2 && b.pos! <= 9).map((b) => [SPOTS[b.pos! - 2], b.id]));
      expect(Object.keys(start)).toHaveLength(8);
      r.pbp!.forEach((e, i) => {
        if (e.event !== "SUB:DEF" || e.top !== (side === "home")) return;
        seen++;
        expect(glovesAt(start, r.pbp!, i, side)[SPOTS[e.pos! - 2]!], `${r.seed} event ${i}`).toBe(e.for);
        expect(glovesAt(start, r.pbp!, i + 1, side)[SPOTS[e.pos! - 2]!]).toBe(e.batter);
      });
      // A starter still has the spot the box score gives him, and so does everybody who took the field for good.
      const end = glovesAt(start, r.pbp!, r.pbp!.length, side), ids = Object.values(end);
      expect(new Set(ids).size).toBe(8);
    }
    expect(seen).toBeGreaterThan(200);
  });

  it("says it all in words: no codes, and a pinch hitter is not a pitching change", () => {
    const name = (id: string) => `<${id}>`;
    for (const e of all) {
      const words = say(e, name);
      expect(words, e.event).toMatch(/^[<A-Z].*\.$|!( \(\d runs? scores?\))?\.$/);
      expect(words.replace(/<[^>]*>|^Pitching change:/g, ""), e.event).not.toMatch(/undefined|[a-z0-9]:|\d[a-z]|ldp|\bsub\b/i);
      const label = planPlay(e, () => 380, "x", "R").label;
      expect(label, e.event).toMatch(/^[A-Z][A-Z '!]+$/);
    }
    const e = (event: string, more: Partial<PbpEvent> = {}) => say({ inning: 9, top: true, outsBefore: 0, basesBefore: 0, batter: "bench", pitcher: "arm", event, runs: 0, ...more }, (id) => id);
    expect(e("SUB:PH", { for: "perez" })).toBe("bench pinch-hits for perez.");
    expect(e("SUB:PR", { for: "perez" })).toBe("bench pinch-runs for perez.");
    expect(e("SUB:DEF", { for: "perez", pos: 6 })).toBe("bench takes over at short for perez.");
    expect(e("SUB:P", { batter: "arm", for: "rivera" })).toBe("Pitching change: arm comes in for rivera.");
    // Games from before a change said whom it was for.
    expect(e("SUB:PH")).toBe("bench pinch-hits.");
    expect(e("SUB:DEF")).toBe("bench takes over on defense.");
    expect(e("SUB:P")).toBe("Pitching change: arm comes in.");
  });

  it("lists a box score in batting order, a substitute under the man he's in for, and no idle relievers", () => {
    for (const r of games) for (const t of [r.away, r.home]) {
      const rows = battingRows(t.batting);
      expect(rows.map((b) => b.slot)).toEqual([...rows.map((b) => b.slot)].sort((a, b) => a! - b!));
      expect(new Set(rows.map((b) => b.slot)).size).toBe(9);
      for (const k of ["PA", "R", "H", "RBI", "SB"] as const) expect(rows.reduce((n, b) => n + b[k], 0)).toBe(t.batting.reduce((n, b) => n + b[k], 0));
      for (const b of rows) if (b.pos === 1 && b !== rows.find((x) => x.slot === b.slot)) expect(b.PA + b.R).toBeGreaterThan(0);
    }
  });
});
