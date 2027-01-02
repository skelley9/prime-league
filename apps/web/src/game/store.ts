/**
 * Saves (D-097): every league lives in this browser's IndexedDB, saved after
 * every action, with box scores in their own store. A save carries a version
 * and `migrate` brings old saves forward, so an update never loses a league.
 * A league also travels as a save code (gzip + base64 of its JSON) that can be
 * copied and pasted on another device. The league server, when it comes,
 * implements the same `SaveStore`.
 */
import { SAVE_VERSION, type LeagueSave, type MyPark, type Place } from "./model.js";
import type { StoredGame } from "./league.js";
import { table } from "@prime/season";
import { PRESETS } from "@prime/league";
import { dayShort } from "./opening.js";
import { slotsFor } from "./rules.js";
import { cpuManager } from "../online/merge.js";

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
  // D-101: what the league hub shows. Optional, so index rows written by older versions still list.
  preset?: string;
  season?: number;
  seasons?: number;
  /** The person's first club: pennant, record, place in the table. */
  mine?: { name: string; abbr: string; color: number; manager: string; w: number; l: number; rank: number; open: number; titles: number; allW: number; allL: number };
  /** One line on what to do next ("3 roster spots open", "Day 40 of 186"). */
  next?: string;
  teams?: number;
  cap?: number;
  pool?: string;
  /** An online league (D-191): whether this person is its commissioner, how many people run clubs in it, and the server's version this device has. */
  online?: { boss: boolean; people: number; version: number };
  /** What this row holds (`ROW`): a row written before the list learned something new is made again. */
  v?: number;
  /** When its season starts by itself (D-209), before it has. */
  opens?: number;
}
/** Raise it whenever `summarize` adds a field the list needs. */
const ROW = 4;

/** What a league's row says is next, with the day its season starts (D-209). */
export const nextLine = (s: LeagueSummary, now = Date.now()): string =>
  !s.opens ? s.next ?? "" : now >= s.opens ? "It's Opening Day: open it and play ball" : `${s.next ? `${s.next} · ` : ""}Opening Day ${dayShort(s.opens)}`;

export interface SaveStore {
  list(): Promise<LeagueSummary[]>;
  load(id: string): Promise<LeagueSave | null>;
  save(s: LeagueSave): Promise<void>;
  remove(id: string): Promise<void>;
  putGames(g: StoredGame[]): Promise<void>;
  game(key: string): Promise<StoredGame | null>;
  /** Every stored game whose key starts with `prefix` ("leagueId:r:" for the regular season). */
  games(prefix: string): Promise<StoredGame[]>;
  /** The person's park library (unlimited; shared by every league on this device). */
  parks(): Promise<MyPark[]>;
  savePark(p: MyPark): Promise<void>;
  removePark(id: string): Promise<void>;
  /** The person's own made-up towns (D-131), newest first. */
  towns(): Promise<MyTown[]>;
  saveTown(t: MyTown): Promise<void>;
  removeTown(id: string): Promise<void>;
}

/** A made-up town in the library: a place with an id and when it was last changed. */
export type MyTown = Place & { id: string; updated: number };

/**
 * Whose clubs "mine" means in an online league (D-191): the account last
 * signed in on this device. Kept across visits, so the list is right before
 * the sign-in is checked (and offline).
 */
const UID = "pl-uid";
export function rememberMe(uid: string | null): boolean {
  try {
    if (!uid || localStorage.getItem(UID) === uid) return false;
    localStorage.setItem(UID, uid);
    return true;
  } catch { return false; }
}
const whoAmI = (): string | null => { try { return localStorage.getItem(UID); } catch { return null; } };

export function summarize(s: LeagueSave, uid: string | null = whoAmI()): LeagueSummary {
  const own = (c: LeagueSave["clubs"][number]) => c.human && (!s.online || !uid || c.uid === uid);
  const st = s.season;
  const day = st?.games[st.games.length - 1]?.day ?? 0;
  const champion = s.post?.champion !== undefined ? s.clubs[s.post.champion]?.name : s.phase === "done" && st ? s.clubs.find((c) => c.id === table(st)[0]?.club)?.name : undefined;
  const me = s.clubs.find(own);
  let mine: LeagueSummary["mine"];
  let next = "";
  const need = me ? slotsFor(s.settings, me).length : slotsFor(s.settings).length;
  if (me) {
    const t = st ? table(st) : [];
    const rank = t.findIndex((r) => r.club === me.id);
    const row = t[rank];
    const past = (s.history ?? []).map((h) => h.standings.find((x) => x.club === me.id)).filter((x) => !!x);
    mine = {
      name: me.name, abbr: me.abbr, color: me.color, manager: me.manager, w: row?.w ?? 0, l: row?.l ?? 0, rank: rank + 1,
      open: Math.max(0, need - Object.keys(me.slots).length),
      titles: (s.history ?? []).filter((h) => h.champion === me.id).length + (s.phase === "done" && champion === me.name ? 1 : 0),
      allW: past.reduce((n, x) => n + x!.w, 0) + (row?.w ?? 0), allL: past.reduce((n, x) => n + x!.l, 0) + (row?.l ?? 0),
    };
  }
  const lastDay = st?.schedule.length ? st.schedule[st.schedule.length - 1]!.day : 0;
  if (s.phase === "build") {
    const open = s.clubs.filter(own).reduce((n, c) => n + Math.max(0, need - Object.keys(c.slots).length), 0);
    // Online (D-191): what the league is waiting for, the way this person needs to hear it.
    const wait = s.clubs.filter((c) => c.uid && !c.ready && c !== me).map((c) => c.manager);
    // The rookie draft comes first (D-194): whose pick it is.
    const dr = s.dyn?.draft, up = dr && s.clubs.find((c) => c.id === dr.order[dr.picks.length]);
    next = up ? `Rookie draft: ${own(up) ? "you're" : `${up.human ? up.manager : `the ${up.name}`} ${up.human ? "is" : "are"}`} on the clock`
      : open ? `Draft room: ${open} roster spot${open === 1 ? "" : "s"} to fill`
      : !s.online ? "Rosters full: ready for Opening Day"
      : me && !me.ready ? "Roster full: say you're done drafting"
      : wait.length ? `Waiting on ${wait.length > 2 ? `${wait.length} managers` : wait.join(" and ")}`
      : s.opening ? "Everyone's done" : s.online.owner === uid ? "Everyone's done: start the season" : "Everyone's done: the commissioner starts the season";
  } else if (s.phase === "season") next = `Day ${day + 1} of ${lastDay ? lastDay + 1 : "?"}${s.settings.season.advance === "scheduled" ? " · plays on its own" : ""}`;
  else if (s.phase === "post") next = "Playoffs under way";
  else next = champion ? `${champion} won it all.${!s.online || s.online.owner === uid ? " Start the next season" : ""}` : "Season over";
  return {
    id: s.id, name: s.name, phase: s.phase, updated: s.updated, clubs: s.clubs.length, you: s.clubs.filter(own).map((c) => c.name),
    day, games: s.settings.season.games, champion,
    preset: PRESETS.find((p) => p.id === s.presetId)?.name ?? "Custom", season: s.seasonNo ?? 1, seasons: (s.history ?? []).length,
    ...(s.online ? { online: { boss: !!uid && s.online.owner === uid, people: new Set(s.clubs.map((c) => c.uid).filter(Boolean)).size, version: s.online.version } } : {}),
    ...(s.online && s.phase === "build" && s.opening ? { opens: s.opening.at } : {}),
    v: ROW, mine, next, teams: s.settings.basics.teams, cap: s.settings.economy.cap, pool: s.settings.pool.mode,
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
  // 2 -> 3 (D-101): leagues keep an archive of finished seasons and count them.
  2: (s) => ({ ...s, v: 3, seasonNo: (s.seasonNo as number) ?? 1, history: (s.history as unknown[]) ?? [] }),
  // 3 -> 4 (D-104): no bench spot is reserved for a catcher. "BN-C" and BN1..BNn
  // become BN1..BN(n+1), in the same order.
  3: (s) => ({
    ...s, v: 4,
    clubs: (s.clubs as { slots: Record<string, string> }[]).map((c) => {
      const bench = ["BN-C", ...Object.keys(c.slots).filter((k) => /^BN\d+$/.test(k)).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))];
      const slots = Object.fromEntries(Object.entries(c.slots).filter(([k]) => k !== "BN-C" && !/^BN\d+$/.test(k)));
      bench.forEach((k, i) => { if (c.slots[k]) slots[`BN${i + 1}`] = c.slots[k]!; });
      return { ...c, slots };
    }),
  }),
  // 4 -> 5 (D-138): the cap as a game. An existing league keeps the rules it was
  // playing: no dead money, no rollover, and a soft cap with no tax and no apron.
  4: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>;
    const old = st.economy ?? {};
    return {
      ...s, v: 5,
      settings: { ...st, economy: { ...old, luxuryTax: 0, apron: 0, deadMoney: "none", rollover: 0 } },
    };
  },
  // v5 -> v6 (D-163): dynasty settings for rosters that carry over, development and the rookie draft; keeper raises are gone (players are priced again each season). The real-league setting (D-161) is filled in as off where missing.
  5: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>;
    const { keeperRaise: _k, ...old } = (st.dynasty ?? {}) as Record<string, unknown>;
    const on = old.on === true;
    return {
      ...s, v: 6,
      settings: {
        ...st,
        dynasty: { carry: "all", keepers: 5, agingCards: false, prospects: "blend", devRandom: 1, ...old, on, rookieRounds: on ? 3 : 0 },
        real: st.real ?? { mode: "off", year: 1927, lg: "AL", team: "" },
      },
    };
  },
  // v6 -> v7 (D-166): a dynasty's players are real player-seasons unless the league says they are all made up.
  6: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>;
    return { ...s, v: 7, settings: { ...st, dynasty: { world: "history", ...(st.dynasty ?? {}) } } };
  },
  // v7 -> v8 (D-194): nothing in a save changes, but moves are carried out by new rules, and every device in a league has to agree on them.
  7: (s) => ({ ...s, v: 8 }),
  // v8 -> v9 (D-197): a league can play in the all-time average season, and earned runs are charged by the book. An older page knows neither, so it mustn't play the league's games. An existing league keeps the world it was made in ("neutral", the 2019 American League).
  8: (s) => ({ ...s, v: 9 }),
  // v9 -> v10 (D-200): clubs with the same record are ranked by the league's rule, and the playoffs have days off and their own rotations; every
  // device in a league has to agree on both. The "game 163" older leagues carry was never built: their ties went by run difference, and still do.
  9: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>;
    return { ...s, v: 10, settings: { ...st, playoffs: { ...st.playoffs, tiebreak: st.playoffs?.tiebreak === "headToHead" ? "headToHead" : "runDiff" } } };
  },
  // v10 -> v11 (D-201): a real season's scoring is that league-season's own, named by year and league. There were twelve seasons to play in before,
  // and a league got the nearest, its league picked by the DH; it stays in the one its players were priced and its games were played in.
  10: (s) => {
    const st = s.settings as Record<string, Record<string, unknown>>, r = st.rules ?? {};
    const was = r.environment === "season" ? seasonBefore(Number(r.environmentYear), r.dh === true) : { environmentLeague: "AL" };
    return { ...s, v: 11, settings: { ...st, rules: { ...r, ...was } } };
  },
};

/** The season a league that asked for this year played in before D-201. */
function seasonBefore(want: number, dh: boolean): { environmentYear: number; environmentLeague: string } {
  const years = [1894, 1908, 1912, 1927, 1930, 1950, 1968, 1987, 2000, 2019, 2023, 2025];
  const year = years.reduce((b, y) => (Math.abs(y - want) < Math.abs(b - want) ? y : b), 2025);
  return { environmentYear: year, environmentLeague: year === 1894 || (!dh && [1987, 2000, 2019].includes(year)) ? "NL" : "AL" };
}

/** A league written by a newer version of the game than this page runs. */
export class NewerSave extends Error {
  constructor() { super("This league was saved by a newer version of the game. Reload the page to get it."); }
}

export function migrate(raw: unknown): LeagueSave {
  let s = raw as Record<string, unknown>;
  if (!s || typeof s !== "object" || !("clubs" in s) || !("settings" in s)) throw new Error("That isn't a league save.");
  let v = typeof s.v === "number" ? s.v : 0;
  if (v > SAVE_VERSION) throw new NewerSave();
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
    const req = indexedDB.open(DB, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("leagues")) db.createObjectStore("leagues", { keyPath: "id" });
      if (!db.objectStoreNames.contains("index")) db.createObjectStore("index", { keyPath: "id" });
      if (!db.objectStoreNames.contains("games")) db.createObjectStore("games", { keyPath: "key" });
      if (!db.objectStoreNames.contains("parks")) db.createObjectStore("parks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("towns")) db.createObjectStore("towns", { keyPath: "id" });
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
    let rows = (await tx<LeagueSummary[]>(["index"], "readonly", (t) => t.objectStore("index").getAll())) ?? [];
    // Rows an older version of the site wrote lack what the list shows now: summarize those leagues again, once.
    const stale = rows.filter((r) => r.v !== ROW);
    if (stale.length) {
      const fresh = new Map<string, LeagueSummary>();
      for (const r of stale) {
        try { const s = await this.load(r.id); if (s) fresh.set(r.id, summarize(s)); } catch { /* keep the old row */ }
      }
      if (fresh.size) {
        await tx(["index"], "readwrite", (t) => { for (const x of fresh.values()) t.objectStore("index").put(x); });
        rows = rows.map((r) => fresh.get(r.id) ?? r);
      }
    }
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
  async games(prefix: string) {
    return (await tx<StoredGame[]>(["games"], "readonly", (t) => t.objectStore("games").getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`)))) ?? [];
  }
  async parks() {
    const rows = (await tx<MyPark[]>(["parks"], "readonly", (t) => t.objectStore("parks").getAll())) ?? [];
    return rows.sort((a, b) => b.updated - a.updated);
  }
  async savePark(p: MyPark) { await tx(["parks"], "readwrite", (t) => { t.objectStore("parks").put(p); }); }
  async removePark(id: string) { await tx(["parks"], "readwrite", (t) => { t.objectStore("parks").delete(id); }); }
  async towns() {
    const rows = (await tx<MyTown[]>(["towns"], "readonly", (t) => t.objectStore("towns").getAll())) ?? [];
    return rows.sort((a, b) => b.updated - a.updated);
  }
  async saveTown(x: MyTown) { await tx(["towns"], "readwrite", (t) => { t.objectStore("towns").put(x); }); }
  async removeTown(id: string) { await tx(["towns"], "readwrite", (t) => { t.objectStore("towns").delete(id); }); }
}

/** When IndexedDB is missing (private mode in some browsers), leagues live in memory for this visit, and the app says so. */
class MemoryStore implements SaveStore {
  private leagues = new Map<string, LeagueSave>();
  private stored = new Map<string, StoredGame>();
  async list() { return [...this.leagues.values()].map((s) => summarize(s)).sort((a, b) => b.updated - a.updated); }
  async load(id: string) { return this.leagues.get(id) ?? null; }
  async save(s: LeagueSave) { this.leagues.set(s.id, s); }
  async remove(id: string) { this.leagues.delete(id); for (const k of this.stored.keys()) if (k.startsWith(`${id}:`)) this.stored.delete(k); }
  async putGames(g: StoredGame[]) { for (const x of g) this.stored.set(x.key, x); }
  async game(key: string) { return this.stored.get(key) ?? null; }
  async games(prefix: string) { return [...this.stored.values()].filter((g) => g.key.startsWith(prefix)); }
  private lib = new Map<string, MyPark>();
  async parks() { return [...this.lib.values()].sort((a, b) => b.updated - a.updated); }
  async savePark(p: MyPark) { this.lib.set(p.id, p); }
  async removePark(id: string) { this.lib.delete(id); }
  private townLib = new Map<string, MyTown>();
  async towns() { return [...this.townLib.values()].sort((a, b) => b.updated - a.updated); }
  async saveTown(t: MyTown) { this.townLib.set(t.id, t); }
  async removeTown(id: string) { this.townLib.delete(id); }
}

export let persistent = true;

/**
 * Ask the browser not to clear this site's saves when it runs short of room
 * (D-203). Asked when a league is made. Firefox would put up a question of its
 * own, so it isn't asked; Safari keeps its rule of a week without a visit.
 */
export function keepSaves(): void {
  if (/firefox/i.test(navigator.userAgent)) return;
  void navigator.storage?.persist?.().catch(() => { /* its own choice */ });
}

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

export const toB64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function exportCode(s: LeagueSave): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(s));
  if (typeof CompressionStream === "undefined") return `PL1J.${toB64(bytes)}`;
  const gz = new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  return `PL1Z.${toB64(gz)}`;
}

/**
 * A league brought in from a save code (D-191). It is a copy of its own: an
 * online league's code carries the league, not a seat in it, so the copy is
 * an offline league on this device and the online one goes on without it.
 * For somebody who runs a club in it (`me`, D-196) the copy is their club
 * against the CPU; anyone else gets every manager's club to run from here.
 */
export function asCopy(s: LeagueSave, taken: (id: string) => boolean, me?: string | null): LeagueSave {
  const { online, seats: _seats, ...rest } = s;
  const id = online || taken(s.id) ? `${s.id}-${Date.now().toString(36).slice(-4)}` : s.id;
  if (!online) return { ...rest, id };
  const mine = !!me && s.clubs.some((c) => c.human && c.uid === me);
  return { ...rest, id, clubs: s.clubs.map(({ uid, ready: _ready, ...c }) => (mine && c.human && uid !== me ? { ...c, human: false, manager: cpuManager(c) } : c)) };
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
