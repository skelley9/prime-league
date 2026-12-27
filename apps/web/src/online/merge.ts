/**
 * Two copies of one online league meet (D-106): this device's and the
 * server's, which someone else changed since. Each person owns their own
 * clubs, so the rule is simple and never loses anyone's work:
 *
 *  - The copy further along the schedule is the base (every day is played
 *    from its seed, so both devices would have played it the same way).
 *  - Every person's clubs come from the copy where that person edited them:
 *    my clubs from mine, everyone else's from the server's.
 *  - League-wide things (settings, phase, the season) come from the base.
 */
import { mergeTx } from "../game/moves.js";
import type { ClubSave, LeagueSave } from "../game/model.js";

/** Club fields a person edits. The season state is the league's. */
const MINE: (keyof ClubSave)[] = ["name", "abbr", "color", "logo", "identity", "park", "home", "slots", "shape", "orderStyle", "tactics", "plan", "style", "manager", "human", "uid", "ready", "rivalry", "formerly"];

const progress = (s: LeagueSave) => {
  const phase = ["build", "season", "post", "done"].indexOf(s.phase);
  // An expansion (D-188) adds clubs in the offseason: the copy with more clubs is further along.
  return [s.seasonNo ?? 1, phase, s.clubs.length, s.season?.next ?? 0, s.post?.state.next ?? 0];
};
const ahead = (a: LeagueSave, b: LeagueSave) => {
  const x = progress(a), y = progress(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
};

type Seat = { uid?: string; at: number };
const newer = (a?: Seat, b?: Seat): Seat | undefined => (!a ? b : !b ? a : a.at >= b.at ? a : b);

export function mergeLeague(local: LeagueSave, remote: LeagueSave, me: string): LeagueSave {
  const base = ahead(local, remote) ? local : remote;
  // Seats (D-190): the latest change to who holds a club wins, from either copy.
  const seats: Record<string, Seat> = {};
  for (const id of new Set([...Object.keys(local.seats ?? {}), ...Object.keys(remote.seats ?? {})])) seats[id] = newer(local.seats?.[id], remote.seats?.[id])!;
  const clubs = base.clubs.map((c, i) => {
    const l = local.clubs[i], r = remote.clubs[i];
    if (!l || !r || l.id !== c.id || r.id !== c.id) return c;
    // A rosters can't change once the season has begun; past the build phase only plans and names travel.
    const w = seats[c.id];
    let src = l.uid === me ? l : r;
    if (w) src = l.uid === w.uid ? l : r.uid === w.uid ? r : src;
    const out: ClubSave = { ...c };
    for (const k of MINE) {
      if (base.phase !== "build" && (k === "slots" || k === "shape")) continue;
      if (src[k] === undefined) delete out[k]; else (out as unknown as Record<string, unknown>)[k] = src[k];
    }
    // A seat given back or freed: the club is the CPU's again, whatever a stale copy says.
    if (w && !w.uid && out.uid) { delete out.uid; out.human = false; out.ready = undefined; out.manager = `CPU · ${out.style}`; }
    return out;
  });
  // Moves (D-114): every move from either copy; `done` stays the base copy's, and settle() carries out the rest.
  const tx = mergeTx(base, base === local ? remote : local);
  return { ...base, clubs, ...(tx ? { tx } : {}), ...(Object.keys(seats).length ? { seats } : {}), online: remote.online, updated: Math.max(local.updated, remote.updated) };
}

/** The seat record after a club changes hands. */
const seated = (s: LeagueSave, changes: Record<string, string | undefined>): LeagueSave["seats"] => {
  const at = Date.now(), out = { ...(s.seats ?? {}) };
  for (const [id, uid] of Object.entries(changes)) out[id] = uid ? { uid, at } : { at };
  return out;
};

/** Clubs a person may still claim: open seats before Opening Day. */
export const openClubs = (s: LeagueSave) => (s.phase === "build" ? s.clubs.filter((c) => !c.uid) : []);

/** Take a club: it becomes yours (a CPU club keeps its roster as a starting point). */
export function claimClub(s: LeagueSave, clubId: string, me: string, manager: string, name?: string): LeagueSave {
  if (s.phase !== "build") throw new Error("Clubs can only change hands before the season starts.");
  const i = s.clubs.findIndex((c) => c.id === clubId);
  const c = s.clubs[i];
  if (!c) throw new Error("That club isn't in this league.");
  if (c.uid && c.uid !== me) throw new Error("Somebody already runs that club.");
  // One club per person unless the league lets a person run several (D-112): then taking a club keeps the others.
  const multi = !!s.settings?.basics?.multiClub;
  const changes: Record<string, string | undefined> = { [clubId]: me };
  const clubs = s.clubs.map((x) => {
    if (multi || x.uid !== me || x.id === clubId) return x;
    changes[x.id] = undefined;
    return { ...x, uid: undefined, human: false, manager: `CPU · ${x.style}` };
  });
  clubs[i] = { ...c, uid: me, human: true, manager, ...(name ? { name } : {}) };
  return { ...s, clubs, seats: seated(s, changes), updated: Date.now(), news: [...s.news, { day: 0, kind: "league", clubs: [clubId], text: `${manager} takes over the ${clubs[i]!.name}.` }] };
}

/**
 * Give a club back to the CPU (D-190): its manager leaves it, or the
 * commissioner frees the seat of someone who went quiet. Either way it is an
 * open seat again that anyone with the code (or the lobby) can take, and its
 * roster stays as a starting point.
 */
export function releaseClub(s: LeagueSave, clubId: string, me: string): LeagueSave {
  if (s.phase !== "build") throw new Error("Clubs can only change hands before the season starts.");
  const c = s.clubs.find((x) => x.id === clubId);
  const boss = !!s.online && s.online.owner === me;
  if (!c || !c.uid || (c.uid !== me && !boss)) throw new Error("You don't run that club.");
  if (c.uid === me && boss && s.clubs.filter((x) => x.uid === me).length === 1) throw new Error("The commissioner keeps at least one club.");
  const clubs = s.clubs.map((x) => (x.id === clubId ? { ...x, uid: undefined, human: false, ready: undefined, manager: `CPU · ${x.style}` } : x));
  const text = c.uid === me ? `${c.manager} hands the ${c.name} back. The seat is open.` : `The commissioner opens the ${c.name}'s seat; ${c.manager} is out.`;
  return { ...s, clubs, seats: seated(s, { [clubId]: undefined }), updated: Date.now(), news: [...s.news, { day: 0, kind: "league", clubs: [clubId], text }] };
}

/** The clubs this person runs. */
export const myClubs = (s: LeagueSave, uid: string | null | undefined) => s.clubs.map((c, i) => ({ c, i })).filter((x) => runs(s, x.c, uid));

/** Six letters, no look-alikes (no O/0, I/1/L). */
export function inviteCode(rand: () => number = Math.random): string {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join("");
}

/**
 * Whether this person runs a club. Offline every human club is run from this
 * device; online only the club with your account on it is yours.
 */
export const runs = (s: LeagueSave, c: ClubSave, uid: string | null | undefined) => c.human && (!s.online || (!!uid && c.uid === uid));

/** The commissioner starts the season and plays the days in an online league (offline: whoever holds the device). */
export const commissioner = (s: LeagueSave, uid: string | null | undefined) => !s.online || (!!uid && s.online.owner === uid);
