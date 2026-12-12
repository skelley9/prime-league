/** Plate-appearance outcomes. Order is shared with the ETL (contexts.OUTCOMES). */
export const OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"] as const;
export type OutcomeName = (typeof OUTCOMES)[number];
export const N_OUTCOMES = OUTCOMES.length;

export const K = 0;
export const BB = 1;
export const HBP = 2;
export const S1 = 3;
export const D2 = 4;
export const T3 = 5;
export const HR = 6;
export const OUT = 7;

/** Rate vector in OUTCOMES order, summing to 1. */
export type Rates = readonly number[];
