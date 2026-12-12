/** Spread of relievers' run prevention (fraction of league runs per batter), for the leverage ramp (D-108). */
import { simValue, translateCards, isStarter } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { DEFAULT_CONFIG, paProbabilities } from "@prime/engine";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
const loaded = loadPool("season")!;
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
const LW = [-0.29, 0.32, 0.35, 0.47, 0.77, 1.04, 1.4, -0.27];
const L = ctx.pitRates ?? ctx.rates;
const lw = (r: ArrayLike<number>) => Array.from(r).reduce((t, x, i) => t + x * LW[i]!, 0);
const rel = cards.filter((c) => c.pit && c.pos === "P" && !isStarter(c) && (c.pline?.g ?? 0) >= 30);
const xs = rel.map((c) => {
  const p = paProbabilities({ rates: L, base: L, speed: 0, sbAtt: 0, sbSucc: 0.7 }, c.pit!, ctx, { batterHand: "?", pitcherHand: "?", homeSign: 0, overStamina: 0 }, DEFAULT_CONFIG);
  return (lw(L) - lw(p)) / (pack.leagues.AL!.rPerG / 38);
}).sort((a, b) => a - b);
const q = (f: number) => xs[Math.floor(f * (xs.length - 1))]!.toFixed(3);
console.log(`relievers ${xs.length}: p10 ${q(0.1)} p25 ${q(0.25)} p50 ${q(0.5)} p75 ${q(0.75)} p90 ${q(0.9)} p97 ${q(0.97)} p99 ${q(0.99)}`);
void simValue;
