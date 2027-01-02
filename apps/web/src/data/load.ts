/**
 * Loading the data files the export wrote (D-097), with real progress: bytes
 * received of each file. Big files are gzipped on disk and unpacked here, so
 * any static host serves them small.
 */
import type { AttrScale } from "@prime/draft";
import { setAttrScale } from "../game/attrs.js";
import { recordCareers } from "../game/avatar.js";
import { TeamIndex, type SpreadTable, type TeamSeason } from "@prime/draft";
import type { Rates } from "@prime/engine";
import type { RealPark } from "@prime/parks";
import { decodePool, type PackedPool, type WebCard } from "./compact.js";

/** A league-season's scoring, for a league to play in (D-197, D-201). `avg` is its batting average, for a person choosing one. */
export interface Env {
  rates: Rates; pitRates: Rates; pitcherBatRates: Rates; roePerBipOut: number; wpPbBkPerPA: number; sbPerPA: number;
  gidpPerPA: number | null; startOuts: number; reliefOutsPerApp: number; bfPerOut: number; rPerG: number; avg?: number; dh: boolean;
}
/** By year, then by league. */
export type Envs = Record<string, Record<string, Env>>;

export interface Meta { dataset: string; cards: number; peak: number; people: number; teams: number; parks: number; environments: number[]; attrs?: AttrScale }

export interface GameData {
  meta: Meta;
  season: WebCard[];
  teams: TeamIndex;
  envs: Envs;
  parks: RealPark[];
  persons: PackedPool["persons"];
  /** Talent spread by league and decade (era translation, D-098). */
  spread: SpreadTable;
}

export type Progress = (p: { label: string; loaded: number; total: number }) => void;

let BASE = "./data/";

/** Where the data files live: the page's own folder, or (the clock server, D-189) the deployed site. */
export function setDataBase(url: string): void { BASE = url.endsWith("/") ? url : `${url}/`; }
/** Where one of the game's data files is. */
export const dataUrl = (name: string): string => BASE + name;

async function fetchBytes(name: string, onBytes?: (n: number, total: number) => void): Promise<Uint8Array> {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`Couldn't load ${name} (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onBytes?.(got, total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** gzip magic bytes: the host may already have unpacked the file for us. */
const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b;

async function gunzip(b: Uint8Array): Promise<string> {
  if (!isGzip(b)) return new TextDecoder().decode(b);
  if (typeof DecompressionStream === "undefined") throw new Error("This browser can't unpack the player file. Please update it (Safari 16.4+, Chrome 80+, Firefox 113+).");
  const stream = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}

async function json<T>(name: string, onBytes?: (n: number, total: number) => void): Promise<T> {
  return JSON.parse(await gunzip(await fetchBytes(name, onBytes))) as T;
}

/** Unpacked sizes, for the progress bar when the host compresses (the stream then counts unpacked bytes). */
const SEASON_RAW = 24_800_000, PRIME_BYTES = 8_630_000;

let parksCache: Promise<RealPark[]> | null = null;

/**
 * The real park catalog alone (about 55 KB): the park picker and the park
 * builder need it before, or without, the whole player pool.
 */
export function loadParks(): Promise<RealPark[]> {
  parksCache ??= json<(string | number)[][]>("parks.json").then((rows) => rows.map(([key, name, city, league, from, to, games, R, HR, D, T, S, K, BB, ...sp]) => ({
    key: key as string, name: name as string, city: (city as string) || undefined, league: league as "mlb" | "nel",
    from: from as number, to: to as number, games: games as number,
    f: { R: R as number, HR: HR as number, "2B": D as number, "3B": T as number, "1B": S as number, K: K as number, BB: BB as number },
    ...(sp.length === 9 ? { s: { LF: sp[0] as number, CF: sp[1] as number, RF: sp[2] as number, LHB: sp[3] as number, RHB: sp[4] as number, LHP: sp[5] as number, RHP: sp[6] as number, HRL: sp[7] as number, HRR: sp[8] as number } } : {}),
  })));
  parksCache.catch(() => { parksCache = null; });
  return parksCache;
}

let envsCache: Promise<Envs> | null = null;

/** Every season's scoring alone (about 45 KB): choosing one never waits on the player pool. The number is the file's own version, so no page reads an old copy. */
export function loadEnvs(): Promise<Envs> {
  envsCache ??= json<Envs>("environments.json?v=2");
  envsCache.catch(() => { envsCache = null; });
  return envsCache;
}

let teamsCache: Promise<TeamSeason[]> | null = null;

/** Every real club-season alone (D-208): an exhibition shows its two clubs while the players are still on their way. */
export function loadTeams(): Promise<TeamSeason[]> {
  teamsCache ??= json<TeamSeason[]>("teams.json?v=2");
  teamsCache.catch(() => { teamsCache = null; });
  return teamsCache;
}

let cache: Promise<GameData> | null = null;
/** Everybody waiting on the players, told how far along they are: a page can start the download quietly and another show it. */
const listening = new Set<Progress>();
let here = false;

export function loadGame(progress?: Progress): Promise<GameData> {
  if (progress && !here) listening.add(progress);
  const say: Progress = (p) => { for (const f of listening) f(p); };
  cache ??= (async () => {
    const meta = await json<Meta>("meta.json");
    setAttrScale(meta.attrs);
    // The season pool is most of the download; report its bytes (about 6 MB compressed).
    const SEASON_BYTES = SEASON_RAW;
    const [packed, lines, teams, envs, parks, spread] = await Promise.all([
      json<PackedPool>("pool-season.json", (n, t) => say({ label: "Player cards", loaded: n, total: t && n <= t ? t : SEASON_BYTES })),
      // Stat lines and fielding grades: a second file, merged column by column.
      json<{ dataset: string; n: number; cols: Record<string, unknown[]> }>("pool-season-lines.json"),
      loadTeams(),
      loadEnvs(),
      loadParks(),
      json<SpreadTable>("spread.json"),
    ]);
    say({ label: "Unpacking 117,786 player-seasons", loaded: 1, total: 1 });
    await new Promise((r) => setTimeout(r, 0));
    if (lines.dataset !== packed.dataset || lines.n !== packed.n) throw new Error("The player data files don't match. Reload the page.");
    const season = decodePool({ ...packed, cols: { ...packed.cols, ...lines.cols } });
    recordCareers(season);
    return { meta, season, teams: new TeamIndex(teams), envs, parks, persons: packed.persons, spread };
  })();
  cache.then(() => { here = true; listening.clear(); }, () => { cache = null; listening.clear(); });
  return cache;
}

let primeCache: Promise<WebCard[]> | null = null;

/** Peak cards (one per career), fetched only for a Peak league. */
export function loadPeak(data: GameData, progress?: Progress): Promise<WebCard[]> {
  primeCache ??= json<PackedPool>("pool-prime.json", (n, t) => progress?.({ label: "Peak cards", loaded: n, total: t && n <= t ? t : PRIME_BYTES }))
    .then((p) => decodePool(p, data.persons));
  primeCache.catch(() => { primeCache = null; });
  return primeCache;
}
