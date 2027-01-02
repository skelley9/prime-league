/** The park a real club called home, and what it was called then (D-208). */
import { describe, expect, it } from "vitest";
import type { TeamSeason } from "@prime/draft";
import type { RealPark } from "@prime/parks";
import { homePark, parkName, parkOfClub, parkSpecOf, parkThen, parkWords } from "../src/game/parks.js";

const club = (year: number, park: string | undefined, parkId?: string, lg = "AL") => ({ year, lg, id: "AAA", name: "Somewhere Nine", franch: "AAA", won: {}, players: 25, park, parkId }) as unknown as TeamSeason;
const row = (key: string, name: string, from: number, to: number, league: "mlb" | "nel" = "mlb") => ({ key, name, from, to, league, games: 700, f: { R: 1, HR: 1, "1B": 1, "2B": 1, "3B": 1, K: 1, BB: 1 } }) as RealPark;
const CATALOG = [
  row("BOS07-1910", "Fenway Park", 1912, 1919), row("BOS07-1980", "Fenway Park", 1980, 1989),
  row("NYC16-1920", "Yankee Stadium", 1923, 1929), row("NYC16-1990", "Yankee Stadium", 1990, 1999),
  row("CIN08-1970", "Cinergy Field", 1970, 1979), row("WAS09-1940", "Griffith Stadium", 1940, 1949), row("WAS09-1940n", "Griffith Stadium", 1940, 1948, "nel"),
  row("KAN05-1940n", "Ruppert Stadium", 1940, 1949, "nel"),
];

describe("a real club's park (D-208)", () => {
  it("is found by its code, in that decade or the nearest one it has", () => {
    // The record books call it "Fenway Park II" and the catalog "Fenway Park": by name alone the Red Sox had no park.
    expect(homePark(club(1986, "Fenway Park II", "BOS07"), CATALOG)?.key).toBe("BOS07-1980");
    expect(homePark(club(1925, "Fenway Park I", "BOS07"), CATALOG)?.key).toBe("BOS07-1910");
    expect(homePark(club(1975, "Fenway Park II", "BOS07"), CATALOG)?.key).toBe("BOS07-1980");
    expect(homePark(club(1875, "South End Grounds I", "BOS01"), CATALOG)).toBeUndefined();
  });

  it("is the Negro Leagues' row of a shared park for a Negro Leagues club", () => {
    expect(homePark(club(1943, "Griffith Stadium", "WAS09", "NN2"), CATALOG)?.key).toBe("WAS09-1940n");
    expect(homePark(club(1943, "Griffith Stadium", "WAS09"), CATALOG)?.key).toBe("WAS09-1940");
    // No code on file: by name, if the years fit.
    expect(homePark(club(1942, "Ruppert Stadium", undefined, "NAL"), CATALOG)?.key).toBe("KAN05-1940n");
    expect(homePark(club(1925, "Ruppert Stadium", undefined, "NAL"), CATALOG)).toBeUndefined();
  });

  it("goes by the name it had that year", () => {
    const at = (t: TeamSeason) => parkThen(t, homePark(t, CATALOG));
    expect(at(club(1975, "Riverfront Stadium", "CIN08", "NL"))).toBe("Riverfront Stadium");
    expect(at(club(1927, "Yankee Stadium I", "NYC16"))).toBe("Yankee Stadium");
    expect(at(club(1986, "Fenway Park II", "BOS07"))).toBe("Fenway Park");
    // Two parks in one season: the one most games were played in.
    expect(at(club(1985, "Fenway Park II / Braves Field", "BOS07"))).toBe("Fenway Park");
    expect(parkThen(club(1872, undefined))).toBe("");
  });

  it("reads right in a sentence", () => {
    expect(["Polo Grounds", "Polo Grounds IV", "Astrodome", "Oakland-Alameda County Coliseum", "Palace of the Fans", "Dyckman Oval"].map(parkWords)).toEqual(["the Polo Grounds", "the Polo Grounds IV", "the Astrodome", "the Oakland-Alameda County Coliseum", "the Palace of the Fans", "the Dyckman Oval"]);
    expect(["Fenway Park", "Yankee Stadium", "Ebbets Field", "Baker Bowl", "The Ballpark at Arlington", "Lot Park"].map(parkWords)).toEqual(["Fenway Park", "Yankee Stadium", "Ebbets Field", "Baker Bowl", "the Ballpark at Arlington", "Lot Park"]);
  });

  it("keeps its name where nobody kept its numbers, and plays like any other", () => {
    const old = parkOfClub(club(1876, "23rd Street Grounds", "CHI01", "NL"), CATALOG);
    expect([old, parkName(old), parkSpecOf(old, CATALOG).name]).toEqual([{ kind: "neutral", name: "23rd Street Grounds" }, "23rd Street Grounds", "23rd Street Grounds"]);
    expect(parkOfClub(club(1975, "Riverfront Stadium", "CIN08", "NL"), CATALOG)).toEqual({ kind: "real", key: "CIN08-1970", name: "Riverfront Stadium" });
    const none = parkOfClub(club(1872, undefined), CATALOG);
    expect([none, parkName(none), parkSpecOf(none, CATALOG).name]).toEqual([{ kind: "neutral" }, "Neutral park", "Neutral Grounds"]);
  });
});
