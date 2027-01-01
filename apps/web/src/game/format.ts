/** How baseball writes its numbers. */

/** Innings from outs: 13 and a third is 13.1, never 13.3. */
export const fmtIp = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
/** For running text on screen: a record or a score stays on one line, since browsers break "3-4" after the hyphen (D-204). The joiner it adds can't be seen. */
export const whole = (s: string) => s.replace(/(\d)-(?=\d)/g, "$1-\u2060");
/** .312, and 1.000. */
export const rate3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));
