/**
 * Lineup card: who plays where, and in what order they bat.
 *
 * Positions: an exact search over assignments (dynamic programming over the
 * set of hitters used) that maximizes wins at each position, honoring any
 * position the manager locked. A player out of position costs real wins and
 * is flagged.
 *
 * Order: four philosophies, each a few lines of baseball logic, with locked
 * spots, an optional platoon tilt against the starter's hand, and the same
 * seeded wildness as the roster filler.
 */
import { Rng } from "@prime/engine";
import { winsAt, type Slot } from "./autofill.js";
import { hitterProfile, hz } from "./traits.js";
import { FIELD_POSITIONS, type Card, type Hand, type Pos } from "./types.js";

export interface Placement {
  card: Card;
  pos: Pos;
  wins: number;
  /** Not eligible at this position (played there anyway). */
  outOfPosition: boolean;
  note?: string;
}

const OUT_OF_POSITION = 3;

/** Assign positions to 8 or 9 hitters (9 with a DH). */
export function assignPositions(hitters: Card[], opts: { dh?: boolean; locked?: Record<string, Pos> } = {}): Placement[] {
  const positions: Pos[] = opts.dh === false ? [...FIELD_POSITIONS] : [...FIELD_POSITIONS, "DH"];
  if (hitters.length !== positions.length) throw new Error(`need ${positions.length} hitters, got ${hitters.length}`);
  const n = hitters.length;
  const locked = opts.locked ?? {};
  const value = positions.map((p) =>
    hitters.map((c) => {
      if (locked[c.id] && locked[c.id] !== p) return -Infinity;
      const slot: Slot = { id: p, pos: p, group: "lineup", label: p, importance: 1 };
      const w = winsAt(c, slot);
      return w ? w.wins : c.war - OUT_OF_POSITION;
    }),
  );
  // best[mask] = best total placing positions[0..popcount(mask)-1] using hitters in mask.
  const size = 1 << n;
  const best = new Float64Array(size).fill(-Infinity);
  const from = new Int32Array(size).fill(-1);
  best[0] = 0;
  for (let mask = 0; mask < size; mask++) {
    if (best[mask] === -Infinity) continue;
    const i = popcount(mask);
    if (i >= positions.length) continue;
    for (let j = 0; j < n; j++) {
      if (mask & (1 << j)) continue;
      const v = best[mask]! + value[i]![j]!;
      const next = mask | (1 << j);
      if (v > best[next]!) { best[next] = v; from[next] = j; }
    }
  }
  let mask = size - 1;
  if (best[mask] === -Infinity) throw new Error("locked positions conflict");
  const out: Placement[] = [];
  for (let i = positions.length - 1; i >= 0; i--) {
    const j = from[mask]!;
    const c = hitters[j]!, p = positions[i]!;
    const slot: Slot = { id: p, pos: p, group: "lineup", label: p, importance: 1 };
    const w = winsAt(c, slot);
    out.unshift({ card: c, pos: p, wins: value[i]![j]!, outOfPosition: !w, note: w ? w.note : `out of position at ${p}` });
    mask &= ~(1 << j);
  }
  return out;
}

function popcount(x: number): number {
  let c = 0;
  while (x) { x &= x - 1; c++; }
  return c;
}

/** "real": a real club's own order, from the lineups its manager really handed in (D-208). */
export type OrderStyle = "classic" | "modern" | "speed" | "zipper" | "real";

export const ORDER_STYLES: { id: OrderStyle; name: string; help: string }[] = [
  { id: "modern", name: "The Book", help: "Best three hitters bat 1st, 2nd and 4th; the next two 3rd and 5th. Gets the most plate appearances to the best bats." },
  { id: "classic", name: "Old School", help: "A table-setter leads off, a bat-control hitter 2nd, the best hitter 3rd and the slugger cleanup." },
  { id: "speed", name: "Speed at the Top", help: "The two fastest on-base threats lead off, then the power." },
  { id: "zipper", name: "Zipper", help: "The Book, then alternates left and right bats wherever it costs little, so a reliever can't face three lefties in a row." },
  { id: "real", name: "As they batted", help: "Every man where he usually batted that season, from the real lineups. Where nobody kept those (most of the 1800s), by trips to the plate a game: a leadoff man gets the most." },
];

/**
 * Trips to the plate a game: the top of an order gets about one more than the bottom. A part-time man's are held
 * down by the games he only came into, so his bat may move him up, as far as sixth or so.
 */
function trips(c: Card, woba: number): number {
  const g = c.line?.g ?? c.stints.reduce((s, x) => s + x[2], 0), t = (c.pa ?? 0) / Math.max(1, g);
  return t >= 3.7 ? t : Math.max(t, Math.min(3.95, 3.6 + 2 * (woba - 0.33)));
}

export interface OrderRequest {
  hitters: Card[];
  style?: OrderStyle;
  /** Starter's throwing hand: tilts toward the platoon advantage. */
  vsHand?: Hand;
  /** Card id -> batting spot (1-9). */
  locked?: Record<string, number>;
  wildness?: number;
  seed?: string | number;
}

export interface OrderSpot {
  spot: number;
  card: Card;
  why: string;
}

/** Platoon tilt in run value per PA (reference wOBA scale). */
function platoon(bats: Hand, vs: Hand | undefined): number {
  if (!vs || vs === "?" || bats === "?") return 0;
  if (bats === "B") return 0.008;
  return bats === vs ? -0.018 : 0.012;
}

export function battingOrder(req: OrderRequest): OrderSpot[] {
  const style = req.style ?? "modern";
  const rng = new Rng(`${req.seed ?? "order"}|${style}`);
  const wild = Math.min(Math.max(req.wildness ?? 0.2, 0), 1);
  const info = req.hitters.map((c) => {
    const p = hitterProfile(c);
    const jitter = wild * 0.012 * rng.gaussish();
    return {
      c,
      woba: (p?.woba ?? 0.25) + platoon(c.bats, req.vsHand) + jitter,
      obp: (p?.obp ?? 0.28) + jitter,
      power: hz(c, "power") + jitter * 40,
      speed: hz(c, "speed") + 0.5 * (c.bat?.sbAtt ?? 0) * 10 + jitter * 40,
      contact: hz(c, "contact") + hz(c, "avoid_k") + jitter * 40,
    };
  });
  type Info = (typeof info)[number];
  const n = info.length;
  const spots: (Info | null)[] = Array(n).fill(null);
  const whys: string[] = Array(n).fill("");
  const free = new Set(info);
  for (const [id, spot] of Object.entries(req.locked ?? {})) {
    const x = info.find((i) => i.c.id === id);
    if (!x || spot < 1 || spot > n || spots[spot - 1]) continue;
    spots[spot - 1] = x;
    whys[spot - 1] = "Locked";
    free.delete(x);
  }
  const take = (spot: number, score: (x: Info) => number, why: string) => {
    if (spots[spot - 1] || !free.size) return;
    let best: Info | null = null;
    for (const x of free) if (!best || score(x) > score(best)) best = x;
    spots[spot - 1] = best!;
    whys[spot - 1] = why;
    free.delete(best!);
  };
  const fillRest = () => {
    for (let s = 1; s <= n; s++) take(s, (x) => x.woba, "Next best bat");
  };

  if (style === "classic") {
    take(1, (x) => x.obp * 10 + 0.4 * x.speed, "Table-setter: on base and runs");
    take(3, (x) => x.woba, "Best hitter");
    take(4, (x) => x.power + 20 * x.woba, "Cleanup power");
    take(2, (x) => x.contact + 10 * x.obp, "Bat control");
    take(5, (x) => x.power + 20 * x.woba, "Protection");
    fillRest();
  } else if (style === "real") {
    // A man nobody has a spot for goes where his trips to the plate would put him among these nine.
    const often = [...info].sort((a, b) => trips(b.c, b.woba) - trips(a.c, a.woba)), at = (x: Info) => x.c.spot ?? often.indexOf(x) + 1;
    for (let s = 1; s <= n; s++) take(s, (x) => -at(x) - often.indexOf(x) / 1000, "Where he usually batted that season");
  } else if (style === "speed") {
    take(1, (x) => x.speed + 15 * x.obp, "Fastest on-base threat");
    take(2, (x) => x.speed + 15 * x.obp, "Speed behind the leadoff man");
    take(3, (x) => x.woba, "Best hitter");
    take(4, (x) => x.power + 20 * x.woba, "Cleanup power");
    take(5, (x) => x.power + 20 * x.woba, "Power");
    fillRest();
  } else {
    // The Book: top three to 1, 2, 4 (best OBP leads off), next two to 3 and 5.
    const ranked = [...free].sort((a, b) => b.woba - a.woba);
    const top3 = ranked.slice(0, 3);
    const lead = top3.slice().sort((a, b) => b.obp - a.obp)[0];
    if (lead) take(1, (x) => (x === lead ? 1 : 0), "Best on-base among the top three bats");
    take(2, (x) => (top3.includes(x) ? 10 + x.obp : x.woba), "Top-three bat, most PAs");
    take(4, (x) => (top3.includes(x) ? 10 + x.power : x.woba), "Top-three bat with the most power");
    take(3, (x) => x.woba + 0.02 * x.power, "Next best bat");
    take(5, (x) => x.woba + 0.02 * x.power, "Power behind cleanup");
    fillRest();
    if (style === "zipper") zipper(spots as Info[], whys, new Set(Object.values(req.locked ?? {})));
  }
  return (spots as Info[]).map((x, i) => ({ spot: i + 1, card: x.c, why: whys[i]! }));
}

/** Swap neighbors (or next-but-one) to break up same-hand runs when it costs little. */
function zipper(order: { c: Card; woba: number }[], whys: string[], lockedSpots: Set<number>) {
  const side = (c: Card) => (c.bats === "B" ? "B" : c.bats === "?" ? "?" : c.bats);
  const clash = (i: number) => {
    const a = order[i - 1], b = order[i];
    if (!a || !b) return false;
    const x = side(a.c), y = side(b.c);
    return x === y && x !== "B" && x !== "?";
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < order.length; i++) {
      if (!clash(i)) continue;
      for (const j of [i + 1, i + 2]) {
        if (j >= order.length || lockedSpots.has(i + 1) || lockedSpots.has(j + 1)) continue;
        if (side(order[j]!.c) === side(order[i]!.c)) continue;
        if (Math.abs(order[j]!.woba - order[i]!.woba) > 0.03) continue;
        [order[i], order[j]] = [order[j]!, order[i]!];
        [whys[i], whys[j]] = [`Zipper: breaks up a run of ${side(order[i - 1]!.c)} bats`, whys[i]!];
        break;
      }
    }
  }
}
