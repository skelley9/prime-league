/**
 * Loading the data files the export wrote (D-097, D-211).
 *
 * The players are nearly all of it: about 4 MB in some forty parts. Each part
 * is read as it arrives, with a breath before the next, so the page stays quick
 * to the touch. Each is named after what is in it and kept on the device, so
 * nobody fetches the same players twice: not tomorrow, and not because the game
 * has a new version.
 */
import type { AttrScale } from "@prime/draft";
import { setAttrScale } from "../game/attrs.js";
import { recordCareers } from "../game/avatar.js";
import { TeamIndex, type SpreadTable, type TeamSeason } from "@prime/draft";
import type { Rates } from "@prime/engine";
import type { RealPark } from "@prime/parks";
import { FORMAT, type Lists, type WebCard } from "./layout.js";
import { cardsOf, readLists, readSheet } from "./players.js";

/** A league-season's scoring, for a league to play in (D-197, D-201). `avg` is its batting average, for a person choosing one. */
export interface Env {
  rates: Rates; pitRates: Rates; pitcherBatRates: Rates; roePerBipOut: number; wpPbBkPerPA: number; sbPerPA: number;
  gidpPerPA: number | null; startOuts: number; reliefOutsPerApp: number; bfPerOut: number; rPerG: number; avg?: number; dh: boolean;
}
/** By year, then by league. */
export type Envs = Record<string, Record<string, Env>>;

/** The player file: each part's name and size, the lists first, and what all of them weigh on the way here. */
export interface PlayerFile { format: number; parts: [name: string, size: number][]; sent: number }
export interface Meta { dataset: string; cards: number; peak: number; people: number; teams: number; parks: number; environments: number[]; attrs?: AttrScale; players?: PlayerFile }

export interface GameData {
  meta: Meta;
  season: WebCard[];
  /** Club-seasons of men with no card for them (`peakOf`). */
  stray: string[];
  teams: TeamIndex;
  envs: Envs;
  parks: RealPark[];
  /** Talent spread by league and decade (era translation, D-098). */
  spread: SpreadTable;
}

/** How many of the player-seasons are in, out of how many, and what they weigh, where they had to be fetched; the best of each part that has come, in its place, and the latest of them. */
export interface Arrivals { loaded: number; total: number; bytes?: number; picture: (WebCard | undefined)[]; last?: WebCard }
export type Progress = (p: Arrivals) => void;

let BASE = "./data/";

/** Where the data files live: the page's own folder, or (the clock server, D-189) the deployed site. */
export function setDataBase(url: string): void { BASE = url.endsWith("/") ? url : `${url}/`; }
/** Where one of the game's data files is. */
export const dataUrl = (name: string): string => BASE + name;

/** The site no longer has a file: it has moved on to a newer version. */
class Gone extends Error { constructor() { super("The game has a newer version. Try again to load it."); } }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One of the game's files, asked for again if the signal drops or the host is busy. */
async function get<T>(name: string, read: (r: Response) => Promise<T>, cache: RequestCache = "default"): Promise<T> {
  for (let go = 1; ; go++) {
    try {
      const r = await fetch(BASE + name, { cache });
      if (r.ok) return await read(r);
      if (r.status === 404) throw new Gone();
    } catch (e) { if (e instanceof Gone) throw e; }
    if (go === 3) throw new Error("The player cards didn't come through. Check your connection, then try again.");
    await wait(go * 1000);
  }
}
const json = <T>(name: string, cache?: RequestCache): Promise<T> => get(name, (r) => r.json() as Promise<T>, cache);

/** Ask once for everybody, and again only if it failed. */
function once<T>(ask: () => Promise<T>): () => Promise<T> {
  let asked: Promise<T> | null = null;
  return () => { if (!asked) { asked = ask(); asked.catch(() => { asked = null; }); } return asked; };
}

/**
 * The real park catalog alone (about 55 KB): the park picker and the park
 * builder need it before, or without, the whole player pool.
 */
export const loadParks = once((): Promise<RealPark[]> => json<(string | number)[][]>("parks.json").then((rows) => rows.map(([key, name, city, league, from, to, games, R, HR, D, T, S, K, BB, ...sp]) => ({
  key: key as string, name: name as string, city: (city as string) || undefined, league: league as "mlb" | "nel",
  from: from as number, to: to as number, games: games as number,
  f: { R: R as number, HR: HR as number, "2B": D as number, "3B": T as number, "1B": S as number, K: K as number, BB: BB as number },
  ...(sp.length === 9 ? { s: { LF: sp[0] as number, CF: sp[1] as number, RF: sp[2] as number, LHB: sp[3] as number, RHB: sp[4] as number, LHP: sp[5] as number, RHP: sp[6] as number, HRL: sp[7] as number, HRR: sp[8] as number } } : {}),
}))));
/** Every season's scoring alone (about 45 KB): choosing one never waits on the player pool. The number is the file's own version, so no page reads an old copy. */
export const loadEnvs = once(() => json<Envs>("environments.json?v=2"));
/** Every real club-season alone (D-208): an exhibition shows its two clubs, and a real league its season, while the players are still on their way. */
export const loadTeams = once(() => json<TeamSeason[]>("teams.json?v=2").then((t) => new TeamIndex(t)));

/** What the site has now. A browser may still hold last week's list for a few minutes: one this page can't read is asked for afresh. */
async function readMeta(fresh = false): Promise<Meta & { players: PlayerFile }> {
  const m = await json<Meta>("meta.json", fresh ? "reload" : undefined);
  if (m.players?.format === FORMAT) return m as Meta & { players: PlayerFile };
  if (fresh) throw new Gone();
  return readMeta(true);
}

/** The device's own copies of the parts, where the browser lets a page keep any. */
const SHELF = "pl-players";
const shelf = async (): Promise<Cache | null> => { try { return await caches.open(SHELF); } catch { return null; } };

/** A moment for taps, typing and the screen: a longer one while nobody is waiting. Not a timer where somebody is: those slow to a crawl in a tab out of sight. */
const breath = () => (listening.size ? new Promise<void>((go) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); }) : wait(20));

/** How many parts are on their way at once. */
const LANES = 8;

/** Every player, part by part, from the device where it has them. */
async function loadPlayers({ players: { parts, sent }, cards }: Meta & { players: PlayerFile }, say: Progress): Promise<{ season: WebCard[]; stray: string[] }> {
  const weight = parts.reduce((t, [, size]) => t + size, 0), box = await shelf();
  const picture: (WebCard | undefined)[] = new Array(parts.length - 1).fill(undefined);
  let bytes: number | undefined, came = 0, done = 0, failed = false, said = -1, last: WebCard | undefined;
  // A part counts half when it is here and half when it is read. Said when there is something new to see.
  const tell = () => {
    const part = (came + done) / (2 * weight), now = Math.floor(part * 100);
    if (now !== said) say({ loaded: Math.round(cards * part), total: cards, bytes, picture: [...picture], last });
    said = now;
  };

  const bring = async ([name, size]: [string, number]): Promise<Uint8Array> => {
    const at = `players/${name}`, kept = await box?.match(BASE + at).catch(() => undefined), copy = kept && new Uint8Array(await kept.arrayBuffer());
    if (copy?.length === size) { came += size; tell(); return copy; }
    bytes = sent;
    const b = await get(at, async (r) => {
      const into = new Uint8Array(size), stream = r.body?.getReader();
      let n = 0;
      try {
        if (!stream) { into.set(new Uint8Array(await r.arrayBuffer())); came += n = size; }
        else for (let x = await stream.read(); !x.done; x = await stream.read()) { into.set(x.value, n); n += x.value.length; came += x.value.length; tell(); }
        if (n !== size) throw new Error("cut short");
        return into;
      } catch (e) { came -= n; throw e; }
    });
    void box?.put(BASE + at, new Response(b as BodyInit)).catch(() => { /* no room: it is fetched again next time */ });
    return b;
  };

  const first = bring(parts[0]!).then((b) => { done += b.length; return readLists(b); });
  first.catch(() => { /* every lane waits on it, and says so */ });
  const rest = parts.slice(1), out: WebCard[][] = [];
  let next = 0;
  const lane = async () => {
    for (let k = next++; k < rest.length && !failed; k = next++) {
      const b = await bring(rest[k]!), L: Lists = await first;
      await breath();
      const sheet = readSheet(b, L);
      await breath();
      const part = cardsOf(sheet, L);
      recordCareers(part.careers);
      out[k] = part.cards;
      done += b.length;
      last = picture[k] = part.cards.reduce((a, c) => (c.year > 1900 && (c.war > a.war || a.year <= 1900) ? c : a));
      said = -1;
      tell();
      await breath();
    }
  };
  try { await Promise.all(Array.from({ length: LANES }, lane)); } catch (e) { failed = true; throw e; }
  // What the file no longer has goes.
  const now = new Set(parts.map(([name]) => name));
  void box?.keys().then((all) => Promise.all(all.filter((r) => !now.has(r.url.split("/").at(-1)!)).map((r) => box.delete(r)))).catch(() => { /* next time */ });
  return { season: out.flat(), stray: (await first).stray };
}

/** Everybody waiting on the players, told how far along they are: a page can start the download quietly and another show it. */
const listening = new Set<Progress>();
let here = false, latest: Arrivals | undefined;

const load = once(async (): Promise<GameData> => {
  const say: Progress = (p) => { latest = p; for (const f of listening) f(p); };
  const others = Promise.all([loadTeams(), loadEnvs(), loadParks(), json<SpreadTable>("spread.json")]);
  others.catch(() => { /* said below */ });
  let meta = await readMeta();
  setAttrScale(meta.attrs);
  const players = await loadPlayers(meta, say).catch(async (e: unknown) => {
    // The list named a part the site no longer has: the game was updated in between. Ask for the new list, once.
    if (!(e instanceof Gone)) throw e;
    meta = await readMeta(true);
    setAttrScale(meta.attrs);
    return loadPlayers(meta, say);
  });
  const [teams, envs, parks, spread] = await others;
  here = true;
  return { meta, ...players, teams, envs, parks, spread };
});

export function loadGame(progress?: Progress): Promise<GameData> {
  const all = load();
  if (progress && !here) { listening.add(progress); if (latest) progress(latest); }
  all.then(() => listening.clear(), () => listening.clear());
  return all;
}

/** Start bringing the players in while somebody is still reading or typing: they will want them next. Not on a connection its owner is saving. */
export function readAhead(): void {
  const line = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!line?.saveData && !/2g/.test(line?.effectiveType ?? "")) loadGame().catch(() => { /* asked for again, and said, when they are needed */ });
}
