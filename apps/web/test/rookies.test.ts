import { describe, expect, it } from "vitest";
import type { Card, Pool } from "@prime/draft";
import type { SeasonState } from "@prime/season";
import type { LeagueSave } from "../src/game/model.js";
import { callUpMoment, firstsOfDay, isRookie } from "../src/game/rookies.js";

const rookie = { id: "smithjo01-1990", person: "smithjo01", year: 1990, name: "Joe Smith", pos: "SS", bio: { debut: 1990 } } as unknown as Card;
const vet = { id: "olderbo01-1990", person: "olderbo01", year: 1990, name: "Bo Older", pos: "1B", bio: { debut: 1980 } } as unknown as Card;
const pool = { byId: new Map([[rookie.id, rookie], [vet.id, vet]]) } as unknown as Pool;
const save = { id: "L", seasonNo: 1, history: [], moments: [], news: [], clubs: [{ id: "c0", name: "Akron Streetcars", human: true }, { id: "c1", name: "Canton Gales", human: false }] } as unknown as LeagueSave;
const st = (bat: Record<string, { H: number; HR: number }>) => ({ bat, pit: {} }) as unknown as SeasonState;
const day = [{ g: { day: 3, away: "c1", home: "c0" }, r: { away: { batting: [], pitching: [] }, home: { batting: [{ id: `${rookie.id}@c0` }, { id: `${vet.id}@c0` }], pitching: [] } } }] as never;

describe("rookie moments (D-185)", () => {
  it("knows a rookie: his debut season", () => {
    expect(isRookie(rookie, save)).toBe(true);
    expect(isRookie(vet, save)).toBe(false);
  });

  it("is a rookie once: a season here makes him a veteran (D-205)", () => {
    const line = { person: rookie.person, card: rookie.id, name: rookie.name, club: "c0", war: 3, line: "" };
    const kept = (n: number, players: unknown[]) => ({ ...save, seasonNo: n, history: [{ n: 1, players }] }) as unknown as LeagueSave;
    expect(isRookie(rookie, kept(2, [line]))).toBe(false);
    // Somebody else's season, or his own while it is still this one (the archive is written before the next begins), takes nothing away.
    expect(isRookie(rookie, kept(2, [{ ...line, person: vet.person }]))).toBe(true);
    expect(isRookie(rookie, kept(1, [line]))).toBe(true);
  });

  it("finds a people's rookie's first hit and first homer, once", () => {
    const before = st({});
    const after = st({ [`${rookie.id}@c0`]: { H: 2, HR: 1 }, [`${vet.id}@c0`]: { H: 1, HR: 0 } });
    const f = firstsOfDay(save, pool, before, after, day);
    expect(f.moments.map((m) => m.kind).sort()).toEqual(["hit", "hr"]);
    expect(f.moments[0]!.vs).toBe("c1");
    expect(f.moments[0]!.day).toBe(3);
    expect(f.news[0]!.text).toContain("Canton Gales");
    const again = firstsOfDay({ ...save, moments: f.moments }, pool, after, st({ [`${rookie.id}@c0`]: { H: 3, HR: 2 } }), day);
    expect(again.moments).toHaveLength(0);
  });

  it("leaves CPU clubs' rookies alone, and records a call-up", () => {
    const cpu = { ...save, clubs: save.clubs.map((c) => ({ ...c, human: false })) } as LeagueSave;
    expect(firstsOfDay(cpu, pool, st({}), st({ [`${rookie.id}@c0`]: { H: 1, HR: 0 } }), day).moments).toHaveLength(0);
    const m = callUpMoment(save, pool, 0, rookie.id)!;
    expect(m.kind).toBe("callup");
    expect(m.text).toContain("Akron Streetcars");
    expect(callUpMoment({ ...save, moments: [m] }, pool, 0, rookie.id)).toBeNull();
  });
});
