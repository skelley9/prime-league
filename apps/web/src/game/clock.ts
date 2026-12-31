/**
 * The league calendar (D-100). A scheduled league plays one game day at each
 * of its sim times (season.simHours, the device's clock), simsPerDay a day:
 * 1 is a real season, a game a day; 7 plays a week a day; 24 a day an hour.
 * Nothing runs in the background here: opening the league catches up on every
 * sim time that has passed (online, on any member's device, D-118). The
 * commissioner can always play ahead by hand.
 */
import type { LeagueSettings } from "@prime/league";
import type { LeagueSave } from "./model.js";

export interface Clock {
  /** When the calendar started (the season's start, or when it was switched on). */
  start: number;
  /** Sim times already played since then. */
  done: number;
  /**
   * The league's clock, as minutes behind UTC (Date.getTimezoneOffset of the
   * commissioner's device when the calendar started). Every member's device
   * reads sim times on this clock, so anyone can play what's due (D-118).
   * Older saves lack it and use the device's own clock.
   */
  tz?: number;
}

const HOUR = 3600_000;

/** Midnight of the day holding `t`, on a clock `tz` minutes behind UTC (or the device's clock). */
function dayStart(t: number, tz?: number): number {
  if (tz === undefined) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  const local = t - tz * 60_000;
  return local - (((local % 86_400_000) + 86_400_000) % 86_400_000) + tz * 60_000;
}
/** The moment of hour `h` on the day that starts at `start`. */
function atHour(start: number, h: number, tz?: number): number {
  if (tz === undefined) { const d = new Date(start); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime(); }
  return start + h * HOUR;
}
/** The next day's start. */
function nextDay(start: number, tz?: number): number {
  if (tz === undefined) { const d = new Date(start); d.setDate(d.getDate() + 1); return d.getTime(); }
  return start + 24 * HOUR;
}

/** Every sim time t with from < t <= to. */
export function slotsBetween(from: number, to: number, hours: number[], tz?: number): number {
  if (to <= from || !hours.length) return 0;
  const hs = [...new Set(hours)].sort((a, b) => a - b);
  let n = 0;
  for (let d = dayStart(from, tz); d <= to; d = nextDay(d, tz)) {
    for (const h of hs) {
      const t = atHour(d, h, tz);
      if (t > from && t <= to) n++;
    }
  }
  return n;
}

/** The first sim time after `after`. */
export function nextSlot(after: number, hours: number[], tz?: number): Date | null {
  const hs = [...new Set(hours)].sort((a, b) => a - b);
  if (!hs.length) return null;
  let d = dayStart(after, tz);
  for (let i = 0; i < 3; i++, d = nextDay(d, tz)) {
    for (const h of hs) {
      const t = atHour(d, h, tz);
      if (t > after) return new Date(t);
    }
  }
  return null;
}

/** When a scheduled league plays its next game day, or the one `wait` game days after it; null when somebody has to press play. */
export function playsAt(s: Pick<LeagueSave, "settings" | "clock">, wait = 0, now = Date.now()): Date | null {
  const { advance, simHours } = s.settings.season;
  if (advance !== "scheduled" || !s.clock) return null;
  let d = nextSlot(now, simHours, s.clock.tz);
  for (let i = 0; i < wait && d; i++) d = nextSlot(d.getTime(), simHours, s.clock.tz);
  return d;
}

/** The league's sim hours as this device's clock reads them (half-hour time zones give half hours), earliest first. */
export function localHours(hours: number[], tz?: number, here = new Date().getTimezoneOffset()): number[] {
  return [...new Set(hours)].map((h) => (((h + ((tz ?? here) - here) / 60) % 24) + 24) % 24).sort((a, b) => a - b);
}

/** Sim times that have passed and not been played yet. */
export function due(save: LeagueSave, now = Date.now()): number {
  const c = save.clock;
  if (!c || save.settings.season.advance !== "scheduled" || (save.phase !== "season" && save.phase !== "post")) return 0;
  return Math.max(0, slotsBetween(c.start, now, save.settings.season.simHours, c.tz) - c.done);
}

/** When the game would end at this pace: days of real time for the remaining game days. */
export function finishAt(remainingDays: number, s: LeagueSettings, now = Date.now()): Date {
  const perDay = Math.max(1, s.season.simHours.length);
  return new Date(now + (remainingDays / perDay) * 24 * HOUR);
}

/** Paces a commissioner can pick in one tap. */
export const PACES: { label: string; help: string; perDay: number }[] = [
  { label: "Real season", help: "One game day a day, like the real thing: 162 games take about six months.", perDay: 1 },
  { label: "Three a day", help: "Morning, afternoon and night: a 162-game season in about eight weeks.", perDay: 3 },
  { label: "A week a day", help: "Seven game days every day: 162 games in about four weeks.", perDay: 7 },
  { label: "Every hour", help: "A game day every hour: a season in about a week.", perDay: 24 },
];
