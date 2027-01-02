/**
 * The trophy room (D-144): a personal hall of fame across every league.
 * Titles, pennants and awards your clubs win are kept on their own at the end
 * of each season; any club season or player season can be kept by hand.
 * Stored on this device and, signed in, in the account (backup.ts).
 */
import type { Pool } from "@prime/draft";
import { cardIdOf, table } from "@prime/season";
import type { LeagueSave } from "./model.js";
import { awards } from "./stats.js";
import { cardLabel } from "./rules.js";
import { fmtIp } from "./format.js";
import { MOMENT_TITLE } from "./rookies.js";
import { lineScore, starLine } from "./allstar.js";
import { hallClub } from "./hall.js";

export type KeepKind = "title" | "pennant" | "award" | "club" | "player" | "rookie";
export interface Keepsake {
  /** Deterministic for automatic ones, so they are kept once. */
  id: string;
  kind: KeepKind;
  at: number;
  league: string;
  leagueName: string;
  season: number;
  /** "World champions", "Most Valuable Player", "Club season", "Player season". */
  title: string;
  /** The club or the player. */
  who: string;
  club?: { name: string; abbr: string; color: number };
  /** The headline numbers. */
  line: string;
  /** More lines: the roster's best, the why. */
  detail?: string[];
}

const KEY = "pl-trophy-room";
export function loadRoom(): Keepsake[] {
  try { const x = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(x) ? (x as Keepsake[]) : []; } catch { return []; }
}
function saveRoom(list: Keepsake[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 1000))); } catch { /* storage full or off */ }
  try { window.dispatchEvent(new Event("pl-room")); } catch { /* not in a browser */ }
}
/** Add (or replace by id). Returns whether it was new. */
export function keep(k: Keepsake): boolean {
  const list = loadRoom();
  const had = list.some((x) => x.id === k.id);
  saveRoom([k, ...list.filter((x) => x.id !== k.id)]);
  return !had;
}
const GONE = "pl-trophy-gone";
const gone = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(GONE) ?? "[]") as string[]); } catch { return new Set(); } };
/** Take one out; an automatic one isn't added back. */
export function unkeep(id: string) {
  saveRoom(loadRoom().filter((x) => x.id !== id));
  try { localStorage.setItem(GONE, JSON.stringify([...gone(), id].slice(-2000))); } catch { /* ignore */ }
}
const auto = (k: Keepsake) => (gone().has(k.id) ? false : keep(k));
export const kept = (id: string) => loadRoom().some((x) => x.id === id);
/** Union with the account's copy; newest first. */
export function mergeRoom(remote: Keepsake[]): Keepsake[] {
  const m = new Map<string, Keepsake>();
  const out_ = gone();
  for (const k of [...remote, ...loadRoom()]) if (!out_.has(k.id)) m.set(k.id, k);
  const out = [...m.values()].sort((a, b) => b.at - a.at);
  saveRoom(out);
  return out;
}

const nameOf = (pool: Pool, id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? `${cardLabel(c)}` : id; };

/** A club's season as a keepsake: record, finish, and its best players. */
export function clubSeason(save: LeagueSave, pool: Pool, clubId: string): Keepsake | null {
  const st = save.season;
  const c = save.clubs.find((x) => x.id === clubId);
  if (!st || !c) return null;
  const t = table(st);
  const rank = t.findIndex((r) => r.club === clubId) + 1;
  const r = t[rank - 1];
  if (!r) return null;
  const champ = save.post?.champion !== undefined && save.clubs[save.post.champion]?.id === clubId;
  const bats = Object.entries(st.bat).filter(([id, b]) => id.endsWith(`@${clubId}`) && b.PA >= 200).sort((a, b) => b[1].HR * 3 + b[1].H - (a[1].HR * 3 + a[1].H)).slice(0, 3);
  const arms = Object.entries(st.pit).filter(([id, p]) => id.endsWith(`@${clubId}`) && p.outs >= 150).sort((a, b) => a[1].ER / a[1].outs - b[1].ER / b[1].outs).slice(0, 2);
  const detail = [
    ...bats.map(([id, b]) => `${nameOf(pool, id)}: ${b.HR} HR, ${b.RBI} RBI, ${(b.AB ? b.H / b.AB : 0).toFixed(3).replace(/^0/, "")}`),
    ...arms.map(([id, p]) => `${nameOf(pool, id)}: ${p.W}-${p.L}, ${((27 * p.ER) / p.outs).toFixed(2)} ERA`),
  ];
  return {
    id: `club:${save.id}:${save.seasonNo ?? 1}:${clubId}`, kind: "club", at: Date.now(), league: save.id, leagueName: save.name, season: save.seasonNo ?? 1,
    title: champ ? "Champions' season" : "Club season", who: c.name, club: { name: c.name, abbr: c.abbr, color: c.color },
    line: `${r.w}-${r.l}, ${rank === 1 ? "1st" : rank === 2 ? "2nd" : rank === 3 ? "3rd" : `${rank}th`} of ${t.length} · ${r.rs} runs scored, ${r.ra} allowed${champ ? " · won it all" : ""}`,
    detail,
  };
}

/** A player's sim season as a keepsake. */
export function playerSeason(save: LeagueSave, pool: Pool, who: string): Keepsake | null {
  const st = save.season;
  if (!st) return null;
  const b = st.bat[who], p = st.pit[who];
  const clubId = who.slice(who.indexOf("@") + 1);
  const c = save.clubs.find((x) => x.id === clubId);
  const pitcher = !!p && p.outs > 0 && (!b || p.outs / 3 > b.PA / 4);
  const line = pitcher ? `${p!.W}-${p!.L}${p!.SV ? `, ${p!.SV} SV` : ""}, ${((27 * p!.ER) / Math.max(1, p!.outs)).toFixed(2)} ERA, ${p!.SO} K in ${fmtIp(p!.outs)} IP`
    : b ? `${(b.AB ? b.H / b.AB : 0).toFixed(3).replace(/^0/, "")}, ${b.HR} HR, ${b.RBI} RBI, ${b.R} R, ${b.SB} SB in ${b.G} games` : "";
  if (!line) return null;
  return {
    id: `player:${save.id}:${save.seasonNo ?? 1}:${who}`, kind: "player", at: Date.now(), league: save.id, leagueName: save.name, season: save.seasonNo ?? 1,
    title: "Player season", who: nameOf(pool, who), club: c ? { name: c.name, abbr: c.abbr, color: c.color } : undefined, line,
  };
}

/** At a season's end: the titles, pennants and awards of the clubs this person runs. Idempotent. */
export function collect(save: LeagueSave, pool: Pool, mine: (clubId: string) => boolean): number {
  if (save.phase !== "done" || !save.season) return 0;
  const n = save.seasonNo ?? 1;
  const base = { at: Date.now(), league: save.id, leagueName: save.name, season: n };
  let added = 0;
  const champ = save.post?.champion !== undefined ? save.clubs[save.post.champion] : undefined;
  if (champ && mine(champ.id)) {
    const k = clubSeason(save, pool, champ.id);
    if (k && auto({ ...k, id: `title:${save.id}:${n}`, kind: "title", title: "World champions" })) added++;
  }
  const best = table(save.season)[0];
  const pennant = best ? save.clubs.find((c) => c.id === best.club) : undefined;
  if (pennant && mine(pennant.id) && pennant.id !== champ?.id) {
    const k = clubSeason(save, pool, pennant.id);
    if (k && auto({ ...k, id: `pennant:${save.id}:${n}`, kind: "pennant", title: save.settings.playoffs.teams < 2 ? "Pennant winners" : "Best record" })) added++;
  }
  for (const a of awards(save, pool)) {
    // One winner at every position (D-205): each of this person's clubs keeps its own.
    for (const c of a.list ? save.clubs.filter((x) => mine(x.id)) : []) {
      const won = a.list!.filter((x) => x[2] === c.name);
      if (won.length && auto({ ...base, id: `award:${save.id}:${n}:${a.title}:${c.id}`, kind: "award", title: won.length > 1 ? a.title : a.title.replace(/s$/, ""), who: won.map((x) => x[1]).join(", "), club: { name: c.name, abbr: c.abbr, color: c.color }, line: won.map((x) => x[0]).join(", "), detail: [a.why] })) added++;
    }
    const c = save.clubs.find((x) => x.name === a.club);
    if (!c || !mine(c.id)) continue;
    if (auto({ ...base, id: `award:${save.id}:${n}:${a.title}`, kind: "award", title: a.title, who: a.who, club: { name: c.name, abbr: c.abbr, color: c.color }, line: a.line, detail: [a.why] })) added++;
  }
  // The All-Star Game (D-206): who each club sent, and its most valuable player.
  const star = starLine(save, pool);
  for (const c of star ? save.clubs.filter((x) => mine(x.id)) : []) {
    const club = { name: c.name, abbr: c.abbr, color: c.color }, went = star!.men.filter((x) => x[1] === c.id).map((x) => x[0]);
    if (went.length && auto({ ...base, id: `stars:${save.id}:${n}:${c.id}`, kind: "award", title: went.length > 1 ? "All-Stars" : "All-Star", who: went.join(", "), club, line: lineScore(star!) })) added++;
    if (star!.mvp?.club === c.id && auto({ ...base, id: `starmvp:${save.id}:${n}`, kind: "award", title: "All-Star MVP", who: star!.mvp.who, club, line: star!.mvp.line })) added++;
  }
  return added;
}

/** Everyone of this person's clubs who went into a league's Hall of Fame (D-207). Idempotent; returns the new ones. */
export function collectHall(save: LeagueSave, mine: (clubId: string) => boolean): Keepsake[] {
  return (save.hall ?? []).flatMap((h) => {
    const c = save.clubs.find((x) => x.id === hallClub(h)), id = `hall:${save.id}:${h.kind}:${h.key}`;
    if (!c || !mine(c.id) || kept(id)) return [];
    const k: Keepsake = { id, kind: "award", at: Date.now(), league: save.id, leagueName: save.name, season: h.season, title: "Hall of Fame", who: h.name, club: { name: c.name, abbr: c.abbr, color: c.color }, line: h.line };
    return auto(k) ? [k] : [];
  });
}

/** Rookie moments (D-185) of the clubs this person runs, kept as they happen. Idempotent; returns the new ones. */
export function collectRookies(save: LeagueSave, pool: Pool, mine: (clubId: string) => boolean): Keepsake[] {
  const out: Keepsake[] = [];
  for (const m of save.moments ?? []) {
    if (!mine(m.club)) continue;
    const c = save.clubs.find((x) => x.id === m.club);
    const card = pool.byId.get(cardIdOf(m.card));
    const vs = m.vs ? save.clubs.find((x) => x.id === m.vs)?.name : undefined;
    const k: Keepsake = {
      id: `rookie:${m.id}`, kind: "rookie", at: Date.now(), league: save.id, leagueName: save.name, season: m.season,
      title: MOMENT_TITLE[m.kind], who: card ? cardLabel(card) : m.person,
      ...(c ? { club: { name: c.name, abbr: c.abbr, color: c.color } } : {}),
      line: `Season ${m.season}, day ${m.day + 1}${vs ? `, against the ${vs}` : ""}`, detail: [m.text],
    };
    if (auto(k)) out.push(k);
  }
  return out;
}
