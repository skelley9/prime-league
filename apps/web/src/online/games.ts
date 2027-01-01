/**
 * Every game of a league, wherever it was played (D-191). A day is played on
 * one device; that device keeps the full games, and online it shares a compact
 * box of each (D-117) and a replay: the whole game with its play-by-play,
 * squeezed to about 4 KB. Replays sit in a ring of rows that covers the last
 * dozen game days, so they never pile up on the server. Anyone in the league
 * can open any box score, and watch any recent game, without playing a day.
 */
import type { SaveStore } from "../game/store.js";
import { isStarKey, starSideOf } from "../game/allstar.js";
import { compactBox, fromCompact, isThisGame, isThisStored, parseKey, summaryOf } from "../game/boxes.js";
import { inRing, replayRows, ringKey, unpackGame, type ReplayRow } from "../game/replay.js";
import type { StoredGame } from "../game/league.js";
import type { LeagueSave } from "../game/model.js";
import { rowOf } from "./backup.js";
import { loadBoxDays, loadBoxRow, putBoxes, sb, type Account, type CompactBox } from "./cloud.js";

const OWED = "pl-owed";
const debts = new Map<string, string[]>();
const allOwed = (): Record<string, string[]> => { try { return JSON.parse(localStorage.getItem(OWED) ?? "{}") as Record<string, string[]>; } catch { return {}; } };
const owed = (id: string): string[] => { let x = debts.get(id); if (!x) debts.set(id, (x = allOwed()[id] ?? [])); return x; };
const setOwed = (id: string, keys: string[]) => {
  debts.set(id, keys);
  const all = allOwed();
  if (keys.length) all[id] = keys; else delete all[id];
  try { localStorage.setItem(OWED, JSON.stringify(all)); } catch { /* storage may be off: this visit still knows */ }
};
/**
 * Games played on this device that the rest of the league can't open yet.
 * They go out once the server has the days they were played on: when two
 * devices play the same day, only one of the two copies happened.
 */
export const oweGames = (id: string, keys: string[]) => setOwed(id, [...new Set([...owed(id), ...keys])]);

let sharing: Promise<void> | null = null;
/** Send the box scores and the recent replays this device owes the league. `save` is the copy the server has. */
export function shareGames(store: SaveStore, save: LeagueSave): Promise<void> {
  sharing ??= (async () => {
    for (let keys = owed(save.id); keys.length; keys = owed(save.id)) {
      const part = keys.slice(0, 120), done = new Set(part);
      const games = (await Promise.all(part.map((k) => store.game(k)))).filter((g): g is StoredGame => !!g && isThisStored(save, g));
      await putBoxes(save.online!.id, games.map((x) => ({ key: x.key, box: compactBox(x) })));
      await putReplays(save.online!.id, save.clubs.length, games.filter((x) => inRing(save, x.key)));
      setOwed(save.id, owed(save.id).filter((k) => !done.has(k)));
    }
  })().finally(() => { sharing = null; });
  return sharing;
}

export async function putReplays(leagueId: string, clubs: number, games: StoredGame[]): Promise<void> {
  const rows = await replayRows(leagueId, clubs, games);
  const db = rows.length ? await sb() : null;
  for (let i = 0; i < rows.length; i += 40) {
    const { error } = await db!.from("boxes").upsert(rows.slice(i, i + 40));
    if (error) throw new Error(error.message);
  }
}

/** One game: from this device, else its replay, else its box score (no play-by-play). A game that just came in gets a moment to follow. */
export async function gameAt(store: SaveStore, save: LeagueSave, me: Account | null, key: string): Promise<StoredGame | null> {
  const days = summaryOf(save, key)?.day ?? 0, last = (parseKey(key)?.phase === "p" ? save.post?.state : save.season)?.games.at(-1)?.day ?? 0;
  for (let i = 0; ; i++) {
    const g = await gameNow(store, save, me, key);
    if (g || !save.online || !me || i === 3 || days < last - 1) return g;
    await new Promise((r) => setTimeout(r, 900));
  }
}
async function gameNow(store: SaveStore, save: LeagueSave, me: Account | null, key: string): Promise<StoredGame | null> {
  const local = await store.game(key);
  const have = local && isThisStored(save, local) ? local : null;
  const g = summaryOf(save, key);
  if (!g || !me || have?.pbp?.length) return have;
  const league = save.online ? save.online.id : rowOf(save.id, me);
  try {
    const k = save.online ? ringKey(key, save.clubs.length) : null;
    const row = k ? await loadBoxRow<ReplayRow>(league, k) : null;
    const full = row?.k === key ? await unpackGame(row) : null;
    if (full && isThisStored(save, full)) { void store.putGames([full]).catch(() => {}); return full; }
    if (have) return have;
    const box = await loadBoxRow<CompactBox>(league, key);
    return box && isThisGame(save, key, box) ? fromCompact(key, g, box, isStarKey(key) ? starSideOf(save) : undefined) : null;
  } catch { return have; }
}

/** What's in memory of the open league's season, so opening one player after another reads the store once. */
let memo: { id: string; season: number; boxes: Map<string, CompactBox> } | null = null;

/**
 * Every box score of the league's current season this device can reach: its
 * own games, then (signed in) the server's copies of the days it is missing,
 * which it keeps, so each day is fetched once. `only` asks for some games.
 */
export async function allBoxes(store: SaveStore, save: LeagueSave, me: Account | null, only?: string[]): Promise<{ key: string; box: CompactBox }[]> {
  const season = save.seasonNo ?? 1;
  if (!memo || memo.id !== save.id || memo.season !== season) memo = { id: save.id, season, boxes: new Map() };
  const m = memo.boxes;
  const some = only && new Set(only);
  const want = [...(save.season?.games ?? []).map((g, i) => ({ key: `${save.id}:r:${i}`, day: g.day })), ...(save.post?.state.games ?? []).map((g, i) => ({ key: `${save.id}:p:${i}`, day: g.day }))].filter((x) => !some || some.has(x.key));
  for (const [k, b] of m) if (!isThisGame(save, k, b)) m.delete(k);
  let missing = want.filter((x) => !m.has(x.key));
  if (missing.length > 60) {
    for (const x of [...(await store.games(`${save.id}:r:`)), ...(await store.games(`${save.id}:p:`))]) if (isThisStored(save, x)) m.set(x.key, compactBox(x));
  } else for (const x of missing) { const g = await store.game(x.key); if (g && isThisStored(save, g)) m.set(x.key, compactBox(g)); }
  missing = missing.filter((x) => !m.has(x.key));
  if (missing.length && me) {
    try {
      const league = save.online ? save.online.id : rowOf(save.id, me);
      const days = missing.map((x) => x.day);
      const need = new Set(missing.map((x) => x.key));
      const got = (await loadBoxDays(league, `${save.id}:`, Math.min(...days), Math.max(...days))).filter((x) => need.has(x.key) && isThisGame(save, x.key, x.box));
      for (const x of got) m.set(x.key, x.box);
      void store.putGames(got.map((x) => fromCompact(x.key, summaryOf(save, x.key)!, x.box))).catch(() => {});
    } catch { /* offline: what this device has */ }
  }
  return want.flatMap((x) => { const box = m.get(x.key); return box ? [{ key: x.key, box }] : []; });
}
