/**
 * The 0-100 ratings in every list (D-174): one chip style, used wherever a
 * player is named, when the league shows ratings (`draft.ratings`). A dynasty
 * player is rated as he plays today (D-172).
 */
import { ATTRS, isPitcher, type AttrKey, type Card } from "@prime/draft";
import { useGame } from "../App.js";
import { attrsOf } from "../game/attrs.js";
import { formCard } from "../game/form.js";
import { gradeColor } from "./kit.js";

/** The skills a list shows beside the overall: a hitter's bat, legs and glove; a pitcher's stuff, control and stamina. */
export const KEY_BAT: AttrKey[] = ["contact", "power", "eye", "speed", "glove"];
export const KEY_PIT: AttrKey[] = ["stuff", "control", "hrAvoid", "stamina"];
const DEF = new Map(ATTRS.map((a) => [a.key, a]));

/** A 0-100 rating in the 20-80 grade colors (a 50 rating sits on a 50 grade). */
export function Rate({ v, k, big }: { v: number | undefined; k: AttrKey; big?: boolean }) {
  const d = DEF.get(k)!;
  if (v === undefined) return null;
  return (
    <span className={`rate${big ? " big" : ""}`} style={{ background: gradeColor(20 + v * 0.6) }} title={`${d.label} ${v}: better than ${v}% of regulars in history at it. ${d.help}`}>
      <small>{d.short}</small>{v}
    </span>
  );
}

/** Does this league show ratings? */
export function useRatings(): boolean {
  const g = useGame();
  return !!g.league?.settings.draft.ratings;
}

/**
 * A player's overall and key ratings, in one row of chips. `role` picks the
 * side for a two-way player; `keys: false` shows the overall alone (tight rows).
 */
export function RatingChips({ card, role, keys = true, force }: { card: Card; role?: "bat" | "pit"; keys?: boolean; force?: boolean }) {
  const g = useGame();
  const on = force || !!g.league?.settings.draft.ratings;
  if (!on) return null;
  const c = g.league ? formCard(g.league, card) : card;
  const a = attrsOf(c);
  if (!Object.keys(a).length) return null;
  const pit = role ? role === "pit" : isPitcher(c) && c.pos === "P";
  return (
    <span className="rates" aria-label={`Ratings: overall ${a.ovr ?? "not rated"}`}>
      <Rate v={a.ovr} k="ovr" />
      {keys && (pit ? KEY_PIT : KEY_BAT).map((k) => <Rate key={k} v={a[k]} k={k} />)}
    </span>
  );
}
