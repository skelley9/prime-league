/**
 * The league calendar (D-100). A scheduled league plays one game day at each
 * of its sim times (season.simHours, the device's clock), simsPerDay a day:
 * 1 is a real season, a game a day; 7 plays a week a day; 24 a day an hour.
 * Nothing runs in the background here: opening the league catches up on every
 * sim time that has passed. The commissioner can always play ahead by hand.
 */
import type { LeagueSettings } from "@prime/league";
import type { LeagueSave } from "./model.js";

export interface Clock {
  /** When the calendar started (the season's start, or when it was switched on). */
  start: number;
  /** Sim times already played since then. */
  done: number;
}

const HOUR = 3600_000;

/** Every sim time t with from < t <= to. */
export function slotsBetween(from: number, to: number, hours: number[]): number {
  if (to <= from || !hours.length) return 0;
  const hs = [...new Set(hours)].sort((a, b) => a - b);
  let n = 0;
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) {
    for (const h of hs) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime();
      if (t > from && t <= to) n++;
    }
  }
  return n;
}

/** The first sim time after `after`. */
export function nextSlot(after: number, hours: number[]): Date | null {
  const hs = [...new Set(hours)].sort((a, b) => a - b);
  if (!hs.length) return null;
  const d = new Date(after);
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 3; i++, d.setDate(d.getDate() + 1)) {
    for (const h of hs) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
      if (t.getTime() > after) return t;
    }
  }
  return null;
}

/** Sim times that have passed and not been played yet. */
export function due(save: LeagueSave, now = Date.now()): number {
  const c = save.clock;
  if (!c || save.settings.season.advance !== "scheduled" || (save.phase !== "season" && save.phase !== "post")) return 0;
  return Math.max(0, slotsBetween(c.start, now, save.settings.season.simHours) - c.done);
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
