import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");

export interface PackLeague {
  year: number;
  lg: string;
  rates: number[];
  pitRates: number[];
  pitcherBatRates: number[];
  rPerG: number;
  sbPerPA: number;
  csPerPA: number | null;
  shPerPA: number | null;
  gidpPerPA: number | null;
  roePerBipOut: number;
  wpPbBkPerPA: number;
  startOuts: number;
  reliefOutsPerApp: number;
  cgRate: number;
  bfPerOut: number;
  dh: boolean;
}

export interface PackTeam {
  lahmanId: string;
  lg: string;
  name: string;
  G: number;
  W: number;
  L: number;
  R: number;
  RA: number;
  errFactor: number;
  shPerPA: number;
  park: string | null;
}

export interface PackPlayer {
  name: string;
  bats: "L" | "R" | "B";
  throws: "L" | "R" | "B";
  pos: string | null;
  bat: null | {
    rates: number[];
    base: number[];
    pa: number;
    speed: number;
    sbAtt: number;
    sbSucc: number;
    gidp: number | null;
  };
  actualBat: null | Record<string, number | null>;
  pit?: {
    rates: number[];
    base: number[];
    bf: number;
    g: number;
    gs: number;
    sv: number;
    gf: number;
    startOuts: number | null;
    reliefOuts: number | null;
    bfPerOut: number;
  };
  actualPit?: Record<string, number>;
}

export interface PackGame {
  date: string;
  num: number;
  v: string;
  h: string;
  park: string;
  vs: number;
  hs: number;
  outs: number | null;
  vsp: string | null;
  hsp: string | null;
  dh: boolean;
  vl?: [string, number][];
  hl?: [string, number][];
}

export interface SeasonPack {
  schema: number;
  dataset: string;
  year: number;
  outcomes: string[];
  leagues: Record<string, PackLeague>;
  parks: Record<string, { pf: number[]; pfR: number; games: number }>;
  teams: Record<string, PackTeam>;
  players: Record<string, PackPlayer>;
  rosters: Record<string, { batters: [string, number][]; pitchers: { id: string; g: number; gs: number; outs: number; sv: number; gf: number }[] }>;
  games: PackGame[];
  attribution: string;
}

export function buildDir(): string {
  const latest = join(REPO_ROOT, "data", "build", "LATEST");
  if (!existsSync(latest)) {
    throw new Error("No dataset build found. Run: pnpm etl (python3 -m etl.prime_etl.cli all)");
  }
  return join(REPO_ROOT, "data", "build", readFileSync(latest, "utf8").trim());
}

export function loadPack(year: number, dir = buildDir()): SeasonPack {
  const p = join(dir, "packs", `${year}.json`);
  if (!existsSync(p)) throw new Error(`No replay pack for ${year} in ${dir}; add it to validation/suites.json and rebuild.`);
  return JSON.parse(readFileSync(p, "utf8")) as SeasonPack;
}

export function loadSuites(): Record<string, number[]> {
  return JSON.parse(readFileSync(join(REPO_ROOT, "validation", "suites.json"), "utf8"));
}
