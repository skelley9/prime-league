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

export function mergeLeague(local: LeagueSave, remote: LeagueSave, me: string): LeagueSave {
  const base = ahead(local, remote) ? local : remote;
  const clubs = base.clubs.map((c, i) => {
    const l = local.clubs[i], r = remote.clubs[i];
    if (!l || !r || l.id !== c.id || r.id !== c.id) return c;
    // A rosters can't change once the season has begun; past the build phase only plans and names travel.
    const src = l.uid === me ? l : r;
    const out: ClubSave = { ...c };
    for (const k of MINE) {
      if (base.phase !== "build" && (k === "slots" || k === "shape")) continue;
      if (src[k] === undefined) delete out[k]; else (out as unknown as Record<string, unknown>)[k] = src[k];
    }
    return out;
  });
  // Moves (D-114): every move from either copy; `done` stays the base copy's, and settle() carries out the rest.
  const tx = mergeTx(base, base === local ? remote : local);
  return { ...base, clubs, ...(tx ? { tx } : {}), online: remote.online, updated: Math.max(local.updated, remote.updated) };
}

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
  const clubs = s.clubs.map((x) => (!multi && x.uid === me && x.id !== clubId ? { ...x, uid: undefined, human: false, manager: `CPU · ${x.style}` } : x));
  clubs[i] = { ...c, uid: me, human: true, manager, ...(name ? { name } : {}) };
  return { ...s, clubs, updated: Date.now(), news: [...s.news, { day: 0, kind: "league", clubs: [clubId], text: `${manager} takes over the ${clubs[i]!.name}.` }] };
}

/** Give a club back to the CPU (a person who runs several and wants fewer). */
export function releaseClub(s: LeagueSave, clubId: string, me: string): LeagueSave {
  if (s.phase !== "build") throw new Error("Clubs can only change hands before the season starts.");
  const c = s.clubs.find((x) => x.id === clubId);
  if (!c || c.uid !== me) throw new Error("You don't run that club.");
  if (s.online?.owner === me && s.clubs.filter((x) => x.uid === me).length === 1) throw new Error("The commissioner keeps at least one club.");
  const clubs = s.clubs.map((x) => (x.id === clubId ? { ...x, uid: undefined, human: false, manager: `CPU · ${x.style}` } : x));
  return { ...s, clubs, updated: Date.now(), news: [...s.news, { day: 0, kind: "league", clubs: [clubId], text: `The ${c.name} go back to the CPU.` }] };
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
