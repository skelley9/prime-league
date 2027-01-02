import { describe, expect, it } from "vitest";
import type { Card } from "@prime/draft";
import { eraOf, kitOf, lookOf, recordCareers, signature } from "../src/game/avatar.js";
import { BROWN } from "../src/game/looks.js";
import { fieldSprite, portrait, PORTRAIT, FIELD } from "../src/game/sprite.js";

const card = (over: Partial<Card>): Card => ({
  id: "x", person: "p1", year: 1927, name: "Test Player", bats: "R", throws: "R", pos: "RF", lg: "AL", war: 3, salary: 5, twoWay: false,
  stints: [["NYA", "AL", 150]], posG: { RF: 150 }, line: { hr: 10, sb: 5 }, pa: 600, ...over,
} as Card);

describe("the little players (D-180)", () => {
  it("dress by era and mark the season's signature", () => {
    expect(eraOf(1875)).toBe("pioneer");
    expect(eraOf(1977)).toBe("seventies");
    expect(eraOf(2022)).toBe("modern");
    const slugger = signature(card({ year: 1927, line: { hr: 60, sb: 7 } }));
    expect(slugger.items).toContain("pinetar");
    const runner = signature(card({ year: 1982, line: { hr: 10, sb: 130 } }));
    expect(runner.items).toContain("dirt");
    const ace = signature(card({ year: 2001, pos: "P", ip: 249, pline: { so: 372 }, war: 9 }));
    expect(ace.items).toEqual(expect.arrayContaining(["flame", "star"]));
    expect(lookOf(card({ year: 1880 })).collar).toBe("bib");
    expect(lookOf(card({ pos: "C", posG: { C: 120 } })).cap).toBe("backwards");
    expect(lookOf(card({ year: 2010, pos: "P" })).role).toBe("pitch");
  });

  it("keep one face per person across seasons, and use only the leagues' documented makeup for tone", () => {
    const a = lookOf(card({ year: 1930, person: "q" })), b = lookOf(card({ year: 1935, person: "q", id: "y" }));
    expect(a.skin).toBe(b.skin);
    // Every Negro Leagues player is dealt brown tones and dark hair, segregated-era major leaguers the lighter half (D-204).
    const SK = ["#f3d2b8", "#e8b892", "#d49d74", "#b97c52", "#8e5b3a", "#603c27"];
    for (let i = 0; i < 200; i++) {
      const nl = lookOf(card({ person: `n${i}`, lg: "NN2", year: 1938 }));
      expect(SK.indexOf(nl.skin)).toBeGreaterThanOrEqual(3);
      expect(["#17120e", "#2e1f16"]).toContain(nl.hair);
      const ml = lookOf(card({ person: `m${i}`, lg: "AL", year: 1925 }));
      expect(SK.indexOf(ml.skin)).toBeLessThanOrEqual(2);
    }
    // A player who also played in the Negro Leagues keeps that look in his major-league seasons.
    const nlCard = card({ person: "j", lg: "NN2", year: 1945 }), mlCard = card({ person: "j", lg: "NL", year: 1949, id: "z" });
    expect(lookOf(mlCard, [nlCard, mlCard]).skin).toBe(lookOf(nlCard, [nlCard, mlCard]).skin);
  });

  it("draw the players people know the way they looked, and claim nothing about the rest (D-204)", () => {
    const SK = ["#f3d2b8", "#e8b892", "#d49d74", "#b97c52", "#8e5b3a", "#603c27"], MID = ["#dca77f", "#d49d74", "#ca9169"];
    for (const id of ["aaronha01", "henderi01", "gibsobo01", "griffke02", "clemero01", "bettsmo01", "walkefl01"]) {
      expect(BROWN.has(id), id).toBe(true);
      expect(SK.indexOf(lookOf(card({ person: id, lg: "AL", year: id === "walkefl01" ? 1884 : 1985 })).skin), id).toBeGreaterThanOrEqual(3);
    }
    for (const id of ["ryanno01", "mantlmi01", "troutmi01"]) expect(BROWN.has(id), id).toBe(false);
    for (let i = 0; i < 60; i++) expect(MID).toContain(lookOf(card({ person: `u${i}`, lg: "AL", year: 1990 })).skin);
    // Made-up players are dealt from the whole palette.
    const made = new Set(Array.from({ length: 120 }, (_, i) => lookOf(card({ person: `g${i}`, year: 2020, dyn: { gen: true } as unknown as NonNullable<Card["dyn"]> })).skin));
    expect([...made].sort()).toEqual([...SK].sort());
    // Every line of the list is a Lahman id, once.
    expect([...BROWN].every((x) => /^[a-z.'-]{3,7}\d\d$/.test(x))).toBe(true);
  });

  it("look the same in a league that holds one season of a career (D-204)", () => {
    // Forty people with a Negro Leagues season, then the majors; and forty whose careers began before 1947.
    const both = Array.from({ length: 40 }, (_, i) => [card({ person: `r${i}`, lg: "NN2", year: 1945 }), card({ person: `r${i}`, lg: "NL", year: 1949, id: `r${i}b` })]);
    const old = Array.from({ length: 40 }, (_, i) => [card({ person: `o${i}`, lg: "AL", year: 1940 }), card({ person: `o${i}`, lg: "AL", year: 1950, id: `o${i}b` })]);
    recordCareers([...both, ...old].map(([first]) => ({ person: first!.person, from: first!.year, negro: first!.lg === "NN2" })));
    for (const [first, late] of [...both, ...old] as [Card, Card][]) {
      expect(lookOf(late, [late]).skin).toBe(lookOf(first, [first, late]).skin);
      expect(lookOf(late).hair).toBe(lookOf(first, [first, late]).hair);
    }
  });

  it("paint inside their grids, in every pose", () => {
    for (const y of [1875, 1905, 1927, 1955, 1977, 1986, 1995, 2005, 2021]) for (const pos of ["P", "C", "SS"] as const) {
      const l = lookOf(card({ year: y, pos, person: `${y}${pos}`, bats: pos === "SS" ? "L" : "R" }));
      const k = kitOf("NYA", y);
      const runs = portrait(l, k);
      expect(runs.length).toBeGreaterThan(50);
      for (const [x, yy, w] of runs) { expect(x).toBeGreaterThanOrEqual(0); expect(x + w).toBeLessThanOrEqual(PORTRAIT.w); expect(yy).toBeLessThan(PORTRAIT.h); }
      for (const pose of ["stand", "run1", "run2", "bat", "swing", "pitch", "throw", "catch", "crouch"] as const) {
        for (const [x, yy, w] of fieldSprite(l, k, pose, true)) { expect(x + w).toBeLessThanOrEqual(FIELD.w); expect(yy).toBeLessThan(FIELD.h); }
      }
    }
  });

  it("never wear a cap the color of their face, which looks like no cap at all (D-199)", () => {
    const kit = { ...kitOf("x", 1990), cap: "#E39A6B", brim: "#E39A6B", letters: "#ffffff", jersey: "#ffffff", pants: "#ffffff" };
    const near = (a: string, b: string) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
    for (let i = 0; i < 60; i++) {
      const l = lookOf(card({ person: `c${i}`, pos: "P", year: 2010 }));
      // Row 6 is the brim, just above the face.
      for (const [, y, , col] of portrait(l, kit)) if (y === 6 && l.cap === "modern") expect(col === "#1b1d1a" || near(col, l.skin) >= 80, `${col} over ${l.skin}`).toBe(true);
    }
    // A cap nothing like the face is left alone.
    const l = lookOf(card({ person: "c1", pos: "P", year: 2010 }));
    expect(portrait(l, { ...kit, cap: "#1e3b2f", brim: "#1e3b2f" }).some((r) => r[3] === "#1e3b2f")).toBe(true);
  });
});
