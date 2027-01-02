import { describe, expect, it } from "vitest";
import { buildDir } from "@prime/draft/node";
import { fromPreset, setPath } from "@prime/league";
import { cpuBuild, newLeague, simulate, startSeason } from "../src/game/league.js";
import { environment, leaguePool } from "../src/game/rules.js";
import { playDue } from "../src/game/server.js";
import { gameData } from "./gamedata.js";

const dir = buildDir();

describe.skipIf(!dir)("the league clock without a device (D-189)", () => {
  it("plays exactly the sim times that are due, the same days a member's device would", () => {
    const data = gameData();
    let settings = fromPreset("standard", "Night Owls");
    settings = setPath(settings, "season.games", 20);
    settings = setPath(settings, "basics.teams", 4);
    settings = setPath(settings, "basics.divisions", 0);
    settings = setPath(settings, "playoffs.teams", 2);
    settings = setPath(settings, "playoffs.rounds", [3]);
    settings = setPath(settings, "season.advance", "scheduled");
    settings = setPath(settings, "season.simsPerDay", 3);
    settings = setPath(settings, "season.simHours", [9, 15, 21]);
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "clk1" });
    save = cpuBuild({ ...save, clubs: save.clubs.map((c) => ({ ...c, human: false })) }, pool, data.teams);
    save = startSeason(save, pool, data);
    // The calendar started at 08:00 UTC on a UTC clock; a day later three sim times have passed.
    const start = Date.UTC(2026, 3, 1, 8);
    save = { ...save, clock: { start, done: 0, tz: 0 } };
    const day = 86_400_000;

    expect(playDue(save, pool, data, start + 30 * 60_000).days).toBe(0);
    const one = playDue(save, pool, data, start + day);
    expect(one.days).toBe(3);
    expect(one.save.clock!.done).toBe(3);
    expect(one.games.length).toBeGreaterThan(0);
    // The same seeded days a device catching up plays (Season.tsx).
    expect(one.save.season!.games).toEqual(simulate(save, pool, data, 3).save.season!.games);
    // Nothing more is owed until the next sim time.
    expect(playDue(one.save, pool, data, start + day + 60_000).days).toBe(0);

    // Weeks later the season and the playoffs are played out, and it stops there.
    const all = playDue(one.save, pool, data, start + 30 * day);
    expect(all.save.phase).toBe("done");
    expect(all.games.length).toBeGreaterThan(0);
  });
});
