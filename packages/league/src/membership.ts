/**
 * Membership: creating a league, inviting people, joining, and getting to
 * draft day with every seat filled. Pure functions over a LeagueState; the
 * app stores the state and calls these. Every refusal comes back as a
 * plain-English reason the screen can show as is.
 *
 * The flow (docs/LEAGUES.md):
 *   create  -> the commissioner names the league and their own club; every other
 *              seat is open (for people) or CPU.
 *   invite  -> one link and a short code ("SLIDER-4821") to paste anywhere; or a
 *              seat-specific invite for one person.
 *   join    -> open the link, name a club (suggestions offered), done. No form,
 *              no approval unless the commissioner turned it on.
 *   draft   -> the commissioner presses start; open seats become CPU clubs if
 *              CPU fill is on, so the draft never waits for a no-show.
 */
import { Rng } from "@prime/engine";
import { suggestClubNames, validateClubName } from "./names.js";
import type { LeagueSettings } from "./settings.js";

export type Phase = "forming" | "drafting" | "season" | "playoffs" | "offseason" | "complete";
export type Role = "commissioner" | "manager" | "coManager";

export interface Person {
  userId: string;
  name: string;
}

export interface Member extends Person {
  role: Role;
  clubId: string | null;
  joinedAt: number;
}

export interface Club {
  id: string;
  name: string;
  /** Who runs it; null = an open seat or a CPU club. */
  managerId: string | null;
  /** A CPU club (or a seat that will become one). */
  cpu: boolean;
  /** Draft style for CPU clubs and for auto-picks. */
  style: string;
  /** CPU is running a human club's lineup while its manager is away. */
  autopilot: boolean;
}

export interface Invite {
  code: string;
  createdBy: string;
  createdAt: number;
  /** null = never expires. */
  expiresAt: number | null;
  /** null = unlimited. */
  maxUses: number | null;
  uses: number;
  /** A seat held for this invite. */
  clubId: string | null;
  revoked: boolean;
}

export interface JoinRequest extends Person {
  at: number;
  code: string;
  clubName: string;
}

export interface LeagueEvent {
  at: number;
  kind: string;
  text: string;
}

export interface LeagueState {
  id: string;
  phase: Phase;
  settings: LeagueSettings;
  clubs: Club[];
  members: Member[];
  invites: Invite[];
  requests: JoinRequest[];
  log: LeagueEvent[];
}

export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const no = <T>(reason: string): Result<T> => ({ ok: false, reason });

/** Baseball words for invite codes: easy to say out loud, hard to mistype. */
const CODE_WORDS = [
  "SLIDER", "BUNT", "DINGER", "FUNGO", "CLEATS", "BULLPEN", "DUGOUT", "PENNANT", "HOMER", "CURVE", "SINKER", "RHUBARB",
  "BLEACH", "SHOEBOX", "SQUEEZE", "TEXAS", "CAN-OF-CORN", "HOT-CORNER", "SEEDS", "WALKOFF", "BASEPATH", "SCOREBOOK",
  "KNUCKLE", "CHANGEUP", "TATER", "MOONSHOT", "ROSIN", "LINEUP", "BATBOY", "GRANDSLAM", "SPITTER", "OUTFIELD",
].filter((w) => !w.includes("-"));

/** A short invite code, e.g. "SLIDER-4821" (digits 2-9 only: no 0/O or 1/I mix-ups). */
export function makeCode(seed: string, taken: Set<string> = new Set()): string {
  const rng = new Rng(`code:${seed}`);
  for (let i = 0; i < 1000; i++) {
    const w = CODE_WORDS[Math.floor(rng.next() * CODE_WORDS.length)]!;
    const n = Array.from({ length: 4 }, () => 2 + Math.floor(rng.next() * 8)).join("");
    const code = `${w}-${n}`;
    if (!taken.has(code)) return code;
  }
  throw new Error("could not make a unique invite code");
}

/** Codes are typed by people: case, spaces and a missing dash are forgiven. */
export function normalizeCode(input: string): string {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^([A-Z]+)(\d{4})$/);
  return m ? `${m[1]}-${m[2]}` : s;
}

export function joinLink(base: string, code: string): string {
  return `${base.replace(/\/$/, "")}/join/${code}`;
}

const event = (s: LeagueState, at: number, kind: string, text: string): LeagueState => ({ ...s, log: [...s.log, { at, kind, text }] });

/** A new league: the commissioner's club, open seats for people, CPU seats for the rest, and one league invite. */
export function createLeague(args: { id: string; settings: LeagueSettings; commissioner: Person; clubName: string; now: number; cpuStyles?: string[] }): Result<LeagueState> {
  const { id, settings, commissioner, clubName, now } = args;
  const bad = validateClubName(clubName);
  if (bad) return no(bad);
  const n = settings.basics.teams, humans = Math.min(settings.basics.humanSeats, n);
  const styles = args.cpuStyles?.length ? args.cpuStyles : ["balanced"];
  const cpuNames = suggestClubNames(`${id}:cpu`, n, [clubName]);
  const clubs: Club[] = Array.from({ length: n }, (_, i) => ({
    id: `c${i + 1}`,
    name: i === 0 ? clubName.trim() : i < humans ? `Open seat ${i + 1}` : cpuNames[i] ?? `Club ${i + 1}`,
    managerId: i === 0 ? commissioner.userId : null,
    cpu: i >= humans,
    style: i === 0 ? "balanced" : styles[i % styles.length]!,
    autopilot: false,
  }));
  const code = makeCode(`${id}:0`);
  let s: LeagueState = {
    id, phase: "forming", settings, clubs,
    members: [{ ...commissioner, role: "commissioner", clubId: "c1", joinedAt: now }],
    invites: [{ code, createdBy: commissioner.userId, createdAt: now, expiresAt: null, maxUses: null, uses: 0, clubId: null, revoked: false }],
    requests: [], log: [],
  };
  s = event(s, now, "create", `${commissioner.name} founded ${settings.basics.name}.`);
  return ok(s);
}

const isCommish = (s: LeagueState, userId: string) => s.members.some((m) => m.userId === userId && m.role === "commissioner");
const member = (s: LeagueState, userId: string) => s.members.find((m) => m.userId === userId);

/** Who may invite: the commissioner always; anyone in the league when the league is open by link or public. */
export function canInvite(s: LeagueState, userId: string): boolean {
  return isCommish(s, userId) || (!!member(s, userId) && s.settings.basics.visibility !== "private");
}

export function createInvite(s: LeagueState, by: string, opts: { now: number; expiresInHours?: number; maxUses?: number; clubId?: string }): Result<{ state: LeagueState; invite: Invite }> {
  if (!canInvite(s, by)) return no("Only the commissioner can invite people to this league.");
  if (opts.clubId) {
    const c = s.clubs.find((x) => x.id === opts.clubId);
    if (!c) return no("That seat doesn't exist.");
    if (c.managerId) return no(`${c.name} already has a manager.`);
    if (!isCommish(s, by)) return no("Only the commissioner can hold a seat for someone.");
  }
  const taken = new Set(s.invites.map((i) => i.code));
  const invite: Invite = {
    code: makeCode(`${s.id}:${s.invites.length}:${opts.now}`, taken), createdBy: by, createdAt: opts.now,
    expiresAt: opts.expiresInHours ? opts.now + opts.expiresInHours * 3600_000 : null,
    maxUses: opts.clubId ? 1 : opts.maxUses ?? null, uses: 0, clubId: opts.clubId ?? null, revoked: false,
  };
  return ok({ state: { ...s, invites: [...s.invites, invite] }, invite });
}

export function revokeInvite(s: LeagueState, by: string, code: string): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can cancel invites.");
  if (!s.invites.some((i) => i.code === code)) return no("No such invite.");
  return ok({ ...s, invites: s.invites.map((i) => (i.code === code ? { ...i, revoked: true } : i)) });
}

/** What someone opening an invite sees before they join: the league, the open seats, name ideas. */
export function preview(s: LeagueState, code: string, now: number) {
  const inv = s.invites.find((i) => i.code === normalizeCode(code));
  const problem = inviteProblem(s, inv, now);
  const open = openSeats(s, inv ?? null);
  return {
    league: s.settings.basics.name,
    commissioner: s.members.find((m) => m.role === "commissioner")?.name ?? "",
    phase: s.phase,
    clubs: s.clubs.length,
    people: s.members.length,
    openSeats: open.length,
    needsApproval: !s.settings.basics.autoApprove,
    problem,
    suggestions: suggestClubNames(`${s.id}:${code}:${s.members.length}`, 4, s.clubs.map((c) => c.name)),
  };
}

function inviteProblem(s: LeagueState, inv: Invite | undefined, now: number): string | null {
  if (!inv) return "That code doesn't match an invite. Check the spelling, or ask for a new link.";
  if (inv.revoked) return "This invite was cancelled by the commissioner.";
  if (inv.expiresAt !== null && now > inv.expiresAt) return "This invite has expired. Ask the commissioner for a new one.";
  if (inv.maxUses !== null && inv.uses >= inv.maxUses) return "This invite has already been used.";
  if (openSeats(s, inv).length === 0) return "The league is full.";
  return null;
}

/**
 * Seats a newcomer can take: a seat held for this invite; else an open seat for
 * people; else, before the draft, a CPU seat (the league grows its human
 * count); after the draft, a CPU club or an autopiloted one only if the
 * league lets new managers take over.
 */
function openSeats(s: LeagueState, inv: Invite | null): Club[] {
  if (inv?.clubId) return s.clubs.filter((c) => c.id === inv.clubId && !c.managerId);
  const held = new Set(s.invites.filter((i) => i.clubId && !i.revoked && (i.maxUses === null || i.uses < i.maxUses)).map((i) => i.clubId));
  const free = s.clubs.filter((c) => !c.managerId && !held.has(c.id));
  const human = free.filter((c) => !c.cpu);
  if (human.length) return human;
  if (s.phase === "forming") return free;
  return s.settings.activity.replaceInactive ? free : [];
}

/** Join with a code. Returns "joined" with a seat, or "pending" when the commissioner approves joins. */
export function join(s: LeagueState, args: Person & { code: string; clubName: string; now: number }): Result<{ state: LeagueState; status: "joined" | "pending" | "already" }> {
  const existing = member(s, args.userId);
  if (existing) return ok({ state: s, status: "already" });
  const code = normalizeCode(args.code);
  const inv = s.invites.find((i) => i.code === code);
  const problem = inviteProblem(s, inv, args.now);
  if (problem) return no(problem);
  const bad = validateClubName(args.clubName, s.clubs.filter((c) => c.managerId).map((c) => c.name));
  if (bad) return no(bad);
  if (!s.settings.basics.autoApprove) {
    if (s.requests.some((r) => r.userId === args.userId)) return ok({ state: s, status: "pending" });
    const req: JoinRequest = { userId: args.userId, name: args.name, at: args.now, code, clubName: args.clubName.trim() };
    return ok({ state: event({ ...s, requests: [...s.requests, req] }, args.now, "request", `${args.name} asked to join.`), status: "pending" });
  }
  return seat(s, args, inv!, args.clubName);
}

function seat(s: LeagueState, p: Person & { now: number }, inv: Invite, clubName: string): Result<{ state: LeagueState; status: "joined" }> {
  const seats = openSeats(s, inv);
  const club = seats[0];
  if (!club) return no("The league is full.");
  const tookCpu = club.cpu;
  const clubs = s.clubs.map((c) => (c.id === club.id ? { ...c, name: clubName.trim(), managerId: p.userId, cpu: false, autopilot: false } : c));
  const settings = tookCpu && s.phase === "forming"
    ? { ...s.settings, basics: { ...s.settings.basics, humanSeats: Math.min(s.settings.basics.teams, s.settings.basics.humanSeats + 1) } }
    : s.settings;
  const next: LeagueState = {
    ...s, settings, clubs,
    members: [...s.members, { userId: p.userId, name: p.name, role: "manager", clubId: club.id, joinedAt: p.now }],
    invites: s.invites.map((i) => (i.code === inv.code ? { ...i, uses: i.uses + 1 } : i)),
    requests: s.requests.filter((r) => r.userId !== p.userId),
  };
  const how = tookCpu && s.phase !== "forming" ? ` and took over ${club.name}` : "";
  return ok({ state: event(next, p.now, "join", `${p.name} joined${how} as manager of ${clubName.trim()}.`), status: "joined" });
}

export function approve(s: LeagueState, by: string, userId: string, now: number): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can approve requests.");
  const req = s.requests.find((r) => r.userId === userId);
  if (!req) return no("No request from that person.");
  const inv = s.invites.find((i) => i.code === req.code);
  if (!inv) return no("The invite behind this request no longer exists.");
  const r = seat(s, { userId, name: req.name, now }, inv, req.clubName);
  return r.ok ? ok(r.value.state) : r;
}

export function decline(s: LeagueState, by: string, userId: string): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can decline requests.");
  return ok({ ...s, requests: s.requests.filter((r) => r.userId !== userId) });
}

/** Add a second manager to a club (when the league allows co-managers). */
export function addCoManager(s: LeagueState, by: string, p: Person, now: number): Result<LeagueState> {
  if (!s.settings.basics.coManagers) return no("This league doesn't allow co-managers.");
  const m = member(s, by);
  if (!m?.clubId) return no("Only a club's manager can add a co-manager.");
  if (member(s, p.userId)) return no(`${p.name} is already in this league.`);
  return ok(event({ ...s, members: [...s.members, { ...p, role: "coManager", clubId: m.clubId, joinedAt: now }] }, now, "comanager", `${p.name} now co-manages ${s.clubs.find((c) => c.id === m.clubId)?.name}.`));
}

/** Leave the league: before the draft the seat reopens; after it, the CPU runs the club until someone takes it over. */
export function leave(s: LeagueState, userId: string, now: number): Result<LeagueState> {
  const m = member(s, userId);
  if (!m) return no("Not in this league.");
  if (m.role === "commissioner") return no("Hand the league to another manager before you leave.");
  const coManagers = s.members.filter((x) => x.clubId === m.clubId && x.userId !== userId);
  const clubs = s.clubs.map((c) => {
    if (c.id !== m.clubId || m.role === "coManager") return c;
    const heir = coManagers[0];
    if (heir) return { ...c, managerId: heir.userId };
    return s.phase === "forming" ? { ...c, managerId: null, name: `Open seat ${c.id.slice(1)}` } : { ...c, managerId: null, autopilot: true };
  });
  const members = s.members.filter((x) => x.userId !== userId).map((x) => (x.clubId === m.clubId && m.role !== "coManager" && x === coManagers[0] ? { ...x, role: "manager" as Role } : x));
  return ok(event({ ...s, clubs, members }, now, "leave", `${m.name} left the league.`));
}

export function remove(s: LeagueState, by: string, userId: string, now: number): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can remove a manager.");
  if (by === userId) return no("You can't remove yourself; hand the league over first.");
  return leave(s, userId, now);
}

export function handOver(s: LeagueState, by: string, to: string, now: number): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can hand the league over.");
  const t = member(s, to);
  if (!t || t.role === "coManager") return no("Hand the league to a manager in it.");
  return ok(event({ ...s, members: s.members.map((m) => (m.userId === by ? { ...m, role: "manager" } : m.userId === to ? { ...m, role: "commissioner" } : m)) }, now, "commissioner", `${t.name} is now the commissioner.`));
}

export function renameClub(s: LeagueState, userId: string, name: string): Result<LeagueState> {
  const m = member(s, userId);
  if (!m?.clubId) return no("You don't run a club here.");
  const bad = validateClubName(name, s.clubs.filter((c) => c.id !== m.clubId).map((c) => c.name));
  if (bad) return no(bad);
  return ok({ ...s, clubs: s.clubs.map((c) => (c.id === m.clubId ? { ...c, name: name.trim() } : c)) });
}

/** What stands between the league and its draft, for the commissioner's checklist. */
export function readiness(s: LeagueState): { ready: boolean; lines: string[] } {
  const openHuman = s.clubs.filter((c) => !c.managerId && !c.cpu).length;
  const cpu = s.clubs.filter((c) => !c.managerId && c.cpu).length;
  const lines: string[] = [];
  const people = s.clubs.filter((c) => c.managerId).length;
  lines.push(`${people} of ${s.clubs.length} clubs have a manager.`);
  if (openHuman) lines.push(s.settings.basics.cpuFill ? `${openHuman} open seat${openHuman > 1 ? "s" : ""} will become CPU clubs when the draft starts. Anyone can still take one over later.` : `${openHuman} open seat${openHuman > 1 ? "s" : ""} must be filled before the draft (CPU fill is off).`);
  if (cpu) lines.push(`${cpu} CPU club${cpu > 1 ? "s" : ""} will draft in ${s.settings.basics.cpuDifficulty === "hof" ? "Hall of Fame" : s.settings.basics.cpuDifficulty === "pro" ? "Pro" : "Rookie"} style.`);
  if (s.requests.length) lines.push(`${s.requests.length} join request${s.requests.length > 1 ? "s" : ""} waiting for you.`);
  const ready = s.phase === "forming" && (openHuman === 0 || s.settings.basics.cpuFill);
  return { ready, lines };
}

export function startDraft(s: LeagueState, by: string, now: number): Result<LeagueState> {
  if (!isCommish(s, by)) return no("Only the commissioner can start the draft.");
  if (s.phase !== "forming") return no("The draft has already started.");
  const { ready } = readiness(s);
  if (!ready) return no("Fill the open seats or turn on CPU fill first.");
  const clubs = s.clubs.map((c) => (c.managerId ? c : { ...c, cpu: true }));
  return ok(event({ ...s, phase: "drafting", clubs, requests: [] }, now, "draft", "The draft is open."));
}
