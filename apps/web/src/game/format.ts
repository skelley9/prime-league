/** How baseball writes its numbers. */

/** Innings from outs: 13 and a third is 13.1, never 13.3. */
export const fmtIp = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
/**
 * For running text on screen: a record or a score stays on one line, since
 * browsers break "3-4" after the hyphen (D-204), and a number that ends a
 * clause stays with its word ("Anglers 4, Streetcars 3", D-205), as does a
 * day at the plate ("2-for-4"), a card's year ("Babe Ruth 1927", D-207) and a
 * count with what it counts ("3.0 IP", D-208). What it adds can't be seen.
 */
export const whole = (s: string) => s.replace(/(\d)-(?=\d)/g, "$1-\u2060").replace(/(\d)-for-(?=\d)/g, "$1-\u2060for-\u2060").replace(/([\p{L}'’.]) (?=(?:1[89]|20)\d\d\b|\d+(?:[,.:;]|$))/gu, "$1\u00a0").replace(/(\d) (?=(?:IP|HR|RBI|SB|BB|SO|K|ER|H|R|2B|3B|CG|SV|WAR|ERA)\b)/g, "$1\u00a0");
/** The words that belong to the surname after them: Van Slyke, De La Cruz, Ponce de Leon, St. Claire. */
const WITH = new Set(["van", "von", "de", "la", "las", "los", "del", "st.", "dal", "den", "des", "lo", "vande", "vander", "montes", "ponce", "santa", "santo", "valdés", "woods", "yellow"]);
/** What a scoreboard calls a man: "Ruth", "Griffey", "De La Cruz". */
export function surname(name: string): string {
  const w = name.replace(/,? (Jr\.?|Sr\.?|II|III|IV)$/, "").split(" ");
  let i = w.length - 1;
  while (i > 1 && WITH.has(w[i - 1]!.toLowerCase())) i--;
  return w.slice(i).join(" ");
}
/** 1st, 22nd, 13th. */
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const SMALL = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Numbers under ten in words, as a paper prints them. */
export const inWords = (n: number) => SMALL[n] ?? String(n);
/** .312, and 1.000. */
export const rate3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));
