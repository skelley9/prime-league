import { describe, expect, it } from "vitest";
import { fromPreset } from "@prime/league";
import type { GameSummary } from "@prime/season";
import type { ClubSave, LeagueSave, Place } from "../src/game/model.js";
import type { SeasonRecord } from "../src/game/history.js";
import { divOf, flagged, geoDivisions, goingIn, headToHead, miles, pairKey, rivalries, rivalryOf, rivalsOf, seasonDivisions, setRivalry, walkOff } from "../src/game/rivals.js";
import { homeless, homesFor, townOpen, townsForOpeningDay, unplaced, whereabouts } from "../src/game/homes.js";
import { mergeLeague } from "../src/online/merge.js";
import type { Places, RealPlace } from "../src/data/places.js";

const town = (name: string, state: string, lat: number, lon: number, pop = 200000): Place => ({ kind: "town", name, state, lat, lon, elev: 500, temp: 72, humidity: 60, windMph: 5, windFrom: 180, pop });
const TOWNS: Place[] = [
  town("Seattle", "WA", 47.6, -122.3), town("Tacoma", "WA", 47.25, -122.44), town("Denver", "CO", 39.74, -104.99),
  town("Chicago", "IL", 41.88, -87.63), town("Boston", "MA", 42.36, -71.06), town("Miami", "FL", 25.76, -80.19),
];

function league(n: number, homes: (Place | undefined)[], divisions = 2): LeagueSave {
  const settings = fromPreset("standard", "Rivals");
  settings.basics.teams = n;
  settings.basics.divisions = divisions;
  settings.basics.divisionsBy = "geography";
  const clubs = Array.from({ length: n }, (_, i): ClubSave => ({
    id: `c${i}`, name: `Club${i} Nick${i}`, abbr: `C${i}`, human: i === 0, manager: "x", style: "balanced", color: i,
    park: { kind: "neutral" }, ...(homes[i] ? { home: homes[i] } : {}), slots: {}, orderStyle: "modern", tactics: { hook: 1, steal: 1, bunt: 0 },
  }));
  return { v: 1, id: "L", name: "L", presetId: "standard", settings, dataset: "t", seed: "s", created: 0, updated: 0, clubs, phase: "build", active: 0, news: [], seasonNo: 1, history: [] } as LeagueSave;
}

const game = (away: string, home: string, ar: number, hr: number, innings = 9, ls?: [number[], number[]]): GameSummary =>
  ({ day: 0, away, home, awayRuns: ar, homeRuns: hr, innings, wp: null, lp: null, sv: null, seed: "x", ...(ls ? { ls } : {}) }) as GameSummary;

describe("rivalries (D-183)", () => {
  it("measures distance on the globe", () => {
    expect(miles(TOWNS[4]!, town("New York", "NY", 40.71, -74.0))).toBeGreaterThan(180);
    expect(miles(TOWNS[4]!, town("New York", "NY", 40.71, -74.0))).toBeLessThan(200);
  });

  it("doesn't tell who won a game before it has been watched (D-208)", () => {
    const g = (a: string, h: string, ar: number, hr: number) => game(a, h, ar, hr);
    const s = { ...league(2, [TOWNS[0], TOWNS[1]]), phase: "season" } as LeagueSave;
    s.history = [{ n: 1, standings: [], h2h: { "c0|c1": [5, 3, 1] } } as unknown as SeasonRecord];
    s.seasonNo = 2;
    // c0 wins, c1 wins, c1 wins, and a playoff game that c0 wins.
    s.season = { games: [g("c0", "c1", 3, 1), g("c1", "c0", 4, 2), g("c0", "c1", 0, 2)], schedule: [], next: 0, standings: [] } as unknown as LeagueSave["season"];
    s.post = { series: [], round: 0, state: { games: [g("c1", "c0", 1, 6)] } } as unknown as LeagueSave["post"];
    s.settings.season.games = 0;
    const r = rivalryOf(s, "c0", "c1")!, at = (key: string, after = false) => { const x = goingIn(s, r, key, after); return [x.now.w, x.now.l, x.all.w, x.all.l]; };
    expect([r.now.w, r.now.l, r.all.w, r.all.l]).toEqual([2, 2, 7, 5]);
    expect([at("L:r:0"), at("L:r:0", true), at("L:r:2"), at("L:r:2", true)]).toEqual([[0, 0, 5, 3], [1, 0, 6, 3], [1, 1, 6, 4], [1, 2, 6, 5]]);
    expect([at("L:p:0"), at("L:p:0", true)]).toEqual([[1, 2, 6, 5], [2, 2, 7, 5]]);
    // Seen from the other dugout.
    const back = goingIn(s, rivalryOf(s, "c1", "c0")!, "L:r:2");
    expect([back.now.w, back.now.l, back.all.w, back.all.l]).toEqual([1, 1, 4, 6]);
  });

  it("splits divisions by the map: west and east, or four quadrants", () => {
    const two = geoDivisions(TOWNS.map((home) => ({ home })), 2)!;
    expect(two.names).toEqual(["West", "East"]);
    expect(two.of.slice(0, 3)).toEqual([0, 0, 0]);
    expect(two.of.slice(3)).toEqual([1, 1, 1]);
    const eight = [...TOWNS, town("San Diego", "CA", 32.7, -117.2), town("Atlanta", "GA", 33.75, -84.39)];
    const four = geoDivisions(eight.map((home) => ({ home })), 4)!;
    expect(four.names).toEqual(["Northwest", "Southwest", "Northeast", "Southeast"]);
    expect(four.of[0]).toBe(0); // Seattle: northwest
    expect(four.of[6]).toBe(1); // San Diego: southwest
    expect(four.of[4]).toBe(2); // Boston: northeast
    expect(four.of[5]).toBe(3); // Miami: southeast
    for (let k = 0; k < 4; k++) expect(four.of.filter((x) => x === k)).toHaveLength(2);
    // Too few homes: club order.
    expect(geoDivisions([{ home: TOWNS[0] }, {}, {}, {}], 2)).toBeNull();
  });

  it("sets the divisions at Opening Day and reads them back", () => {
    const save = { ...league(6, TOWNS), divs: undefined };
    const divs = seasonDivisions(save)!;
    const started = { ...save, divs };
    expect(divOf(started, 0)).toBe(divOf(started, 1)); // Seattle and Tacoma
    expect(divOf(started, 0)).not.toBe(divOf(started, 4)); // Seattle and Boston
    const ordered = league(6, TOWNS);
    ordered.settings.basics.divisionsBy = "order";
    expect(seasonDivisions(ordered)).toBeUndefined();
    expect(divOf(ordered, 3)).toBe(1); // club order: index % divisions
  });

  it("finds walk-offs and close games, head to head", () => {
    expect(walkOff(game("a", "b", 3, 4, 9, [[1, 0, 0, 0, 0, 2, 0, 0, 0], [0, 0, 1, 0, 0, 0, 2, 0, 1]]))).toBe(true);
    expect(walkOff(game("a", "b", 3, 5, 9, [[1, 0, 0, 0, 0, 2, 0, 0, 0], [0, 0, 1, 0, 0, 0, 4, 0]]))).toBe(false);
    const h = headToHead([game("c0", "c1", 3, 4), game("c1", "c0", 8, 1), game("c0", "c1", 2, 1, 11)]);
    const k = pairKey("c0", "c1");
    expect(h[k]).toEqual([1, 2, 2]);
  });

  it("makes neighbors rivals, names them for their towns, and orients records", () => {
    const save = league(6, TOWNS, 0);
    const r = rivalryOf(save, "c0", "c1")!;
    expect(r.tier).not.toBeNull();
    expect(r.name).toBe("The Seattle-Tacoma Series");
    expect(r.dist).toBeLessThan(30);
    expect(rivalryOf(save, "c0", "c5")).toBeUndefined(); // Seattle and Miami: no
    const same = league(2, [town("Springfield", "IL", 39.8, -89.65), town("Springfield", "IL", 39.81, -89.6)], 0);
    expect(rivalryOf(same, "c0", "c1")!.name).toBe("The Springfield Crosstown Classic");
  });

  it("heats up with close games, races and playoff meetings, and cools with time", () => {
    const save = league(6, TOWNS, 0);
    const before = rivalries(save).find((x) => x.key === pairKey("c3", "c4"))?.heat ?? 0;
    const meet = (n: number): SeasonRecord => ({
      n, ended: 0, games: 162, pennant: "c3", awards: [], leaders: [], lg: { rpg: 4.5, avg: 0.25, era: 4 },
      standings: [{ club: "c3", name: "", abbr: "", manager: "", human: false, color: 0, w: 95, l: 67, rs: 0, ra: 0 }, { club: "c4", name: "", abbr: "", manager: "", human: false, color: 0, w: 94, l: 68, rs: 0, ra: 0 }],
      h2h: { [pairKey("c3", "c4")]: [10, 9, 9] },
      meetings: [{ a: "c3", b: "c4", winner: "c4", round: 1, winsA: 3, winsB: 4, bestOf: 7, final: true }],
    });
    const hot = { ...save, history: [meet(1)] };
    const r = rivalryOf(hot, "c4", "c3")!;
    expect(r.heat).toBeGreaterThan(before + 35);
    expect(r.all).toEqual({ w: 9, l: 10, close: 9 });
    expect(r.series[0]!.distance).toBe(true);
    expect(r.name).toContain("October Grudge");
    // The same meeting four seasons ago counts for less.
    const old = { ...save, history: [meet(1), ...[2, 3, 4, 5].map((n) => ({ ...meet(n), h2h: {}, meetings: [], standings: [] }))] };
    expect(rivalries(old).find((x) => x.key === pairKey("c3", "c4"))!.heat).toBeLessThan(r.heat / 2);
  });

  it("calls it a War only once there is bad blood inside a division (D-205)", () => {
    // Two clubs of the east, too far apart for a neighbors' name.
    const save = league(6, TOWNS, 2), k = pairKey("c4", "c5"), of = (s: LeagueSave) => rivalries(s).find((x) => x.key === k)!;
    expect(of(save).name).toBe("The Nick5-Nick4 Rivalry");
    const year = (n: number): SeasonRecord => ({ n, ended: 0, games: 162, pennant: "c4", awards: [], leaders: [], lg: { rpg: 4.5, avg: 0.25, era: 4 }, h2h: { [k]: [10, 9, 12] },
      standings: ["c4", "c5"].map((club, i) => ({ club, name: "", abbr: "", manager: "", human: false, color: 0, w: 95 - i, l: 67 + i, rs: 0, ra: 0 })) });
    const sore = { ...save, history: [1, 2, 3, 4, 5].map(year) };
    expect(of(sore).heat).toBeGreaterThanOrEqual(55);
    expect(of(sore).name).toBe("The Nick5-Nick4 War");
  });

  it("calls few games a rivalry: hot ones, picked ones, and friends' clubs (D-205)", () => {
    const tags = (s: LeagueSave) => rivalries(s).filter((r) => flagged(s, r)).map((r) => r.key);
    // Neighbors in a division are; a division's other pairs only simmer after a year of close games.
    const save = { ...league(6, TOWNS, 2), history: [{ n: 1, standings: [], h2h: { [pairKey("c0", "c2")]: [7, 7, 10], [pairKey("c3", "c4")]: [6, 8, 10] } } as unknown as SeasonRecord] };
    expect(tags(save)).toEqual([pairKey("c0", "c1")]);
    expect(rivalryOf(save, "c0", "c2")!.tier).toBe("Simmering");
    expect(tags({ ...save, clubs: save.clubs.map((c, i) => (i ? c : setRivalry(c, { pick: "c5" }))) })).toContain(pairKey("c0", "c5"));
    // Two people's clubs are, unless the league is full of people.
    const people = (k: number) => ({ ...save, clubs: save.clubs.map((c, i): ClubSave => (i < k ? { ...c, human: true, manager: `M${i}` } : c)) });
    expect(tags(people(3))).toEqual(expect.arrayContaining([pairKey("c0", "c2"), pairKey("c1", "c2")]));
    expect(tags(people(6)).length).toBeLessThan(6);
  });

  it("lets a manager pick, name, or keep only their own rivals", () => {
    let save = league(6, TOWNS, 0);
    save = { ...save, clubs: save.clubs.map((c, i) => (i === 0 ? setRivalry(c, { pick: "c5" }) : c)) };
    expect(rivalryOf(save, "c0", "c5")!.picked).toBe(true);
    save = { ...save, clubs: save.clubs.map((c, i) => (i === 0 ? setRivalry(setRivalry(c, { mode: "mine" }), { name: ["c5", "The Long Haul"] }) : c)) };
    const mine = rivalsOf(save, 0);
    expect(mine.map((r) => save.clubs[r.b]!.id)).toEqual(["c5"]);
    expect(mine[0]!.name).toBe("The Long Haul");
    save = { ...save, clubs: save.clubs.map((c, i) => (i === 0 ? setRivalry(c, { unpick: "c5" }) : c)) };
    expect(rivalsOf(save, 0)).toHaveLength(0);
  });

  it("gives CPU clubs real towns near the people's club and renames them for it", () => {
    const save = league(4, [TOWNS[3], undefined, undefined, undefined], 0);
    const real = (name: string, state: string, lat: number, lon: number, pop: number): RealPlace => ({ kind: "p", name, state, lat, lon, elev: 600, pop, temp: 72, humidity: 60, dayTemp: 78, windMph: 5, windFrom: 200, windAvg: 8, station: "", stationKm: 0, key: name });
    const all = [real("Evanston", "IL", 42.04, -87.69, 75000), real("Milwaukee", "WI", 43.04, -87.91, 570000), real("Indianapolis", "IN", 39.77, -86.16, 880000), real("Detroit", "MI", 42.33, -83.05, 630000), real("Phoenix", "AZ", 33.45, -112.07, 1600000)];
    const places: Places = { version: "t", all, byKey: new Map(all.map((p) => [p.key, p])) };
    const out = homesFor(save, places, "near", true);
    const towns = out.clubs.slice(1).map((c) => c.home?.name);
    expect(towns).toContain("Evanston"); // the crosstown neighbor
    expect(towns).not.toContain("Phoenix");
    expect(out.clubs[1]!.name).toBe(`${out.clubs[1]!.home!.name} Nick1`);
    expect(out.clubs[0]).toBe(save.clubs[0]);
    expect(rivalryOf(out, "c0", out.clubs.find((c) => c.home?.name === "Evanston")!.id)?.name).toBe("The Chicago-Evanston Series");
  });

  it("a CPU club nobody placed gets a town on Opening Day and keeps its name (D-196)", () => {
    const real = (name: string, state: string, lat: number, lon: number, pop: number): RealPlace => ({ kind: "p", name, state, lat, lon, elev: 600, pop, temp: 72, humidity: 60, dayTemp: 78, windMph: 5, windFrom: 200, windAvg: 8, station: "x", stationKm: 5, key: `${name}:${state}` });
    const all = [real("Milwaukee", "WI", 43.04, -87.91, 570000), real("Indianapolis", "IN", 39.77, -86.16, 880000), real("Detroit", "MI", 42.33, -83.05, 630000), real("Phoenix", "AZ", 33.45, -112.07, 1600000), real("Boston", "MA", 42.36, -71.06, 650000)];
    const places: Places = { version: "t", all, byKey: new Map(all.map((p) => [p.key, p])) };
    const save = league(4, [TOWNS[3]]);
    expect([homeless(save).length, whereabouts(save)]).toEqual([3, "near the clubs that have one"]);
    const out = townsForOpeningDay(save, places);
    expect(homeless(out)).toEqual([]);
    expect(out.clubs.map((c) => c.name)).toEqual(save.clubs.map((c) => c.name));
    expect(out.clubs.slice(1).map((c) => c.home!.name).sort()).toEqual(["Detroit", "Indianapolis", "Milwaukee"]);
    expect(out.news[0]!.text).toMatch(/^The league map is set: the Nick1 in \w+, [A-Z]{2}; the Nick2 in /);
    // Everyone's placed: nothing to do, and nothing to say.
    expect(townsForOpeningDay(out, places)).toBe(out);
    // Nobody has a town to go by: big cities, all over.
    expect(whereabouts(league(4, []))).toBe("across the country");
    expect(homeless(townsForOpeningDay(league(4, []), places))).toEqual([]);
  });

  it("finds a home for a person's club nobody placed, and lets them pick their own after (D-204)", () => {
    const real = (name: string, state: string, lat: number, lon: number, pop: number): RealPlace => ({ kind: "p", name, state, lat, lon, elev: 600, pop, temp: 72, humidity: 60, dayTemp: 78, windMph: 5, windFrom: 200, windAvg: 8, station: "x", key: `${name}, ${state}` }) as RealPlace;
    const all = [real("Toledo", "OH", 41.65, -83.54, 270000), real("Milwaukee", "WI", 43.04, -87.91, 570000), real("Indianapolis", "IN", 39.77, -86.16, 880000), real("Detroit", "MI", 42.33, -83.05, 630000), real("Boston", "MA", 42.36, -71.06, 670000)];
    const places: Places = { version: "t", all, byKey: new Map(all.map((p) => [p.key, p])) };
    const before = league(4, []);
    const save: LeagueSave = { ...before, online: { code: "ABC123", owner: "kit" } as LeagueSave["online"], clubs: before.clubs.map((c, i): ClubSave => (i < 2 ? { ...c, human: true, uid: ["kit", "lou"][i]!, manager: ["Kit", "Lou"][i]!, name: ["Northside Streetcars", "Toledo Tomcats"][i]! } : c)) };
    expect(unplaced(save)).toHaveLength(4);
    const out = townsForOpeningDay(save, places);
    expect(unplaced(out)).toEqual([]);
    expect(out.clubs.map((c) => c.name)).toEqual(save.clubs.map((c) => c.name));
    // The Toledo Tomcats belong in Toledo, and nobody else does.
    expect(out.clubs.map((c) => c.home!.name === "Toledo")).toEqual([false, true, false, false]);
    expect(out.clubs.every((c) => c.home!.late === "dealt")).toBe(true);
    // The season is on: a town picked before Opening Day is set, one the league found isn't.
    const on: LeagueSave = { ...out, phase: "season" };
    expect(townOpen(on, on.clubs[1]!)).toBe(true);
    expect(townOpen(on, { ...on.clubs[1]!, home: TOWNS[0]! })).toBe(false);
    expect(townOpen(save, { ...save.clubs[1]!, home: TOWNS[0]! })).toBe(true);
    // A friend's copy from before Opening Day doesn't take the town away again, and their own pick stays.
    const met = mergeLeague(on, { ...save, updated: 5 }, "kit", ["@"]);
    expect(met.clubs.map((c) => c.home?.name)).toEqual(on.clubs.map((c) => c.home!.name));
    const own = { ...save, clubs: save.clubs.map((c, i) => (i === 1 ? { ...c, home: TOWNS[4]! } : c)) };
    expect(mergeLeague(own, on, "lou", ["@", "c1.home"]).clubs[1]!.home!.name).toBe("Boston");
    // Among real clubs there is no map to be on.
    const among = { ...save, clubs: save.clubs.map((c, i): ClubSave => (i > 1 ? { ...c, real: { year: 1927, id: "NYA", lg: "AL" } } : c)) };
    expect(unplaced(among)).toEqual([]);
  });

  it("makes two people's clubs rivals from the start, less so in a crowd (D-204)", () => {
    const people = (n: number, k: number) => { const s = league(n, [], 0); return { ...s, clubs: s.clubs.map((c, i): ClubSave => (i < k ? { ...c, human: true, manager: `M${i}` } : c)) }; };
    const three = people(6, 3), r = rivalryOf(three, "c0", "c2")!;
    expect([r.tier, r.reasons[0]]).toEqual(["Simmering", "M0 against M2"]);
    expect(rivalryOf(three, "c0", "c3")).toBeUndefined();
    // One person running two clubs is no feud.
    const self = { ...three, clubs: three.clubs.map((c, i) => (i === 2 ? { ...c, manager: "m0 " } : c)) };
    expect(rivalryOf(self, "c0", "c2")).toBeUndefined();
    expect(rivalryOf(self, "c1", "c2")!.tier).toBe("Simmering");
    expect(rivalryOf(people(12, 12), "c0", "c2")).toBeUndefined();
  });
});
