/**
 * Account backup (D-140): every league on this device, copied to the signed-in
 * account, and brought back on any device after a sign-in. Clearing the
 * browser's history wipes its storage, so without this a league that never
 * went online was lost with it.
 *
 * A backup is a private row in the `leagues` table (no new server tables):
 * id `bk:<league id>`, owned by the account, which the server makes its only
 * member. Its code is lowercase and 32 characters long, so no invite code can
 * ever match it (invite lookups upper-case what is typed): nobody else can peek
 * at it or join it. The league itself stays offline; going online with
 * Invite friends is a separate step that removes the backup row (the online
 * copy then is the backup).
 */
import type { LeagueSave } from "../game/model.js";
import { migrate, type SaveStore } from "../game/store.js";
import { loadRoom, mergeRoom, type Keepsake } from "../game/room.js";
import { compactBox } from "../game/boxes.js";
import { fetchLeague, loadBoxes, myLeagues, putBoxes, sb, type Account, type CompactBox } from "./cloud.js";

export const BACKUP = "bk:";
export const backupId = (leagueId: string) => `${BACKUP}${leagueId}`;
export const isBackup = (id: string) => id.startsWith(BACKUP);
/** The trophy room's row (D-144): not a league. */
const ROOM = `${BACKUP}~room`;

const SENT = "pl-backup-sent";
/** What this device last sent, per league: its `updated` stamp. */
function sent(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SENT) ?? "{}") as Record<string, number>; } catch { return {}; }
}
function markSent(id: string, updated: number | null) {
  const m = sent();
  if (updated === null) delete m[id]; else m[id] = updated;
  try { localStorage.setItem(SENT, JSON.stringify(m)); } catch { /* storage may be off */ }
}
/** Whether this league's latest change is in the account. */
export const backedUp = (s: { id: string; updated: number }) => sent()[s.id] === s.updated;

const GONE = "pl-backup-gone";
/** Online leagues deleted from this device: a sync doesn't bring them back. */
export function forgetOnline(id: string) {
  try { const m = JSON.parse(localStorage.getItem(GONE) ?? "[]") as string[]; localStorage.setItem(GONE, JSON.stringify([...new Set([...m, id])])); } catch { /* storage may be off */ }
}
const gone = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(GONE) ?? "[]") as string[]); } catch { return new Set(); } };

const secret = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};

/** Copy one offline league to the account (insert or replace). */
export async function backupLeague(s: LeagueSave, me: Account): Promise<void> {
  if (s.online) return;
  const db = await sb();
  const id = backupId(s.id);
  const save: LeagueSave = { ...s, clubs: s.clubs.map((c) => ({ ...c })) };
  const { data, error } = await db.from("leagues").update({ save, name: s.name.slice(0, 80) || "League", updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) {
    const ins = await db.from("leagues").insert({ id, name: s.name.slice(0, 80) || "League", code: `bk-${secret()}`, owner: me.id, save, version: 1 });
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  }
  markSent(s.id, s.updated);
}

/** Box scores ride along, so game logs and the scoreboard come back too. */
export async function backupBoxes(leagueId: string, rows: { key: string; box: CompactBox }[]): Promise<void> {
  await putBoxes(backupId(leagueId), rows);
}

export async function dropBackup(leagueId: string): Promise<void> {
  markSent(leagueId, null);
  const db = await sb();
  const { error } = await db.from("leagues").delete().eq("id", backupId(leagueId));
  if (error) throw new Error(error.message);
}

/** The trophy room in the account: merge both copies, keep the union in both places. */
export async function syncRoom(me: Account): Promise<number> {
  const db = await sb();
  const { data } = await db.from("leagues").select("save").eq("id", ROOM).maybeSingle();
  const remote = Array.isArray(data?.save) ? (data.save as Keepsake[]) : [];
  const all = mergeRoom(remote);
  if (all.length !== remote.length || all.some((k, i) => k.id !== remote[i]?.id)) await pushRoom(me, all);
  return all.length;
}
export async function pushRoom(me: Account, list: Keepsake[] = loadRoom()): Promise<void> {
  const db = await sb();
  const { data, error } = await db.from("leagues").update({ save: list, updated_at: new Date().toISOString() }).eq("id", ROOM).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) {
    const ins = await db.from("leagues").insert({ id: ROOM, name: "Trophy room", code: `bk-${secret()}`, owner: me.id, save: list, version: 1 });
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  }
}

export interface SyncReport { sent: number; restored: number; failed: number }

/**
 * Sign-in sync: send every offline league whose latest change isn't in the
 * account, and bring down every backed-up league this device doesn't have
 * (or has an older copy of). Never deletes anything.
 */
export async function syncAccount(store: SaveStore, me: Account): Promise<SyncReport> {
  const db = await sb();
  const report: SyncReport = { sent: 0, restored: 0, failed: 0 };
  const { data, error } = await db.from("leagues").select("id,updated_at,save->updated").eq("owner", me.id).like("id", `${BACKUP}%`);
  if (error) throw new Error(error.message);
  const remote = new Map((data ?? []).map((r) => [(r.id as string).slice(BACKUP.length), Number((r as { updated?: unknown }).updated) || 0]));
  const local = await store.list();
  const have = new Map(local.map((x) => [x.id, x.updated]));
  for (const [id, updated] of remote) {
    if (id === "~room" || (have.get(id) ?? -1) >= updated) continue;
    try {
      const { data: row, error: e } = await db.from("leagues").select("save").eq("id", backupId(id)).single();
      if (e) throw e;
      const s = migrate(row.save) as LeagueSave;
      await store.save(s);
      markSent(s.id, s.updated);
      report.restored++;
    } catch { report.failed++; }
  }
  // Online leagues this device lost (or never had) come back to My leagues too.
  const skip = gone();
  for (const l of await myLeagues(me).catch(() => [])) {
    if (isBackup(l.id) || have.has(l.id) || skip.has(l.id)) continue;
    try { await store.save(await fetchLeague(l.id)); report.restored++; } catch { report.failed++; }
  }
  for (const x of local) {
    if ((remote.get(x.id) ?? -1) >= x.updated) { markSent(x.id, x.updated); continue; }
    const s = await store.load(x.id);
    if (!s || s.online) continue;
    try {
      await backupLeague(s, me);
      const games = [...(await store.games(`${s.id}:r:`)), ...(await store.games(`${s.id}:p:`))];
      await backupBoxes(s.id, games.map((g) => ({ key: g.key, box: compactBox(g) })));
      report.sent++;
    } catch { report.failed++; }
  }
  return report;
}

/**
 * Every box score of a league's current season this device can reach: its own
 * stored games, then (signed in) the league server's copy for days another
 * member played or a backup restored on this device.
 */
export async function allBoxes(store: SaveStore, save: LeagueSave, me: Account | null): Promise<{ key: string; box: CompactBox }[]> {
  const local = [...(await store.games(`${save.id}:r:`)), ...(await store.games(`${save.id}:p:`))].map((x) => ({ key: x.key, box: compactBox(x) }));
  const played = (save.season?.games.length ?? 0) + (save.post?.state.games.length ?? 0);
  if (!me || local.length >= played) return local;
  try {
    const remote = await loadBoxes(save.online ? save.online.id : backupId(save.id), `${save.id}:`);
    const have = new Set(local.map((x) => x.key));
    return [...local, ...remote.filter((x) => !have.has(x.key))];
  } catch { return local; }
}
