/**
 * In-season development (D-172): a dynasty player as he plays today.
 *
 * Each player's change over the year (D-162: next season's card) is worked
 * out once at the first checkpoint (dynasty.ts `growInSeason`) and stored as a
 * talent delta. A share of it shows during the season, a step at a time; the
 * offseason finishes the move to exactly that next card. His id, salary and
 * stats stay; his rates, speed and value move.
 */
import { overallOf, ratesOf, type Card } from "@prime/draft";
import type { LeagueSave } from "./model.js";

/** One player's change over the whole year, in the units the card is played in. */
export interface FormEntry {
  /** Log-ratio change per outcome (the 7 talent outcomes), batting and pitching. */
  bat?: number[];
  pit?: number[];
  /** Speed change (20-80 scale units). */
  speed?: number;
  /** Value change (WAR) at the full year's change. */
  war: number;
}

export interface FormState {
  /** The season these deltas belong to. */
  season: number;
  /** Checkpoints passed (0 to GROW_AT.length). */
  step: number;
  /** Share of the year's change showing now. */
  w: number;
  by: Record<string, FormEntry>;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const outRate = (r: readonly number[]) => (r[0] ?? 0) + (r[7] ?? 0);

/** A card moved `w` of the way along its year's change (w = 1: the whole year). */
export function applyForm(c: Card, e: FormEntry, w: number): Card {
  const out: Card = { ...c, war: r3(c.war + w * e.war) };
  if (c.ovr !== undefined) out.ovr = Math.max(20, Math.min(80, c.ovr + overallOf(out.war) - overallOf(c.war)));
  if (c.bat && e.bat) {
    const rates = ratesOf(e.bat.map((x) => x * w), c.bat.rates);
    const speed = c.bat.speed + w * (e.speed ?? 0);
    out.bat = { ...c.bat, rates, speed, sbAtt: c.bat.sbAtt * Math.exp(0.6 * (speed - c.bat.speed)) };
  }
  if (c.pit && e.pit) {
    const rates = ratesOf(e.pit.map((x) => x * w), c.pit.rates);
    out.pit = { ...c.pit, rates, bfPerOut: c.pit.bfPerOut * (outRate(c.pit.rates) / Math.max(0.05, outRate(rates))) };
  }
  return out;
}

const memo = new WeakMap<FormState, Map<Card, Card>>();

/** This season's form for a save, if any is showing. */
export function formOf(save: Pick<LeagueSave, "dyn" | "seasonNo">): FormState | undefined {
  const f = save.dyn?.form;
  return f && f.w > 0 && f.season === (save.seasonNo ?? 1) ? f : undefined;
}

/** The card as he plays today: the priced card, moved by his development so far this season. */
export function formCard(save: Pick<LeagueSave, "dyn" | "seasonNo">, c: Card): Card {
  const f = formOf(save);
  const e = f?.by[c.id];
  if (!f || !e) return c;
  let m = memo.get(f);
  if (!m) memo.set(f, (m = new Map()));
  let out = m.get(c);
  if (!out) m.set(c, (out = applyForm(c, e, f.w)));
  return out;
}
