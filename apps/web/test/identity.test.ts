import { describe, expect, it } from "vitest";
import { fieldSvg, NEUTRAL } from "@prime/parks";
import type { ClubSave, LeagueSave, Place } from "../src/game/model.js";
import { headline, personaFervor, PERSONAS, sceneOf, uniformOf } from "../src/game/identity.js";
import { moveTown, parkForPlace } from "../src/game/place.js";
import { mergeLeague } from "../src/online/merge.js";

const club = (extra: Partial<ClubSave> = {}): ClubSave => ({ id: "c0", name: "Gopher Prairie Signalmen", abbr: "GPS", human: true, manager: "Ann", style: "power", color: 0, slots: {}, ...extra } as ClubSave);
const town: Place = { kind: "custom", name: "Gopher Prairie", lat: 45, lon: -95, elev: 1200, temp: 76, humidity: 55, windMph: 6, windFrom: 200, pop: 40000 };

describe("club identity (D-150)", () => {
  it("a persona shifts fan fervor but stays on 0-100, and none leaves it alone", () => {
    expect(personaFervor(undefined, 37)).toBe(37);
    for (const p of PERSONAS) for (const fv of [0, 25, 50, 75, 100]) {
      const v = personaFervor(p.id, fv);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
    // Lovable losers hold their crowd through a bad year; a powerhouse's crowd turns.
    expect(personaFervor("lovable", 20)).toBeGreaterThan(personaFervor("powerhouse", 20));
  });

  it("headlines are the same on every device and fill in the club", () => {
    const c = club({ home: town, identity: { persona: "cursed", nickname: "Signals" } });
    const s = { w: 30, l: 50, gb: 18, place: 6, clubs: 6, phase: "season" as const };
    const a = headline(c, s, "1|5"), b = headline(c, s, "1|5");
    expect(a).toEqual(b);
    expect(a.mood).toBe("cold");
    expect(a.head).not.toMatch(/\{[CNTR]\}/);
    expect(headline(c, { ...s, champion: true, phase: "done" }, "x").head).toMatch(/CURSE BROKEN/);
  });

  it("the local paper knows the season has begun, in every persona's voice (D-204)", () => {
    for (const persona of [undefined, ...PERSONAS.map((p) => p.id)]) for (let k = 0; k < 12; k++) {
      const c = club({ home: town, identity: persona ? { persona } : undefined }), at = (w: number, l: number) => headline(c, { w, l, gb: 1, place: 3, clubs: 6, phase: "season" }, `1|${k}`);
      expect([at(0, 0).mood, at(1, 2).mood, at(5, 0).mood, at(6, 3).mood]).toEqual(["pre", "early", "early", "hot"]);
      expect(`${at(1, 2).head} ${at(1, 2).fans}`).not.toMatch(/\{|undefined|camp|opener/);
    }
  });

  it("the local paper knows when the season is over, in every persona's voice (D-200)", () => {
    const s = { w: 73, l: 89, gb: 13, place: 6, clubs: 6 };
    for (const persona of [undefined, ...PERSONAS.map((p) => p.id)]) for (let k = 0; k < 6; k++) {
      const c = club({ home: town, identity: persona ? { persona } : undefined });
      const seen = (x: Partial<Parameters<typeof headline>[1]>) => headline(c, { ...s, phase: "post", ...x }, `1|${k}`);
      expect(seen({}).mood).toBe("missed");
      expect(seen({ october: "alive" }).mood).toBe("alive");
      expect(seen({ october: "beaten" }).mood).toBe("beaten");
      expect(seen({ phase: "done" }).mood).toBe("missed");
      expect(seen({ phase: "done", october: "alive", champion: true }).mood).toBe("champ");
      for (const x of [seen({}), seen({ october: "alive" }), seen({ october: "beaten" })]) expect(`${x.head} ${x.fans}`).not.toMatch(/\{|undefined|still in it/);
    }
  });

  it("a uniform from someone else's save can't carry anything but colors", () => {
    const u = uniformOf(club({ identity: { uniform: { home: "url(javascript:alert(1))", road: "#123456" } as never } }));
    expect(u.home).toMatch(/^#[0-9a-f]{6}$/i);
    expect(u.road).toBe("#123456");
    expect(u.pattern).toBe("piping");
  });

  it("a town's scene comes from the town, and a park built there draws it", () => {
    expect(sceneOf({ ...town, scene: "desert" })).toBe("desert");
    expect(sceneOf({ ...town, elev: 6000 })).toBe("mountains");
    expect(sceneOf({ ...town, pop: 2_000_000 })).toBe("downtown");
    const park = parkForPlace({ ...town, scene: "waterfront" });
    expect(park.spec.look?.setting).toBe("waterfront");
    for (const setting of ["town", "downtown", "waterfront", "farm", "desert", "woods", "mountains"] as const) {
      expect(fieldSvg({ ...NEUTRAL, look: { setting } }, { width: 300 })).toMatch(/^<svg/);
    }
  });

  it("moving town carries a built park into the new town's air", () => {
    const built = parkForPlace(town);
    const choice = { kind: "custom" as const, name: built.name, spec: built.spec, libId: built.id };
    const moved = moveTown(town, choice, { ...town, name: "Leadville", elev: 10200 });
    expect(moved.kind === "custom" && moved.spec.altitude).toBe(10200);
    expect(moved.kind === "custom" && moved.name).toBe("Leadville Field");
  });

  it("a person's identity edits sync online like the rest of their club", () => {
    const base = { id: "L", name: "T", phase: "build", updated: 1, news: [], clubs: [club({ uid: "ann" })], online: { id: "L", code: "ABC234", owner: "ann", version: 3 } } as unknown as LeagueSave;
    const mine = { ...base, clubs: [club({ uid: "ann", identity: { persona: "dynasty", motto: "Again" } })] };
    const theirs = { ...base, online: { ...base.online!, version: 4 } };
    expect(mergeLeague(mine, theirs, "ann").clubs[0]!.identity).toEqual({ persona: "dynasty", motto: "Again" });
  });
});
