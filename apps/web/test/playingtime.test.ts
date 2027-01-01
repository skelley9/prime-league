import { describe, expect, it } from "vitest";
import type { Card } from "@prime/draft";
import { fromPreset } from "@prime/league";
import { swapTime } from "../src/ui/PlayingTime.js";

const bat = (name: string, pa: number) => ({ id: name, name, year: 1999, pos: "LF", bat: {}, pa, stints: [] }) as unknown as Card;
const arm = (name: string, ip: number) => ({ id: name, name, year: 1999, pos: "P", pit: {}, ip, stints: [] }) as unknown as Card;

describe("what a signing does to the club's playing time (D-205)", () => {
  const s = fromPreset("standard", "Time");
  const roster = [...Array.from({ length: 9 }, (_, i) => bat(`Bat ${i}`, 560)), ...Array.from({ length: 8 }, (_, i) => arm(`Arm ${i}`, 150))];

  it("says both men's seasons, and how short the club would be", () => {
    // 9 hitters of 560 PA can play 6,300 at 125%; a season takes about 6,200.
    expect(swapTime(s, roster, bat("New Man", 332), roster[0]!)).toBe("He can take about 415 PA a season, against 700 for Bat 0. Your hitters would be about 185 PA short of a full season, and tired players fill the gap, about 10% worse.");
    expect(swapTime(s, roster, bat("New Man", 600), roster[0]!)).toContain("750 PA a season, against 700 for Bat 0. Your hitters still cover the season.");
    // Nobody bats more than an everyday man does, whatever he is allowed.
    expect(swapTime(s, roster, bat("New Man", 720), roster[0]!)).toContain("He can take about 750 PA a season");
    expect(swapTime(s, roster, arm("New Arm", 70), roster[9]!)).toMatch(/^He can pitch about 88 IP a season, against 188 for Arm 0\. Your pitchers would be about \d+ IP short/);
  });

  it("says nothing in a league with no playing-time limit", () => {
    expect(swapTime({ ...s, season: { ...s.season, usageCap: 0 } }, roster, bat("New Man", 332), roster[0]!)).toBe("");
  });
});
