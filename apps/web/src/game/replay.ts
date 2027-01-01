/**
 * Replays (D-191): a whole game with its play-by-play, squeezed to about 4 KB
 * so everyone in an online league can watch it. They live in the league's box
 * score table under a ring of keys that is used over and over, so a season's
 * worth never piles up. Used by the device that plays a day (online/games.ts)
 * and by the league clock (scripts/run-clock.ts).
 */
import { parseKey } from "./boxes.js";
import type { StoredGame } from "./league.js";
import type { LeagueSave } from "./model.js";
import { fromB64, toB64 } from "./store.js";

/** Rows in the replay ring: twelve game days with every club playing. */
export const ringSize = (clubs: number) => Math.max(72, clubs * 6);

/** The row a game's replay goes in. The playoffs and the All-Star Game have rows of their own. */
export function ringKey(key: string, clubs: number): string | null {
  const k = parseKey(key);
  return k ? `replay:${k.phase}${k.phase === "r" ? k.i % ringSize(clubs) : k.i}` : null;
}

/** Whether a game is recent enough to have a row: older ones have had theirs reused. */
export function inRing(save: LeagueSave, key: string): boolean {
  const k = parseKey(key);
  return !!k && (k.phase !== "r" || k.i >= (save.season?.games.length ?? 0) - ringSize(save.clubs.length));
}

/** A replay row: the game's key (the ring reuses rows), and the game, gzipped where the browser can. */
export interface ReplayRow { k: string; z?: string; g?: StoredGame }

export async function packGame(g: StoredGame): Promise<ReplayRow> {
  if (typeof CompressionStream === "undefined") return { k: g.key, g };
  const bytes = new TextEncoder().encode(JSON.stringify(g));
  return { k: g.key, z: toB64(new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer())) };
}
export async function unpackGame(r: ReplayRow): Promise<StoredGame | null> {
  if (r.g) return r.g;
  if (!r.z || typeof DecompressionStream === "undefined") return null;
  return JSON.parse(await new Response(new Blob([fromB64(r.z) as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"))).text()) as StoredGame;
}

/** The rows that share these games' replays: people's games, the playoffs and the All-Star Game (they carry play-by-play), the newest per ring row. */
export async function replayRows(leagueId: string, clubs: number, games: StoredGame[]): Promise<{ league_id: string; key: string; day: number; box: ReplayRow }[]> {
  const latest = new Map<string, StoredGame>();
  for (const g of games) { const k = ringKey(g.key, clubs); if (k && g.pbp?.length) latest.set(k, g); }
  return Promise.all([...latest].map(async ([key, g]) => ({ league_id: leagueId, key, day: g.summary.day, box: await packGame(g) })));
}
