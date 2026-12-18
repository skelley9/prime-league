/** The 0-100 attribute ratings (D-147): the percentile tables ship in meta.json; ratings are worked out per card on demand. */
import { attributes, type AttrKey, type AttrScale, type Card } from "@prime/draft";

let scale: AttrScale | null = null;
const memo = new WeakMap<Card, Partial<Record<AttrKey, number>>>();

export function setAttrScale(s: AttrScale | undefined) { if (s) scale = s; }
export const haveAttrs = () => scale !== null;

/** A card's 0-100 ratings (empty before the data has loaded). */
export function attrsOf(c: Card): Partial<Record<AttrKey, number>> {
  if (!scale) return {};
  let a = memo.get(c);
  if (!a) { a = attributes(c, scale); memo.set(c, a); }
  return a;
}
