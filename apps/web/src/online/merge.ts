/**
 * Two copies of one online league meet (D-106, rebuilt in D-191): this
 * device's and the server's, which someone else changed since. Each device
 * keeps a list of what it changed and hasn't sent yet (`editsOf`), so the rule
 * is simple and never loses anyone's work:
 *
 *  - The copy further along the schedule is the base (every day is played
 *    from its seed, so both devices would have played it the same way).
 *  - Everything else comes from the server, except this device's unsent
 *    changes: to the clubs its person runs, to the CPU's clubs, and to the
 *    league's own settings.
 *  - Moves are a log both copies add to; `reconcile` carries them out.
 */
import { STYLES, type Pool } from "@prime/draft";
import type { DepthChart, SeasonState } from "@prime/season";
import { applyDepth } from "../game/league.js";
import { mergeTx, settle } from "../game/moves.js";
import { whose, type ClubSave, type LeagueSave, type NewsItem } from "../game/model.js";
import type { Moment } from "../game/rookies.js";

/** Club fields a person edits. The season state is the league's, and who holds a club travels by its seat record. */
const MINE: (keyof ClubSave)[] = ["name", "abbr", "color", "logo", "identity", "park", "home", "slots", "shape", "farm", "orderStyle", "tactics", "plan", "style", "ready", "autoPick", "rivalry", "formerly"];
/** The ones that belong to one stretch of the league, an offseason or a season: a change made before Opening Day doesn't reach past it. */
const ROSTER = new Set<keyof ClubSave>(["slots", "shape", "farm", "ready", "autoPick"]);
const LEAGUE = ["name", "settings", "expansion", "opening"] as const;

const progress = (s: LeagueSave) => {
  const phase = ["build", "season", "post", "done"].indexOf(s.phase);
  // An expansion (D-188) adds clubs in the offseason, and a rookie draft goes pick by pick: the copy with more is further along.
  return [s.seasonNo ?? 1, phase, s.clubs.length, s.season?.next ?? 0, s.post?.state.next ?? 0, s.dyn?.draft?.picks.length ?? 0];
};
const ahead = (a: LeagueSave, b: LeagueSave) => {
  const x = progress(a), y = progress(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
};
const stretch = (s: LeagueSave) => `${s.seasonNo ?? 1}|${s.phase === "build" ? "build" : "on"}`;
const byId = (s: LeagueSave) => new Map(s.clubs.map((c) => [c.id, c]));
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const cardsIn = (slots: Record<string, string>) => Object.values(slots).sort().join("|");

/**
 * What a change to a league touched, as short notes a device keeps until the
 * server has them: "c3.slots" (a club's field), "@settings" (a league-wide
 * one), "news:{...}" and "moment:{...}" (a line this change wrote), and "@"
 * for any change at all. "*" when it isn't known: then the clubs its person
 * runs count as changed.
 */
export function editsOf(prev: LeagueSave | null | undefined, next: LeagueSave): string[] {
  if (!prev || prev.id !== next.id) return ["*"];
  const out = ["@"];
  const was = byId(prev);
  for (const c of next.clubs) {
    const p = was.get(c.id);
    if (p === c) continue;
    for (const k of [...MINE, "manager" as const]) if (!same(p?.[k], c[k])) out.push(`${c.id}.${k}`);
  }
  for (const k of LEAGUE) if (!same(prev[k], next[k])) out.push(`@${k}`);
  if (prev.clock?.start !== next.clock?.start) out.push("@clock");
  // A club moving town or a call-up writes its own line. Game days and moves write theirs again wherever they are carried out.
  if (prev.tx === next.tx && !ahead(next, prev)) {
    const news = new Set(prev.news.map((n) => n.text)), moments = new Set((prev.moments ?? []).map((m) => m.id));
    for (const n of next.news.slice(0, 5)) if (!news.has(n.text)) out.push(`news:${JSON.stringify(n)}`);
    for (const m of next.moments ?? []) if (!moments.has(m.id)) out.push(`moment:${JSON.stringify(m)}`);
  }
  return out;
}
const written = <T,>(edits: Set<string>, tag: string): T[] => [...edits].filter((e) => e.startsWith(tag)).map((e) => JSON.parse(e.slice(tag.length)) as T);

type Seat = { uid?: string; at: number };
/**
 * Two records of who holds a club. The later one wins, except when two people
 * took the same open seat: then the one the server heard first keeps it
 * (D-191), whatever the clocks on their phones say.
 */
const seatOf = (local?: Seat, remote?: Seat): Seat | undefined =>
  !local ? remote : !remote ? local : local.uid && remote.uid && local.uid !== remote.uid ? remote : local.at >= remote.at ? local : remote;

/** The lineup, rotation and bullpen the season plays for a club, in this copy. */
const chartOf = (s: LeagueSave, club: string): DepthChart | undefined => {
  const st = s.post?.state ?? s.season, i = st?.clubs.indexOf(club) ?? -1;
  return i < 0 ? undefined : st!.depth[i];
};

type RookieBoard = NonNullable<NonNullable<LeagueSave["dyn"]>["draft"]>;
/**
 * A club's reserve and the rookie draft's picks have to tell the same story
 * (D-191): the reserve may come from a copy that hadn't seen the latest picks,
 * or that made one somebody else beat it to.
 */
function drafted(club: ClubSave, board: RookieBoard, seen: RookieBoard | undefined): void {
  const his = (d: RookieBoard | undefined) => new Set((d?.season === board.season ? d.picks : []).filter((id, k): id is string => !!id && board.order[k] === club.id));
  const now = his(board), was = his(seen);
  const farm = (club.farm ?? []).filter((id) => now.has(id) || !was.has(id));
  for (const id of now) if (!was.has(id) && !farm.includes(id)) farm.push(id);
  if (farm.length) club.farm = farm; else delete club.farm;
}

/** Join this device's copy and the server's. `edits`: what this device changed and hasn't sent (from `editsOf`). */
export function mergeLeague(local: LeagueSave, remote: LeagueSave, me: string, edits: Iterable<string> = ["*"]): LeagueSave {
  const mine = new Set(edits), unknown = mine.has("*");
  const base = ahead(local, remote) ? local : remote;
  // Seats (D-190): the latest change to who holds a club wins, from either copy.
  const seats: Record<string, Seat> = {};
  for (const id of new Set([...Object.keys(local.seats ?? {}), ...Object.keys(remote.seats ?? {})])) seats[id] = seatOf(local.seats?.[id], remote.seats?.[id])!;
  const L = byId(local), R = byId(remote), together = stretch(local) === stretch(remote), sameSeason = (local.seasonNo ?? 1) === (remote.seasonNo ?? 1);
  const charts = new Map<string, DepthChart>();
  const clubs = base.clubs.map((c) => {
    const l = L.get(c.id), r = R.get(c.id);
    if (!l || !r) return c;
    const seat = seats[c.id], holder = seat ? seat.uid : r.uid;
    // This device's changes count for a club its person runs or the CPU runs, when this copy has the club in the hands it ended up in. Another person's club is always theirs.
    const here = l.uid === holder && (holder ? holder === me : !unknown);
    const from = (k: string) => (here && (unknown || mine.has(`${c.id}.${k}`)) ? l : r);
    const out: ClubSave = { ...c };
    for (const k of MINE) {
      if (!together && (ROSTER.has(k) || (k === "plan" && !sameSeason))) continue;
      const src = from(k);
      if (base.phase !== "build" && (k === "slots" || k === "shape")) {
        // Once the season is on, moves change a roster; the order it is written in is still its manager's.
        if (k === "slots" && src !== (base === local ? l : r) && cardsIn(src.slots) === cardsIn(c.slots)) {
          out.slots = src.slots;
          const chart = chartOf(src === l ? local : remote, c.id);
          if (chart) charts.set(c.id, chart);
        }
        continue;
      }
      if (src[k] === undefined) delete out[k]; else (out as unknown as Record<string, unknown>)[k] = src[k];
    }
    // A town found for a club on Opening Day (D-204): a copy from before it has nothing to put in its place.
    if (base.phase !== "build" && !out.home && (l.home ?? r.home)?.late) out.home = l.home ?? r.home;
    if (base.phase === "build" && base.dyn?.draft) drafted(out, base.dyn.draft, (from("farm") === l ? local : remote).dyn?.draft);
    if (holder) {
      out.uid = holder;
      out.human = true;
      out.manager = l.uid === holder && (r.uid !== holder || (here && mine.has(`${c.id}.manager`))) ? l.manager : r.uid === holder ? r.manager : c.manager;
    } else if (seat) {
      // A seat given back or freed: the club is the CPU's again, whatever a stale copy says.
      delete out.uid;
      delete out.ready;
      out.human = false;
      out.manager = cpuManager(out);
    }
    return out;
  });
  // Settings, the calendar and the moves log belong to the stretch they were made in (D-194): a copy from last season brings none of them into this one.
  const league = <K extends (typeof LEAGUE)[number]>(k: K): LeagueSave[K] => (unknown || (!together && k !== "name") ? base : mine.has(`@${k}`) ? local : remote)[k];
  const clock = unknown || !together || local.clock?.start === remote.clock?.start ? base.clock : mine.has("@clock") ? local.clock : remote.clock;
  const played = <T extends SeasonState | undefined>(st: T): T => (st && charts.size ? { ...st, depth: st.depth.map((d, i) => charts.get(st.clubs[i]!) ?? d) } : st);
  const news = written<NewsItem>(mine, "news:").filter((n) => !base.news.some((x) => x.text === n.text));
  const moments = written<Moment>(mine, "moment:").filter((m) => !base.moments?.some((x) => x.id === m.id));
  // Moves (D-114): every move from either copy; `done` stays the base copy's, and settle() carries out the rest.
  const tx = together ? mergeTx(base, base === local ? remote : local) : base.tx;
  const expansion = league("expansion"), opening = league("opening"), season = played(base.season);
  const out: LeagueSave = {
    ...base, name: league("name"), settings: league("settings"), clubs, online: remote.online, updated: Math.max(local.updated, remote.updated),
    ...(news.length ? { news: [...news, ...base.news].slice(0, 300) } : {}),
    ...(moments.length ? { moments: [...(base.moments ?? []), ...moments] } : {}),
    ...(season ? { season } : {}),
    ...(base.post ? { post: { ...base.post, state: played(base.post.state) } } : {}),
    ...(tx ? { tx } : {}), ...(Object.keys(seats).length ? { seats } : {}),
  };
  if (expansion) out.expansion = expansion; else delete out.expansion;
  if (opening) out.opening = opening; else delete out.opening;
  if (clock) out.clock = clock; else delete out.clock;
  return out;
}

/**
 * The second half of a merge, with the league's cards at hand: carry out the
 * moves this copy hasn't (D-114), then put back a lineup its manager changed
 * in the same breath as a signing or a trade.
 */
export function reconcile(merged: LeagueSave, local: LeagueSave, me: string, edits: Iterable<string>, pool: Pool): LeagueSave {
  const mine = new Set(edits);
  let out = settle(merged, pool);
  if (out.phase === "build" || stretch(out) !== stretch(local)) return out;
  for (const l of local.clubs) {
    if (l.uid !== me || !(mine.has("*") || mine.has(`${l.id}.slots`))) continue;
    const i = out.clubs.findIndex((c) => c.id === l.id), c = out.clubs[i];
    const moved = c && Object.keys({ ...c.slots, ...l.slots }).some((k) => c.slots[k] !== l.slots[k]);
    if (!c || c.uid !== me || !moved || cardsIn(c.slots) !== cardsIn(l.slots)) continue;
    const clubs = [...out.clubs];
    clubs[i] = { ...c, slots: { ...l.slots } };
    out = applyDepth({ ...out, clubs }, i, pool);
  }
  return out;
}

const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => equal(x[k], y[k]));
};
/**
 * Do two copies of a league say the same? What only a device knows (when it
 * was last touched, which club is open, the version) doesn't count (D-193).
 * Several phones that play the same due day end up with the same league: the
 * first one writes it, the others have nothing left to send.
 */
export function sameLeague(a: LeagueSave, b: LeagueSave): boolean {
  const bare = ({ updated: _u, active: _a, online: _o, ...rest }: LeagueSave) => rest;
  return equal(bare(a), bare(b));
}

/** Who runs a club nobody holds: the CPU, in the club's style. */
export const cpuManager = (c: ClubSave) => c.real ? `CPU · the ${c.real.year} roster` : `CPU · ${STYLES.find((x) => x.id === c.style)?.name ?? c.style}`;

/** The day a seat change goes in the news under: the last one played. */
const today = (s: LeagueSave) => s.post?.state.games.at(-1)?.day ?? s.season?.games?.at(-1)?.day ?? 0;

/** The seat record after a club changes hands. */
const seated = (s: LeagueSave, changes: Record<string, string | undefined>): LeagueSave["seats"] => {
  const at = Date.now(), out = { ...(s.seats ?? {}) };
  for (const [id, uid] of Object.entries(changes)) out[id] = uid ? { uid, at } : { at };
  return out;
};

/** Clubs a person may still take: any the CPU runs, before the season or during it (D-191). */
export const openClubs = (s: LeagueSave) => s.clubs.filter((c) => !c.uid);

/**
 * Take a club: it becomes yours. Before Opening Day its CPU roster is a
 * starting point; once the season is on, a late friend takes over a CPU club
 * as it stands (D-191): the record and the roster come with it, and the
 * lineup, the pitching and the moves are theirs from then on.
 */
export function claimClub(s: LeagueSave, clubId: string, me: string, manager: string, name?: string): LeagueSave {
  const i = s.clubs.findIndex((c) => c.id === clubId);
  const c = s.clubs[i];
  if (!c) throw new Error("That club isn't in this league.");
  if (c.uid && c.uid !== me) throw new Error(`Somebody just took the ${c.name}. Pick another club.`);
  // One club per person unless the league lets a person run several (D-112): then taking a club keeps the others.
  const multi = !!s.settings?.basics?.multiClub;
  if (s.phase !== "build" && !multi && s.clubs.some((x) => x.uid === me && x.id !== clubId)) throw new Error("You already run a club this season. Clubs can be swapped before Opening Day.");
  const changes: Record<string, string | undefined> = { [clubId]: me };
  const clubs = s.clubs.map((x) => {
    if (multi || x.uid !== me || x.id === clubId) return x;
    changes[x.id] = undefined;
    return { ...x, uid: undefined, human: false, manager: cpuManager(x) };
  });
  clubs[i] = { ...c, uid: me, human: true, manager, ...(name ? { name } : {}) };
  return { ...s, clubs, seats: seated(s, changes), updated: Date.now(), news: [{ day: today(s), kind: "league", clubs: [clubId], text: `${manager} takes over the ${clubs[i]!.name}.` }, ...s.news] };
}

/**
 * Give a club back to the CPU (D-190): its manager leaves it, or the
 * commissioner frees the seat of someone who went quiet. Either way it is an
 * open seat again that anyone with the code (or the lobby) can take, and its
 * roster stays as a starting point. During the season (D-191) the CPU plays
 * on with the club as it is until somebody takes it.
 */
export function releaseClub(s: LeagueSave, clubId: string, me: string): LeagueSave {
  const c = s.clubs.find((x) => x.id === clubId);
  const boss = !!s.online && s.online.owner === me;
  if (!c || !c.uid || (c.uid !== me && !boss)) throw new Error("You don't run that club.");
  if (c.uid === me && boss && s.clubs.filter((x) => x.uid === me).length === 1) throw new Error("The commissioner keeps at least one club.");
  const clubs = s.clubs.map((x) => (x.id === clubId ? { ...x, uid: undefined, human: false, ready: undefined, manager: cpuManager(x) } : x));
  const text = c.uid === me ? `${c.manager} hands the ${c.name} back. The seat is open.` : `The commissioner opens the ${whose(c.name)} seat; ${c.manager} is out.`;
  return { ...s, clubs, seats: seated(s, { [clubId]: undefined }), updated: Date.now(), news: [{ day: today(s), kind: "league", clubs: [clubId], text }, ...s.news] };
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

/** The ids of the clubs this person runs: what "my club" means on every screen (D-191). */
export const mineIds = (s: LeagueSave, uid: string | null | undefined): Set<string> => new Set(s.clubs.filter((c) => runs(s, c, uid)).map((c) => c.id));

/**
 * The club a screen opens on (D-191): the league's active one when this
 * person runs it, else the first club they run. `active` travels with the
 * save, so in an online league it is the commissioner's club for everyone.
 */
export function homeClub(s: LeagueSave, uid: string | null | undefined): number {
  const a = s.clubs[s.active];
  if (a && runs(s, a, uid)) return s.active;
  const i = s.clubs.findIndex((c) => runs(s, c, uid));
  return i >= 0 ? i : Math.max(0, Math.min(s.active, s.clubs.length - 1));
}

/** The commissioner starts the season and plays the days in an online league (offline: whoever holds the device). */
export const commissioner = (s: LeagueSave, uid: string | null | undefined) => !s.online || (!!uid && s.online.owner === uid);
