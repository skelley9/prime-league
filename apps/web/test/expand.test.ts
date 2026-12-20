import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { cpuBuild, newLeague, simPostAll, simulate, startSeason } from "../src/game/league.js";
import { nextSeason } from "../src/game/history.js";
import { maxLoss, movedName, offseason, planExpansion, protectedOf, relocate, runExpansion } from "../src/game/expand.js";
import { environment, isLegal, leaguePool } from "../src/game/rules.js";
import type { LeagueSave, Place } from "../src/game/model.js";
import { mergeLeague } from "../src/online/merge.js";

const dir = buildDir();
function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}
const ok = <T,>(x: T | { error: string }): T => { if (x && typeof x === "object" && "error" in x) throw new Error((x as { error: string }).error); return x as T; };
const akron: Place = { kind: "town", name: "Akron", state: "OH", lat: 41.08, lon: -81.52, elev: 1000, temp: 70, humidity: 65, windMph: 2, windFrom: 230 };

describe.skipIf(!dir)("moving clubs and adding new ones (D-188)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);
  let settings = fromPreset("standard", "Grow League");
  settings = setPath(settings, "season.games", 20);
  settings = setPath(settings, "basics.teams", 6);
  settings = setPath(settings, "basics.divisions", 0);
  settings = setPath(settings, "playoffs.teams", 2);
  settings = setPath(settings, "playoffs.rounds", [3]);
  const pool = dir ? leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread) : (null as never);
  const offseasonSave = (): LeagueSave => {
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "gx1" });
    save = cpuBuild({ ...save, clubs: save.clubs.map((c) => ({ ...c, human: false })) }, pool, data.teams);
    save = { ...save, clubs: save.clubs.map((c, i) => ({ ...c, human: i === 0 })) };
    expect(offseason(save).ok).toBe(false);
    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, 999).save;
    save = simPostAll(save, pool, data).save;
    return nextSeason(save, pool, { rebuildCpu: false });
  };

  it("a club moves to a new town, takes its name, and remembers the old one", () => {
    const save = offseasonSave();
    expect(offseason(save).ok).toBe(true);
    const c = save.clubs[1]!;
    const out = ok(relocate(save, c.id, akron, movedName(c, "Akron")));
    const moved = out.clubs[1]!;
    expect(moved.home?.name).toBe("Akron");
    expect(moved.name.startsWith("Akron ")).toBe(true);
    expect(moved.formerly?.[0]).toMatchObject({ name: c.name, until: 1 });
    expect(out.news[0]!.text).toMatch(/^RELOCATION: the .* (move to|for) Akron, OH and become the Akron /);
    expect("error" in relocate(save, c.id, akron, save.clubs[2]!.name)).toBe(true);
  });

  it("an expansion draft: protected players stay, no club loses too many, every club is legal", () => {
    const save = offseasonSave();
    const planned = ok(planExpansion(save, 2, 6, 15));
    const prot = new Map(planned.clubs.map((c) => [c.id, protectedOf(planned, pool, c)]));
    const out = ok(runExpansion(planned, pool, data.teams, data.parks));
    expect(out.clubs).toHaveLength(8);
    expect(out.settings.basics.teams).toBe(8);
    expect(out.expansion).toBeUndefined();
    const log = out.expansionLog!.at(-1)!;
    expect(log.season).toBe(2);
    expect(log.picks.length).toBeGreaterThanOrEqual(10);
    const limit = maxLoss(planned);
    for (const c of planned.clubs) {
      const gone = log.picks.filter((p) => p.from === c.id);
      expect(gone.length).toBeLessThanOrEqual(limit);
      for (const p of gone) expect(prot.get(c.id)!.has(p.card)).toBe(false);
      // A person's protected players stay (a CPU club over the cap may still re-shape its roster after, as every offseason).
      if (c.human) for (const id of prot.get(c.id)!) expect(Object.values(out.clubs.find((x) => x.id === c.id)!.slots)).toContain(id);
    }
    // CPU clubs, new and old, are filled and legal; the person's club has holes to fill in the draft room.
    for (let i = 1; i < out.clubs.length; i++) expect(isLegal(out, i, pool), out.clubs[i]!.name).toBe(true);
    expect(out.news[0]!.text).toMatch(/^EXPANSION: .* grows to 8 clubs/);
    // And the new league plays.
    const next = simulate(startSeason(out, pool, data), pool, data, 3).save;
    expect(next.season!.clubs).toHaveLength(8);
    // An expanded copy is further along than one that isn't.
    expect(mergeLeague(save, out, "x").clubs).toHaveLength(8);
  });
});
