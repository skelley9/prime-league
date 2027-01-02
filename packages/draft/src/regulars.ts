/**
 * A real club's men in the jobs they really had (D-208): the eight who played
 * their positions most, the designated hitter, the rotation by starts with its
 * best man first, the relief ace by saves, and everyone else by how much he
 * pitched or played.
 *
 * Auto-fill picks by what a man was worth. That is right for a club somebody
 * drafts, and wrong for one that existed: it put a September call-up at third
 * base for the 1927 Yankees and a reliever at the top of their rotation.
 */
import { eligible, isHitter, isPitcher, isStarter } from "./positions.js";
import { hitterProfile } from "./traits.js";
import { FIELD_POSITIONS, type Card } from "./types.js";

/** The part of a man's season he spent with this club, by games. */
export function clubShare(c: Card, club: string): number {
  let here = 0, all = 0;
  for (const [t, , g] of c.stints) { all += g; if (t === club) here += g; }
  return all > 0 ? here / all : 1;
}

/** Roster spots to fill. */
export interface ClubShape { dh: boolean; rotation: number; bullpen: number; bench: number }

/** Trips to the plate that make a man's hitting worth going by, for a club that never had a designated hitter. */
const DH_PA = 60;

/** Slot id to card. A spot none of them could fill is left out. `cards` are the club's own, one a person. */
export function regulars(cards: readonly Card[], club: string, shape: ClubShape): Record<string, Card> {
  const out: Record<string, Card> = {}, used = new Set<string>();
  const put = (slot: string, c: Card | undefined) => { if (c) { out[slot] = c; used.add(c.id); } };
  const share = new Map(cards.map((c) => [c.id, clubShare(c, club)]));
  const part = (c: Card, n: number | undefined) => (n ?? 0) * share.get(c.id)!;
  const played = (c: Card) => part(c, c.line?.g ?? c.stints.reduce((s, x) => s + x[2], 0));
  const left = (can: (c: Card) => boolean) => cards.filter((c) => !used.has(c.id) && can(c));
  const top = (xs: Card[], by: (c: Card) => number) => [...xs].sort((a, b) => by(b) - by(a) || played(b) - played(a) || a.id.localeCompare(b.id));

  // The eight in the field: the men who played most, where they played most. A man's whole season counts beside his games
  // at the spot, or one who moved around every week (Mookie Betts 2024: short, right and second) would never have a job.
  const all = 1 << FIELD_POSITIONS.length, size = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
  const eight = (men: Card[]): [string, Card][] => {
    let best = new Float64Array(all).fill(-Infinity);
    best[0] = 0;
    const took: Int8Array[] = [], found: [string, Card][] = [];
    for (const c of men) {
      const next = Float64Array.from(best), pick = new Int8Array(all).fill(-1);
      FIELD_POSITIONS.forEach((p, i) => {
        if (!eligible(c, p)) return;
        const w = part(c, c.posG[p]) + played(c);
        for (let m = 0; m < all; m++) if (!(m & (1 << i)) && best[m]! + w > next[m | (1 << i)]!) { next[m | (1 << i)] = best[m]! + w; pick[m | (1 << i)] = i; }
      });
      took.push(pick);
      best = next;
    }
    let mask = 0;
    for (let m = 1; m < all; m++) if (best[m]! > -Infinity && (size(m) > size(mask) || (size(m) === size(mask) && best[m]! > best[mask]!))) mask = m;
    for (let k = men.length - 1; k >= 0 && mask; k--) {
      const i = took[k]![mask]!;
      if (i >= 0) { found.push([FIELD_POSITIONS[i]!, men[k]!]); mask &= ~(1 << i); }
    }
    return found;
  };
  // Somebody has to pitch. Early on, a club's one or two pitchers played the outfield on their days off (Jim Whitney, Boston 1883):
  // where the field would take every starter it has, the one who started most stays on the mound.
  const arms = cards.filter(isStarter), ace = top(arms, (c) => part(c, c.pline?.gs))[0], men = cards.filter(isHitter);
  let field = eight(men);
  if (ace && arms.every((a) => field.some(([, c]) => c === a))) field = eight(men.filter((c) => c !== ace));
  for (const [pos, c] of field) put(pos, c);

  // The designated hitter: the man who did it most, or the best bat left on a club that never had one.
  if (shape.dh) {
    const other = left(isStarter).some((c) => c !== ace), bats = left((c) => isHitter(c) && (c !== ace || other)), did = top(bats, (c) => part(c, c.posG.DH))[0];
    const bat = (c: Card) => ((c.pa ?? 0) >= DH_PA ? 1 : 0) + (hitterProfile(c)?.woba ?? 0);
    put("DH", did && part(did, did.posG.DH) >= 20 ? did : top(bats, bat)[0]);
  }

  // The rotation: the men who started most, the best of them first.
  const start = (c: Card) => c.startWar ?? c.pitWar ?? c.war, relieve = (c: Card) => c.reliefWar ?? c.pitWar ?? c.war;
  top(top(left(isStarter), (c) => part(c, c.pline?.gs)).slice(0, shape.rotation), start).forEach((c, i) => put(`SP${i + 1}`, c));

  // The bullpen: the man with the saves closes, the men who pitched most make up the rest, best first, and the longest arm comes last.
  if (shape.bullpen > 0) {
    const saver = top(left(isPitcher), (c) => part(c, c.pline?.sv))[0], innings = (c: Card) => part(c, c.ip);
    put("CL", saver && part(saver, saver.pline?.sv) >= 3 ? saver : top(left((c) => isPitcher(c) && innings(c) >= 10), relieve)[0] ?? top(left(isPitcher), relieve)[0]);
    const pen = top(top(left(isPitcher), innings).slice(0, shape.bullpen - 1), relieve);
    const long = pen.length > 3 ? top(pen.slice(2), (c) => c.pit?.reliefOuts ?? 0)[0] : undefined;
    [...pen.filter((c) => c !== long), ...(long ? [long] : [])].forEach((c, i) => put(`RP${i + 1}`, c));
  }

  // The bench: a catcher first, then the men who played most.
  const sub = top(left((c) => isHitter(c) && eligible(c, "C")), (c) => part(c, c.posG.C))[0], rest = top(left(isHitter), played);
  [...(sub ? [sub] : []), ...rest.filter((c) => c !== sub)].slice(0, shape.bench).forEach((c, i) => put(`BN${i + 1}`, c));
  return out;
}
