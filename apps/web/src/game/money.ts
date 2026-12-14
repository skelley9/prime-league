/**
 * The cap as a game (D-138): one place that knows a club's money.
 *
 * - Cap: the league's cap plus the club's carry from last season (`capBonus`:
 *   unspent room rolled over, less luxury tax owed).
 * - Payroll: the players' salaries, plus cash sent in trades (`capAdj`, D-114),
 *   plus dead money (`dead`: what's still owed to players released in season).
 * - Soft cap: a club may go over, up to the apron, and owes luxury tax on every
 *   $1M over, taken out of next season's cap. While over, it signs only
 *   minimum-salary players and can't take on salary in a trade.
 * - Floor: every club spends at least this share of the league cap by Opening Day.
 *
 * A hard cap is just the cap (D-139): no tax, no apron, no dead money, no
 * rollover, whatever the stored settings say. Those belong to the soft cap,
 * for leagues that run several seasons (Dynasty). Standard stays one number.
 */
import type { Card } from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import type { ClubSave, LeagueSave } from "./model.js";

/** Settings older saves may lack (the 4 -> 5 save step fills them; these are belt and braces). */
export const econ = (s: LeagueSettings) => {
  const soft = s.economy.capType === "soft";
  return {
    cap: s.economy.cap,
    soft,
    tax: soft ? s.economy.luxuryTax ?? 0 : 0,
    apron: soft ? s.economy.apron ?? 0 : 0,
    floor: s.economy.floor ?? 0,
    dead: soft ? s.economy.deadMoney ?? "none" : "none",
    rollover: soft ? s.economy.rollover ?? 0 : 0,
    minSalary: s.economy.minSalary,
  };
};

/** Rollover can add at most this share of the league cap; tax can take at most this share away. */
export const MAX_CARRY = 0.1;
export const MAX_TAX_HIT = 0.25;

const r2 = (x: number) => Math.round(x * 100) / 100;

export interface Books {
  /** The league cap and this club's cap this season (league cap + carry). */
  leagueCap: number;
  cap: number;
  /** Carry from last season: rollover in, tax out. */
  bonus: number;
  /** Salaries of the players on the roster. */
  salaries: number;
  /** Cash sent (+) or received (-) in trades. */
  cash: number;
  /** Owed to players released in season. */
  dead: number;
  /** salaries + cash + dead. */
  payroll: number;
  /** cap - payroll (negative when over). */
  room: number;
  /** Soft cap: the most a payroll may be (cap + apron). Hard cap: the cap. Infinity with no apron. */
  ceiling: number;
  /** Luxury tax owed if the season ended now. */
  tax: number;
  /** Unspent room that would roll over if the season ended now. */
  carry: number;
  /** The payroll floor ($M), 0 when off. */
  floor: number;
}

export function books(s: LeagueSettings, club: Pick<ClubSave, "capAdj" | "dead" | "capBonus">, cards: Card[]): Books {
  const e = econ(s);
  // A hard cap ignores any carry or dead money a save holds (D-139).
  const bonus = e.soft ? club.capBonus ?? 0 : 0;
  const cap = r2(e.cap + bonus);
  const salaries = r2(cards.reduce((t, c) => t + c.salary, 0));
  const cash = club.capAdj ?? 0, dead = e.soft ? club.dead ?? 0 : 0;
  const payroll = r2(salaries + cash + dead);
  const over = Math.max(0, payroll - cap);
  return {
    leagueCap: e.cap, cap, bonus, salaries, cash, dead, payroll, room: r2(cap - payroll),
    ceiling: e.soft ? (e.apron > 0 ? r2(cap * (1 + e.apron)) : Infinity) : cap,
    tax: e.soft ? r2(over * e.tax) : 0,
    carry: r2(Math.min(e.rollover * Math.max(0, cap - payroll), MAX_CARRY * e.cap)),
    floor: r2(e.floor * e.cap),
  };
}

/** Next season's carry for a club from this season's final books: rollover in, tax out, bounded. */
export function nextBonus(s: LeagueSettings, b: Books): number {
  const e = econ(s);
  return r2(Math.max(-MAX_TAX_HIT * e.cap, b.carry - b.tax));
}

/**
 * Dead money for releasing a player now: none before Opening Day; in season,
 * his salary times the share of the club's schedule still to play ("prorated"),
 * or all of it ("full").
 */
export function deadFor(save: LeagueSave, clubId: string, salary: number): number {
  const mode = econ(save.settings).dead;
  const st = save.season;
  if (mode === "none" || save.phase !== "season" || !st) return 0;
  if (mode === "full") return r2(salary);
  const ci = st.clubs.indexOf(clubId);
  const mine = st.schedule.filter((g) => g.home === ci || g.away === ci);
  if (!mine.length) return 0;
  const played = st.schedule.slice(0, st.next).filter((g) => g.home === ci || g.away === ci).length;
  return r2(salary * (1 - played / mine.length));
}

/** Over the soft cap, only minimum-salary signings are allowed. Null when the signing is fine. */
export function signingProblem(s: LeagueSettings, before: Books, card: Card): string | null {
  const e = econ(s);
  const after = before.payroll + card.salary;
  if (!e.soft) return after > before.cap + 1e-9 ? `He'd put you ${money(after - before.cap)} over the cap.` : null;
  if (after > before.ceiling + 1e-9) return `He'd put you ${money(after - before.ceiling)} past the ${money(before.ceiling)} apron, the most any payroll may be.`;
  if (after > before.cap + 1e-9 && card.salary > e.minSalary + 1e-9) return `Over the cap, a club may sign only minimum-salary (${money(e.minSalary)}) players. He costs ${money(card.salary)}.`;
  return null;
}

export const money = (x: number) => `$${x.toFixed(1)}M`;
