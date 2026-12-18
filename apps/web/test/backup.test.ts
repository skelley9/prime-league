import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromPreset } from "@prime/league";
import { SAVE_VERSION, type LeagueSave } from "../src/game/model.js";
import { makeStore } from "../src/game/store.js";

// Node has no localStorage: a plain one for what backup.ts remembers.
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() };

// A tiny stand-in for the league server: the `leagues` and `boxes` tables, queried the way backup.ts queries them.
type Row = Record<string, unknown>;
const tables: { leagues: Row[]; boxes: Row[]; [k: string]: Row[] } = { leagues: [], boxes: [] };
function query(table: string) {
  let rows = () => tables[table]!;
  const filters: ((r: Row) => boolean)[] = [];
  let op: { kind: "select" | "update" | "insert" | "delete"; value?: Row } = { kind: "select" };
  let single = false;
  const pick = (r: Row) => (r.save && typeof r.save === "object" ? { ...r, updated: (r.save as Row).updated } : r);
  const run = () => {
    const hit = rows().filter((r) => filters.every((f) => f(r)));
    if (op.kind === "update") { for (const r of hit) Object.assign(r, op.value); return { data: hit.map(pick), error: null }; }
    if (op.kind === "insert") {
      if (rows().some((r) => r.id === op.value!.id)) return { data: null, error: { code: "23505", message: "duplicate" } };
      rows().push({ ...op.value }); return { data: [op.value], error: null };
    }
    if (op.kind === "delete") { tables[table] = rows().filter((r) => !hit.includes(r)); return { data: null, error: null }; }
    return single ? { data: hit[0] ? pick(hit[0]) : null, error: hit[0] ? null : { message: "none" } } : { data: hit.map(pick), error: null };
  };
  const b = {
    select: () => b,
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b; },
    like: (k: string, v: string) => { const p = v.replace(/%$/, ""); filters.push((r) => String(r[k]).startsWith(p)); return b; },
    single: () => { single = true; return b; },
    update: (v: Row) => { op = { kind: "update", value: v }; return b; },
    insert: (v: Row) => { op = { kind: "insert", value: v }; return b; },
    delete: () => { op = { kind: "delete" }; return b; },
    then: (ok: (x: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
  };
  return b;
}
const boxes: { league: string; key: string }[] = [];
vi.mock("../src/online/cloud.js", () => ({
  sb: async () => ({ from: query }),
  myLeagues: async () => [],
  fetchLeague: async () => { throw new Error("not used"); },
  putBoxes: async (league: string, rows: { key: string }[]) => { for (const r of rows) boxes.push({ league, key: r.key }); },
  loadBoxes: async () => [],
}));
const { backupId, backupLeague, dropBackup, syncAccount } = await import("../src/online/backup.js");

const me = { id: "u1", email: "", name: "Ann", color: 0 };
const save = (id: string, updated: number, name = "Test League"): LeagueSave => {
  const settings = fromPreset("standard", name);
  return { v: SAVE_VERSION, id, name, settings, presetId: "standard", created: 1, updated, phase: "build", seasonNo: 1, history: [], clubs: [{ id: "c0", name: "Club", abbr: "CLB", human: true, manager: "Ann", style: "balanced", color: 0, slots: {} }], news: [], active: 0 } as unknown as LeagueSave;
};

describe("account backup (D-140)", () => {
  beforeEach(() => { tables.leagues = []; tables.boxes = []; boxes.length = 0; localStorage.clear(); });

  it("a signed-in sync sends every offline league, and a cleared browser gets them all back", async () => {
    const device = await makeStore();
    await device.save(save("A", 100));
    await device.save(save("B", 200));
    const sent = await syncAccount(device, me);
    expect(sent).toMatchObject({ sent: 2, restored: 0, failed: 0 });
    // Private rows, owned by the account, with a code no invite lookup can match.
    for (const r of tables.leagues) {
      expect(r.owner).toBe("u1");
      expect(String(r.id).startsWith("bk:")).toBe(true);
      expect(String(r.code)).not.toBe(String(r.code).toUpperCase());
    }
    // History cleared: a new, empty store. Sign in, and both leagues come back.
    const fresh = await makeStore();
    expect(await fresh.list()).toHaveLength(0);
    const back = await syncAccount(fresh, me);
    expect(back).toMatchObject({ restored: 2, failed: 0 });
    expect((await fresh.list()).map((x) => x.id).sort()).toEqual(["A", "B"]);
    // Nothing more to do on a second sync.
    expect(await syncAccount(fresh, me)).toMatchObject({ sent: 0, restored: 0 });
  });

  it("the newer copy wins in both directions; online leagues aren't backed up as private rows", async () => {
    const device = await makeStore();
    await device.save(save("A", 100));
    await syncAccount(device, me);
    // Changed here: sent up.
    await device.save(save("A", 150, "Renamed"));
    expect(await syncAccount(device, me)).toMatchObject({ sent: 1 });
    expect(tables.leagues.find((r) => r.id === backupId("A"))!.name).toBe("Renamed");
    // Changed on another device: brought down.
    await backupLeague({ ...save("A", 300, "From the phone") }, me);
    expect(await syncAccount(device, me)).toMatchObject({ restored: 1 });
    expect((await device.load("A"))!.name).toBe("From the phone");
    // An online league already lives on the server.
    await device.save({ ...save("O", 500), online: { id: "O", code: "ABC234", owner: "u1", version: 1 } });
    await syncAccount(device, me);
    expect(tables.leagues.some((r) => r.id === backupId("O"))).toBe(false);
  });

  it("box scores ride along, and deleting a league removes its backup", async () => {
    const device = await makeStore();
    await device.save(save("A", 100));
    await device.putGames([{ key: "A:r:0", summary: { day: 1, away: "c0", home: "c1", awayRuns: 3, homeRuns: 2 }, box: { away: { batting: [], pitching: [] }, home: { batting: [], pitching: [] } } } as never]);
    await syncAccount(device, me);
    expect(boxes).toEqual([{ league: "bk:A", key: "A:r:0" }]);
    await dropBackup("A");
    expect(tables.leagues).toHaveLength(0);
  });
});
