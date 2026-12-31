/**
 * The world a bench plays in: `--env average` (the default, what a new league
 * plays in: the average season since 1947, D-197), a season with a data pack
 * (`--env 2019`), or the average of a span (`--env 1920-2025`).
 */
import type { LeagueContext } from "@prime/engine";
import { AVERAGE_SEASON } from "@prime/draft";
import { averageSeason } from "@prime/draft/node";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";

export function benchEnv(argv = process.argv): { name: string; ctx: LeagueContext; rPerG: number } {
  const i = argv.indexOf("--env"), name = i >= 0 && argv[i + 1] ? argv[i + 1]! : "average";
  if (name === "average") return { name, ctx: AVERAGE_SEASON.context, rPerG: AVERAGE_SEASON.runsPerGame };
  if (name.includes("-")) {
    const [a, b] = name.split("-").map(Number) as [number, number], avg = averageSeason(a, b);
    if (!avg) throw new Error("No data build found. Run: pnpm etl");
    return { name, ctx: avg.context, rPerG: avg.runsPerGame };
  }
  const lgs = loadPack(Number(name)).leagues, lg = lgs.AL ?? Object.values(lgs)[0]!;
  return { name, ctx: ctxFor(lg), rPerG: lg.rPerG };
}
