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
import { fetchLeague, myLeagues, putBoxes, sb, unsent, type Account, type CompactBox } from "./cloud.js";

export const BACKUP = "bk:";
export const backupId = (leagueId: string) => `${BACKUP}${leagueId}`;
export const isBackup = (id: string) => id.startsWith(BACKUP);
/**
 * The trophy room's row (D-144): not a league. One per account (D-191): the
 * first version used one id for everybody, so on a shared server only the
 * first person to sign up could keep a room. Their old row is read once,
 * folded into the new one and removed.
 */
const ROOM = `${BACKUP}~room`;
const roomId = (me: Account) => `${ROOM}:${me.id}`;

/**
 * Where this account's backup of a league lives. Normally `bk:<league id>`;
 * a league that came in by save code can already be backed up by the friend
 * who sent it, and then this account's copy takes a row of its own (D-191).
 */
const ownId = (leagueId: string, me: Account) => `${BACKUP}${leagueId}~${me.id.slice(0, 8)}`;
const leagueOf = (rowId: string) => rowId.slice(BACKUP.length).replace(/~[0-9a-f]{8}$/, "");
const MOVED = "pl-backup-own";
const moved = (): string[] => { try { return JSON.parse(localStorage.getItem(MOVED) ?? "[]") as string[]; } catch { return []; } };
const markMoved = (id: string) => { try { localStorage.setItem(MOVED, JSON.stringify([...new Set([...moved(), id])])); } catch { /* storage may be off */ } };
/** The row this device backs a league up to. */
export const rowOf = (leagueId: string, me: Account) => (moved().includes(leagueId) ? ownId(leagueId, me) : backupId(leagueId));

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
/** Online leagues an older version of the site hid on this device: a sync doesn't bring them back (they can still be opened from Join). */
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
  const save: LeagueSave = { ...s, clubs: s.clubs.map((c) => ({ ...c })) };
  const name = s.name.slice(0, 80) || "League";
  for (const id of new Set([rowOf(s.id, me), ownId(s.id, me)])) {
    const { data, error } = await db.from("leagues").update({ save, name, updated_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) {
      const ins = await db.from("leagues").insert({ id, name, code: `bk-${secret()}`, owner: me.id, save, version: 1 });
      // Taken, and not by this account (an update would have found it): use a row of our own.
      if (ins.error?.code === "23505" && id !== ownId(s.id, me)) { markMoved(s.id); continue; }
      if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
    }
    markSent(s.id, s.updated);
    return;
  }
}

/** Box scores ride along, so game logs and the scoreboard come back too. */
export async function backupBoxes(leagueId: string, rows: { key: string; box: CompactBox }[], me: Account): Promise<void> {
  await putBoxes(rowOf(leagueId, me), rows);
}

export async function dropBackup(leagueId: string, me: Account): Promise<void> {
  markSent(leagueId, null);
  const db = await sb();
  const { error } = await db.from("leagues").delete().in("id", [backupId(leagueId), ownId(leagueId, me)]).eq("owner", me.id);
  if (error) throw new Error(error.message);
}

/** The trophy room in the account: merge both copies, keep the union in both places. */
export async function syncRoom(me: Account): Promise<number> {
  const db = await sb();
  const { data } = await db.from("leagues").select("id,save").in("id", [roomId(me), ROOM]).eq("owner", me.id);
  const rows = (data ?? []) as { id: string; save: unknown }[];
  const listOf = (id: string) => { const r = rows.find((x) => x.id === id)?.save; return Array.isArray(r) ? (r as Keepsake[]) : []; };
  const remote = listOf(roomId(me)), old = listOf(ROOM);
  const all = mergeRoom([...remote, ...old.filter((k) => !remote.some((x) => x.id === k.id))]);
  if (all.length !== remote.length || all.some((k, i) => k.id !== remote[i]?.id)) await pushRoom(me, all);
  if (rows.some((r) => r.id === ROOM)) await db.from("leagues").delete().eq("id", ROOM).eq("owner", me.id);
  return all.length;
}
export async function pushRoom(me: Account, list: Keepsake[] = loadRoom()): Promise<void> {
  const db = await sb();
  const { data, error } = await db.from("leagues").update({ save: list, updated_at: new Date().toISOString() }).eq("id", roomId(me)).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) {
    const ins = await db.from("leagues").insert({ id: roomId(me), name: "Trophy room", code: `bk-${secret()}`, owner: me.id, save: list, version: 1 });
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  }
}

/**
 * The league list keeps up too (D-191): an online league that moved on while
 * this device wasn't looking gets its newer copy, unless something here is
 * still waiting to be sent (opening it joins the two). `open` is the league on
 * screen, which follows the server by itself. True when anything changed.
 */
export async function freshenLeagues(store: SaveStore, open?: string): Promise<boolean> {
  const rows = (await store.list()).filter((x) => x.online && x.id !== open && !unsent(x.id).size);
  if (!rows.length) return false;
  const db = await sb();
  const { data, error } = await db.from("leagues").select("id,version").in("id", rows.map((x) => x.id));
  if (error) throw new Error(error.message);
  const now = new Map((data ?? []).map((r) => [r.id as string, r.version as number]));
  let any = false;
  for (const x of rows) {
    if ((now.get(x.id) ?? 0) <= x.online!.version) continue;
    const s = await fetchLeague(x.id);
    // A change made here in the meantime goes first.
    if (unsent(x.id).size) continue;
    await store.save(s);
    any = true;
  }
  return any;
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
  const mine = ((data ?? []) as { id: string; updated?: unknown }[]).filter((r) => !r.id.startsWith(ROOM));
  for (const r of mine) if (r.id === ownId(leagueOf(r.id), me)) markMoved(leagueOf(r.id));
  const remote = new Map(mine.map((r) => [leagueOf(r.id), Number(r.updated) || 0]));
  const local = await store.list();
  const have = new Map(local.map((x) => [x.id, x.updated]));
  for (const [id, updated] of remote) {
    if ((have.get(id) ?? -1) >= updated) continue;
    try {
      const { data: row, error: e } = await db.from("leagues").select("save").eq("id", rowOf(id, me)).single();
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
    try {
      const s = await fetchLeague(l.id);
      // Joining a league while this runs already saved it (with the club just taken): leave that copy alone.
      if (!(await store.load(l.id))) { await store.save(s); report.restored++; }
    } catch { report.failed++; }
  }
  for (const x of local) {
    if ((remote.get(x.id) ?? -1) >= x.updated) { markSent(x.id, x.updated); continue; }
    const s = await store.load(x.id);
    if (!s || s.online) continue;
    try {
      await backupLeague(s, me);
      const games = [...(await store.games(`${s.id}:r:`)), ...(await store.games(`${s.id}:p:`)), ...(await store.games(`${s.id}:s:`))];
      await backupBoxes(s.id, games.map((g) => ({ key: g.key, box: compactBox(g) })), me);
      report.sent++;
    } catch { report.failed++; }
  }
  return report;
}
