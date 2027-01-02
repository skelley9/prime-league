/** How baseball writes its numbers. */

/** Innings from outs: 13 and a third is 13.1, never 13.3. */
export const fmtIp = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
/**
 * For running text on screen: a record or a score stays on one line, since
 * browsers break "3-4" after the hyphen (D-204), and a number that ends a
 * clause stays with its word ("Anglers 4, Streetcars 3", D-205), as does a
 * day at the plate ("2-for-4") and a card's year ("Babe Ruth 1927", D-207).
 * What it adds can't be seen.
 */
export const whole = (s: string) => s.replace(/(\d)-(?=\d)/g, "$1-\u2060").replace(/(\d)-for-(?=\d)/g, "$1-\u2060for-\u2060").replace(/([\p{L}'’.]) (?=(?:1[89]|20)\d\d\b|\d+(?:[,.:;]|$))/gu, "$1\u00a0");
/** 1st, 22nd, 13th. */
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const SMALL = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Numbers under ten in words, as a paper prints them. */
export const inWords = (n: number) => SMALL[n] ?? String(n);
/** .312, and 1.000. */
export const rate3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));
