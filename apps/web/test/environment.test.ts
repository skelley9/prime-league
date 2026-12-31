/** The world a league plays in (D-197): the all-time average for new leagues, and old leagues kept in the one they were made in. */
import { describe, expect, it } from "vitest";
import { AVERAGE_SEASON } from "@prime/draft";
import { consequences, FIELD_BY_PATH, forNewLeague, fromPreset, PRESETS, setPath } from "@prime/league";
import type { Env, GameData } from "../src/data/load.js";
import { environment } from "../src/game/rules.js";
import { SAVE_VERSION } from "../src/game/model.js";
import { migrate } from "../src/game/store.js";

const env = (year: number, dh: boolean): Env => ({ rates: [year], pitRates: [year], pitcherBatRates: [0.5], roePerBipOut: 0.02, wpPbBkPerPA: 0.01, sbPerPA: 0.01, gidpPerPA: 0.02, startOuts: 16, reliefOutsPerApp: 3, bfPerOut: 1.4, rPerG: 4.85, dh });
const envs: GameData["envs"] = { 1968: { AL: env(1968, false), NL: env(1968, false) }, 2019: { AL: env(2019, true), NL: env(2019, false) } };

describe("a league's environment (D-197)", () => {
  it("a new league plays in the average season since 1947, with no data file needed for it", () => {
    const s = fromPreset("standard", "New");
    expect(s.rules.environment).toBe("average");
    const e = environment(s, {});
    expect(e.ctx).toBe(AVERAGE_SEASON.context);
    expect(e.rPerG).toBe(AVERAGE_SEASON.runsPerGame);
    expect(e.label).toBe("the average season since 1947");
    expect(e.target).toBe("ref");
    expect(consequences(s).join(" ")).toContain("the average big-league season since 1947");
    // Without the DH pitchers bat like the pitchers of those seasons.
    expect(environment(setPath(s, "rules.dh", false), {}).ctx.pitcherBatRates![0]).toBeGreaterThan(0.3);
  });

  it("every preset names its world", () => {
    for (const p of PRESETS) {
      const s = fromPreset(p.id, "x");
      expect(["average", "season"], p.id).toContain(s.rules.environment);
    }
  });

  it("a league made before keeps the 2019 American League it was priced and played in", () => {
    const s = { ...fromPreset("standard", "Old"), rules: { ...fromPreset("standard", "Old").rules, environment: "neutral" as const } };
    const old = { v: 8, id: "old", name: "Old", settings: s, clubs: [], created: 1, updated: 1, phase: "build", seasonNo: 1, history: [], news: [] };
    const now = migrate(structuredClone(old));
    expect(now.v).toBe(SAVE_VERSION);
    expect(now.settings).toEqual(s);
    expect(consequences(now.settings).join(" ")).toContain("the 2019 American League");
    const e = environment(now.settings, envs);
    expect(e.ctx.rates).toEqual([2019]);
    expect(e.year).toBe(2019);
    expect(e.target).toBe("ref");
    // No DH: the National League of that year, as before.
    expect(environment({ ...now.settings, rules: { ...now.settings.rules, dh: false } }, envs).ctx.rates).toEqual([2019]);
  });

  it("an old league keeps its price list; a new league like it gets today's prices and world", () => {
    const now = fromPreset("standard", "Old"), old = { ...now, economy: { ...now.economy, scale: "sim" as const, cap: 180 }, rules: { ...now.rules, environment: "neutral" as const, dh: false } };
    expect(now.economy.scale).toBe("value");
    expect(migrate({ v: 8, clubs: [], settings: structuredClone(old) }).settings.economy.scale).toBe("sim");
    const like = forNewLeague(old);
    expect([like.economy.scale, like.rules.environment]).toEqual(["value", "average"]);
    // What its people chose stays.
    expect([like.economy.cap, like.rules.dh]).toEqual([180, false]);
    // A world picked in a new league is kept, and so is a real season's.
    expect(forNewLeague({ ...now, rules: { ...now.rules, environment: "neutral" } }).rules.environment).toBe("neutral");
    expect(forNewLeague({ ...old, rules: { ...old.rules, environment: "season", environmentYear: 1930 } }).rules).toMatchObject({ environment: "season", environmentYear: 1930 });
    // The first price list is on the settings page only for leagues that have it.
    expect(FIELD_BY_PATH.get("economy.scale")!.choices!.filter((c) => !c.old).map((c) => c.value)).toEqual(["value", "card"]);
  });

  it("a real season is that league's own that year; one there's no data for gets the nearest (D-201)", () => {
    const s = setPath(setPath(setPath(fromPreset("standard", "68"), "rules.environment", "season"), "rules.environmentYear", 1968), "rules.environmentLeague", "NL");
    const e = environment(s, envs);
    expect([e.year, e.label, e.target]).toEqual([1968, "the 1968 National League", { lg: "NL", year: 1968 }]);
    expect(consequences(s).join(" ")).toContain("the world of the 1968 National League");
    // The DH is the league's own rule: it no longer decides whose season it is.
    expect(environment(setPath(s, "rules.dh", false), envs).target).toEqual(e.target);
    // Years and leagues nobody has (a save edited by hand).
    expect(environment(setPath(s, "rules.environmentYear", 1970), envs).target).toEqual({ lg: "NL", year: 1968 });
    expect(environment(setPath(setPath(s, "rules.environmentYear", 2019), "rules.environmentLeague", "NN2"), envs).target).toEqual({ lg: "AL", year: 2019 });
  });

  it("a league under way stays in the season it really played in (D-201)", () => {
    const old = (environmentYear: number, dh: boolean, environment = "season") => {
      const s = structuredClone(fromPreset("standard", "Old")) as unknown as { rules: Record<string, unknown> };
      s.rules = { ...s.rules, environment, environmentYear, dh };
      delete s.rules.environmentLeague;
      const now = migrate({ v: 10, clubs: [], settings: s });
      expect(now.v).toBe(SAVE_VERSION);
      return [now.settings.rules.environment, now.settings.rules.environmentYear, now.settings.rules.environmentLeague];
    };
    // Twelve seasons had data: a league got the nearest, and its league by the DH.
    expect(old(1943, false)).toEqual(["season", 1950, "AL"]);
    expect(old(1884, false)).toEqual(["season", 1894, "NL"]);
    expect(old(1908, false)).toEqual(["season", 1908, "AL"]);
    expect(old(1998, false)).toEqual(["season", 2000, "NL"]);
    expect(old(1998, true)).toEqual(["season", 2000, "AL"]);
    // A year halfway between two went to the earlier one, but for 2024.
    expect(old(1910, false)).toEqual(["season", 1908, "AL"]);
    expect(old(2024, true)).toEqual(["season", 2025, "AL"]);
    // Everyone else plays where they did, whatever year their settings happened to say.
    expect(old(2019, true, "average")).toEqual(["average", 2019, "AL"]);
    expect(old(2019, true, "neutral")).toEqual(["neutral", 2019, "AL"]);
  });

  it("a new league like an old real one gets its own season's scoring (D-201)", () => {
    const old = fromPreset("realseason", "1943"), rules = { ...old.rules, environment: "season" as const, environmentYear: 1950, environmentLeague: "AL" };
    const like = forNewLeague({ ...old, real: { mode: "join", year: 1943, lg: "NN2", team: "" }, rules });
    expect(like.rules).toMatchObject({ environment: "season", environmentYear: 1943, environmentLeague: "NN2" });
    // A season nobody plays in isn't carried along, so it doesn't count as something they changed.
    expect(forNewLeague({ ...fromPreset("standard", "x"), rules: { ...fromPreset("standard", "x").rules, environmentYear: 2019 } })).toEqual(fromPreset("standard", "x"));
  });
});
