/**
 * Saves (D-097): every league lives in this browser's IndexedDB, saved after
 * every action, with box scores in their own store. A save carries a version
 * and `migrate` brings old saves forward, so an update never loses a league.
 * A league also travels as a save code (gzip + base64 of its JSON) that can be
 * copied and pasted on another device. The league server, when it comes,
 * implements the same `SaveStore`.
 */
import { SAVE_VERSION, type LeagueSave, type MyPark } from "./model.js";
import type { StoredGame } from "./league.js";

export interface LeagueSummary {
  id: string;
  name: string;
  phase: LeagueSave["phase"];
  updated: number;
  clubs: number;
  you: string[];
  day: number;
  games: number;
  champion?: string;
}

export interface SaveStore {
  list(): Promise<LeagueSummary[]>;
  load(id: string): Promise<LeagueSave | null>;
  save(s: LeagueSave): Promise<void>;
  remove(id: string): Promise<void>;
  putGames(g: StoredGame[]): Promise<void>;
  game(key: string): Promise<StoredGame | null>;
  /** The person's park library (unlimited; shared by every league on this device). */
  parks(): Promise<MyPark[]>;
  savePark(p: MyPark): Promise<void>;
  removePark(id: string): Promise<void>;
}

export function summarize(s: LeagueSave): LeagueSummary {
  const st = s.season;
  return {
    id: s.id, name: s.name, phase: s.phase, updated: s.updated, clubs: s.clubs.length, you: s.clubs.filter((c) => c.human).map((c) => c.name),
    day: st?.games[st.games.length - 1]?.day ?? 0, games: s.settings.season.games,
    champion: s.post?.champion !== undefined ? s.clubs[s.post.champion]?.name : undefined,
  };
}

/** Old saves forward, one version at a time. Add a step here whenever LeagueSave changes shape. */
const STEPS: Record<number, (s: Record<string, unknown>) => Record<string, unknown>> = {
  // 0 -> 1: saves before versioning had no news list.
  0: (s) => ({ ...s, news: (s.news as unknown[]) ?? [], v: 1 }),
  // 1 -> 2 (D-100): new settings. An old league keeps its roster as built (no
  // pitcher limit) and its manual calendar (a scheduled one would sim weeks of
  // games the moment it opened); scouting shows real stats, the new default.
  1: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>;
    return {
      ...s, v: 2,
      settings: {
        ...st,
        roster: { maxPitchers: 0, ...st.roster },
        draft: { scouting: "stats", ...st.draft },
        season: { advance: "manual", ...st.season },
      },
    };
  },
};

export function migrate(raw: unknown): LeagueSave {
  let s = raw as Record<string, unknown>;
  if (!s || typeof s !== "object" || !("clubs" in s) || !("settings" in s)) throw new Error("That isn't a league save.");
  let v = typeof s.v === "number" ? s.v : 0;
  if (v > SAVE_VERSION) throw new Error("This save comes from a newer version of the game. Update the app to open it.");
  while (v < SAVE_VERSION) {
    const step = STEPS[v];
    if (!step) throw new Error(`No way to update a version ${v} save.`);
    s = step(s);
    v = s.v as number;
  }
  return s as unknown as LeagueSave;
}

// --- IndexedDB ---------------------------------------------------------------

const DB = "prime-league";
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("leagues")) db.createObjectStore("leagues", { keyPath: "id" });
      if (!db.objectStoreNames.contains("index")) db.createObjectStore("index", { keyPath: "id" });
      if (!db.objectStoreNames.contains("games")) db.createObjectStore("games", { keyPath: "key" });
      if (!db.objectStoreNames.contains("parks")) db.createObjectStore("parks", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Couldn't open the save database."));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out: T | undefined;
    const r = fn(t);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error ?? new Error("Save failed."));
    t.onabort = () => reject(t.error ?? new Error("Save was cancelled (is the device out of space?)."));
  }));
}

class IdbStore implements SaveStore {
  async list() {
    const rows = (await tx<LeagueSummary[]>(["index"], "readonly", (t) => t.objectStore("index").getAll())) ?? [];
    return rows.sort((a, b) => b.updated - a.updated);
  }
  async load(id: string) {
    const raw = await tx<unknown>(["leagues"], "readonly", (t) => t.objectStore("leagues").get(id));
    return raw ? migrate(raw) : null;
  }
  async save(s: LeagueSave) {
    await tx(["leagues", "index"], "readwrite", (t) => { t.objectStore("leagues").put(s); t.objectStore("index").put(summarize(s)); });
  }
  async remove(id: string) {
    await tx(["leagues", "index", "games"], "readwrite", (t) => {
      t.objectStore("leagues").delete(id);
      t.objectStore("index").delete(id);
      t.objectStore("games").delete(IDBKeyRange.bound(`${id}:`, `${id};`));
    });
  }
  async putGames(g: StoredGame[]) {
    if (!g.length) return;
    await tx(["games"], "readwrite", (t) => { const os = t.objectStore("games"); for (const x of g) os.put(x); });
  }
  async game(key: string) {
    return (await tx<StoredGame>(["games"], "readonly", (t) => t.objectStore("games").get(key))) ?? null;
  }
  async parks() {
    const rows = (await tx<MyPark[]>(["parks"], "readonly", (t) => t.objectStore("parks").getAll())) ?? [];
    return rows.sort((a, b) => b.updated - a.updated);
  }
  async savePark(p: MyPark) { await tx(["parks"], "readwrite", (t) => { t.objectStore("parks").put(p); }); }
  async removePark(id: string) { await tx(["parks"], "readwrite", (t) => { t.objectStore("parks").delete(id); }); }
}

/** When IndexedDB is missing (private mode in some browsers), leagues live in memory for this visit, and the app says so. */
class MemoryStore implements SaveStore {
  private leagues = new Map<string, LeagueSave>();
  private games = new Map<string, StoredGame>();
  async list() { return [...this.leagues.values()].map(summarize).sort((a, b) => b.updated - a.updated); }
  async load(id: string) { return this.leagues.get(id) ?? null; }
  async save(s: LeagueSave) { this.leagues.set(s.id, s); }
  async remove(id: string) { this.leagues.delete(id); for (const k of this.games.keys()) if (k.startsWith(`${id}:`)) this.games.delete(k); }
  async putGames(g: StoredGame[]) { for (const x of g) this.games.set(x.key, x); }
  async game(key: string) { return this.games.get(key) ?? null; }
  private lib = new Map<string, MyPark>();
  async parks() { return [...this.lib.values()].sort((a, b) => b.updated - a.updated); }
  async savePark(p: MyPark) { this.lib.set(p.id, p); }
  async removePark(id: string) { this.lib.delete(id); }
}

export let persistent = true;

export async function makeStore(): Promise<SaveStore> {
  try {
    if (typeof indexedDB === "undefined") throw new Error("no IndexedDB");
    await open();
    return new IdbStore();
  } catch {
    persistent = false;
    return new MemoryStore();
  }
}

// --- Save codes ----------------------------------------------------------------

const toB64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function exportCode(s: LeagueSave): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(s));
  if (typeof CompressionStream === "undefined") return `PL1J.${toB64(bytes)}`;
  const gz = new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  return `PL1Z.${toB64(gz)}`;
}

export async function importCode(code: string): Promise<LeagueSave> {
  const t = code.trim();
  if (t.startsWith("{")) return migrate(JSON.parse(t));
  const [tag, body] = [t.slice(0, 4), t.slice(5).replace(/\s+/g, "")];
  if (tag === "PL1J") return migrate(JSON.parse(new TextDecoder().decode(fromB64(body))));
  if (tag === "PL1Z") {
    const text = await new Response(new Blob([fromB64(body) as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    return migrate(JSON.parse(text));
  }
  throw new Error("That doesn't look like a save code. It should start with PL1Z.");
}
