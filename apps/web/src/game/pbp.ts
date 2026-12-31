/** Play-by-play in words (the live game and box scores). */
import type { PbpEvent } from "@prime/engine";

const SAY: Record<string, string> = {
  K: "strikes out", BB: "walks", IBB: "is walked intentionally", HBP: "is hit by a pitch", "1B": "singles", "2B": "doubles", "3B": "triples", HR: "homers!",
  "OUT:GB": "grounds out", "OUT:FB": "flies out", "OUT:LD": "lines out", "OUT:PU": "pops up", DP: "grounds into a double play", ROE: "reaches on an error",
  SH: "lays down a sacrifice bunt", SF: "hits a sacrifice fly", FC: "reaches on a fielder's choice", WP: "Wild pitch", PB: "Passed ball", BK: "Balk",
  LDP: "lines into a double play", "1B:BUNT": "bunts for a hit", "FC:BUNT": "bunts, and the lead runner is out",
};
/** The spots in the field, by the number scorers give them. */
const SPOT = ["", "on the mound", "behind the plate", "at first", "at second", "at third", "at short", "in left", "in center", "in right"];

/** A substitution in words (D-200): every one of them used to read as a pitching change. */
function sub(e: PbpEvent, name: (id: string) => string): string {
  const who = name(e.batter), out = e.for ? ` for ${name(e.for)}` : "";
  return e.event === "SUB:PH" ? `${who} pinch-hits${out}.`
    : e.event === "SUB:PR" ? `${who} pinch-runs${out}.`
    : e.event === "SUB:DEF" ? `${who} takes over ${(e.pos && SPOT[e.pos]) || "on defense"}${out}.`
    : `Pitching change: ${name(e.pitcher)} comes in${out}.`;
}

export function say(e: PbpEvent, name: (id: string) => string): string {
  if (e.event.startsWith("SUB:")) return sub(e, name);
  if (e.event.startsWith("SB")) return `${name(e.batter)} steals ${e.event === "SB2" ? "second" : e.event === "SB3" ? "third" : "home"}.`;
  if (e.event.startsWith("CS")) return `${name(e.batter)} is caught stealing.`;
  if (e.event === "WP" || e.event === "PB" || e.event === "BK") return `${SAY[e.event]}.${e.runs ? ` ${e.runs} scores.` : ""}`;
  const verb = SAY[e.event] ?? (e.event.startsWith("OUT") ? "is out" : e.event.toLowerCase());
  return `${name(e.batter)} ${verb}${e.runs ? ` (${e.runs} run${e.runs > 1 ? "s" : ""} score${e.runs > 1 ? "" : "s"})` : ""}.`;
}
