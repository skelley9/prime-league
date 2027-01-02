/**
 * Opening Day by the calendar (D-209). A commissioner can name the day and the
 * hour an online league's season starts. Everyone sees it in their own time
 * and counts down to it; then the season starts by itself, on whichever
 * device is there (App.tsx, the commissioner's first) or on the league clock
 * (scripts/run-clock.ts). Clubs that aren't done are finished for their
 * managers, as they are when a commissioner starts without them (D-193).
 * Nothing locks before that, and the day can be moved, dropped or beaten to
 * it by pressing start.
 */
import type { Pool } from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import type { GameData } from "../data/load.js";
import { loadCities, type Places } from "../data/places.js";
import { nextSlot } from "./clock.js";
import { draftDone, runCpuPicks } from "./dynasty.js";
import { townsForOpeningDay, unplaced } from "./homes.js";
import { canStart, cpuBuildAsync, readyPeople, startSeason, touch } from "./league.js";
import type { ClubSave, LeagueSave } from "./model.js";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** Name the day, or take it back with null. It is kept with the clock it was set on: a scheduled league's calendar starts there and runs on that one. */
export function setOpening(save: LeagueSave, at: number | null): LeagueSave {
  const { opening: _was, ...rest } = save;
  return touch(at === null ? rest : { ...rest, opening: { at, tz: new Date(at).getTimezoneOffset() } });
}

/** The hour has come and the season hasn't started. Only online: a league on one device starts when somebody there says so. */
export const openingDue = (s: LeagueSave, now = Date.now()): boolean => !!s.online && s.phase === "build" && !!s.opening && now >= s.opening.at;

/**
 * How long after the hour this person's device starts the season: the
 * commissioner's goes first, then the other managers' in turn in case it isn't
 * there, so twelve phones don't all do it at once. Never for somebody without a club.
 */
export function turnToOpen(s: LeagueSave, uid: string): number {
  if (s.online?.owner === uid) return 3000;
  const at = [...new Set(s.clubs.map((c) => c.uid))].filter((x) => x && x !== s.online?.owner).indexOf(uid);
  return at < 0 ? Infinity : 15_000 + 7000 * at;
}

/** When a scheduled league that starts at `at` plays its first game day; null when somebody has to press play. */
export const firstGames = (s: LeagueSettings, at: number, tz = new Date(at).getTimezoneOffset()): number | null =>
  s.season.advance === "scheduled" ? nextSlot(at, s.season.simHours, tz)?.getTime() ?? null : null;

/** The cities file, or nothing: no signal for it is no reason to hold up a season. */
const cityList = (): Promise<Places | null> => Promise.race([loadCities().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 6000))]);

/**
 * Everything that happens on Opening Day, in order, whoever or whatever starts
 * the season: friends' unfinished clubs (D-193), the CPU's (D-199), home towns
 * (D-196), then the season. When the day came by itself, the scouts first
 * make the picks left in a rookie draft, nobody's club is skipped (`mine`, the
 * clubs of whoever pressed start, who mends those by hand), and a scheduled
 * league's calendar counts from the hour that was set, however late somebody
 * came by to open it. `why`: what stands in the way, with the league as it was.
 */
export async function openSeason(now: LeagueSave, pool: Pool, data: GameData, o: { mine?: (c: ClubSave) => boolean; cities?: () => Promise<Places | null>; onClub?: (k: number, n: number) => void; /** What time it is, if not by this device's clock. */ time?: number } = {}): Promise<{ save: LeagueSave; why?: string }> {
  const day = openingDue(now, o.time) ? now.opening : undefined;
  let s = day && !draftDone(now) ? runCpuPicks(now, pool, true) : now;
  s = await cpuBuildAsync(readyPeople(s, pool, data.teams, (!day && o.mine) || (() => false)), pool, data.teams, o.onClub);
  if (unplaced(s).length) {
    const cities = await (o.cities ?? cityList)();
    if (cities) s = townsForOpeningDay(s, cities);
  }
  const can = canStart(s, pool);
  return can.ok ? { save: startSeason(s, pool, data, day ?? (o.time === undefined ? undefined : { at: o.time, tz: new Date().getTimezoneOffset() })) } : { save: now, why: `${can.problems[0]!.club}: ${can.problems[0]!.issues[0]}` };
}

// --- In words -----------------------------------------------------------------

/** "Friday, January 8" on this device's clock. */
export const dateWords = (at: number) => new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
/** "8:00 PM", or "8:00 PM EST" (`zone`) in words that travel to other time zones. */
export const timeWords = (at: number, zone = false) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...(zone ? { timeZoneName: "short" } : {}) });
/** "Friday, January 8 at 8:00 PM". */
export const dayWords = (at: number, zone = false) => `${dateWords(at)} at ${timeWords(at, zone)}`;
/** "Fri, Jan 8, 8:00 PM", for a line in a list. */
export const dayShort = (at: number) => new Date(at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export interface Left { d: number; h: number; m: number; s: number; words: string }
/** How long until then, in numbers for the scoreboard and in words: "6 days and 4 hours", "3 hours and 12 minutes", "45 minutes". */
export function until(at: number, now = Date.now()): Left {
  const t = Math.max(0, at - now), d = Math.floor(t / DAY), h = Math.floor((t % DAY) / HOUR), m = Math.floor((t % HOUR) / MIN), s = Math.floor((t % MIN) / 1000);
  const n = (x: number, w: string) => (x ? `${x} ${w}${x === 1 ? "" : "s"}` : "");
  const words = (d ? [n(d, "day"), n(h, "hour")] : [n(h, "hour"), n(m, "minute")]).filter(Boolean).join(" and ");
  return { d, h, m, s, words: words || "less than a minute" };
}

/** Evenings to pick in one tap, soonest first and one to a day: tonight while there's time left to draft, tomorrow, the next Friday and Sunday, and a week from today. */
export function evenings(now = Date.now()): { label: string; at: number }[] {
  const today = new Date(now), on = (days: number, hour: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour).getTime();
  const next = (weekday: number) => ((weekday - today.getDay() + 7) % 7) || 7;
  const out: { label: string; at: number }[] = [];
  const add = (label: string, at: number) => { if (at - now >= 2 * HOUR && !out.some((x) => new Date(x.at).toDateString() === new Date(at).toDateString())) out.push({ label: `${label}, ${new Date(at).getHours() % 12 || 12} PM`, at }); };
  add("Tonight", on(0, 20));
  add("Tomorrow", on(1, 20));
  add("Friday", on(next(5), 20));
  add("Sunday", on(next(0), 19));
  add("In a week", on(7, 20));
  return out.sort((a, b) => a.at - b.at);
}

/** What a date box holds and gives back ("2027-01-08T20:00"), on this device's clock. */
export const toBox = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * MIN).toISOString().slice(0, 16);
export const fromBox = (text: string): number | null => { const t = text ? new Date(text).getTime() : NaN; return Number.isFinite(t) ? t : null; };
/** What's wrong with a day somebody picked, or null. */
export const badDay = (at: number | null, now = Date.now()): string | null =>
  at === null ? "Pick a day and a time." : at < now + MIN ? "That's past, or about to be. Pick a later day or time." : at > now + 366 * DAY ? "That's more than a year away. Pick a nearer day." : null;

// --- A reminder ----------------------------------------------------------------

/**
 * Opening Day as a calendar file, with an alarm an hour before: this game
 * can't ring a phone, but the phone's calendar can. Added again after the day
 * moved, it moves the one already there (same UID, higher SEQUENCE).
 */
export function calendarFile(league: Pick<LeagueSave, "id" | "name">, at: number, url: string, now = Date.now()): string {
  const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, ""), esc = (x: string) => x.replace(/[\\;,]/g, "\\$&");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pennant Chase//Opening Day//EN", "BEGIN:VEVENT", `UID:opening-day-${league.id}@pennant-chase`, `SEQUENCE:${Math.floor(now / 60_000)}`,
    `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(at + HOUR)}`, `SUMMARY:${esc(`Opening Day: ${league.name}`)}`, `DESCRIPTION:${esc(`The season starts by itself. Finish your roster: ${url}`)}`, `URL:${url}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT1H", `DESCRIPTION:${esc(`Opening Day is in an hour: ${league.name}`)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR"];
  // No line may be longer than 75 bytes: the rest goes on the next one, after a space.
  const fold = (line: string) => { const out: string[] = []; let row = ""; for (const ch of line) { if (new TextEncoder().encode(row + ch).length > 74) { out.push(row); row = ""; } row += ch; } return [...out, row].join("\r\n "); };
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
