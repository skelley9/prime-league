/**
 * The league clock server (D-189): plays the game days that are due in every
 * online league on a scheduled calendar, when nobody has the league open, and
 * starts the season of a league whose Opening Day has come (D-209). A GitHub
 * Actions schedule runs it (.github/workflows/clock.yml).
 *
 * It reads the deployed game's data files (the same ones every member's
 * device loads), plays each league's due sim times with the game's own code
 * (src/game/server.ts), and writes the league back only if nobody changed it
 * meanwhile (the version check every device uses). Box scores go to the
 * shared table, as a device's would.
 *
 * Needs SUPABASE_SERVICE_ROLE_KEY in the environment (a repository secret,
 * never in the code): row-level security keeps every other key to the
 * leagues its user belongs to. Without it, it says so and does nothing.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=… npx tsx --conditions @prime/source apps/web/scripts/run-clock.ts [--dry]
 */
import { createClient } from "@supabase/supabase-js";
import type { Pool } from "@prime/draft";
import { loadGame, setDataBase, type GameData } from "../src/data/load.js";
import { peakOf } from "../src/data/players.js";
import { compactBox } from "../src/game/boxes.js";
import { replayRows } from "../src/game/replay.js";
import { due } from "../src/game/clock.js";
import { dynCards } from "../src/game/dynasty.js";
import type { LeagueSave } from "../src/game/model.js";
import { openingDue, openSeason } from "../src/game/opening.js";
import { environment, leaguePool } from "../src/game/rules.js";
import { playDue } from "../src/game/server.js";
import { migrate } from "../src/game/store.js";
import { SUPABASE_URL } from "../src/online/config.js";

const DRY = process.argv.includes("--dry");
const DATA = process.env.PL_DATA_URL || "https://skelley9.github.io/prime-league/data/";
const URL_ = process.env.SUPABASE_URL || SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
/** Leagues a run plays at most, and seconds it spends, so a run ends well inside the next one. */
const MAX_LEAGUES = 200, BUDGET_S = 20 * 60;

/** The deployed data files, with a retry: the static host now and then answers 503. */
async function loadData(): Promise<GameData> {
  for (let i = 0; ; i++) {
    try { return await loadGame(); } catch (e) {
      if (i >= 3) throw e;
      console.log(`Data files: ${e instanceof Error ? e.message : e} Trying again.`);
      await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
    }
  }
}

interface Row { id: string; save: unknown; version: number; code: string; owner: string }

async function main(): Promise<void> {
  if (!KEY) {
    console.log("No SUPABASE_SERVICE_ROLE_KEY: the clock server is off. Scheduled leagues still play on members' devices (docs/ONLINE.md).");
    return;
  }
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const t0 = Date.now();
  // Only what a scheduled league in season or the playoffs needs: id and version first, the save when it owes days.
  const { data: running, error } = await db.from("leagues").select("id,version,updated_at")
    .eq("save->settings->season->>advance", "scheduled").in("save->>phase", ["season", "post"])
    .order("updated_at", { ascending: true }).limit(MAX_LEAGUES);
  if (error) throw new Error(`Couldn't list leagues: ${error.message}`);
  // And the ones still building whose commissioner named a day for the season to start, once it has come.
  const { data: opening, error: e0 } = await db.from("leagues").select("id,version,updated_at")
    .eq("save->>phase", "build").not("save->opening", "is", null).lte("save->opening->at", Date.now())
    .order("updated_at", { ascending: true }).limit(MAX_LEAGUES);
  if (e0) throw new Error(`Couldn't list the leagues to open: ${e0.message}`);
  const list = [...(opening ?? []), ...(running ?? [])];
  console.log(`${running?.length ?? 0} scheduled league(s) in season or the playoffs, ${opening?.length ?? 0} with Opening Day due.`);
  if (!list.length) return;

  setDataBase(DATA);
  let data: GameData | null = null;
  const pools = new Map<string, Pool>();
  const poolOf = async (s: LeagueSave, d: GameData): Promise<Pool> => {
    // The same key the app prices a league's pool by (App.tsx), less the league's id: leagues alike share it.
    const dyn = dynCards(s);
    const key = `${JSON.stringify(s.settings.pool)}|${JSON.stringify(s.settings.economy)}|${s.settings.season.usageCap}|${s.settings.season.games}|${s.settings.rules.environment}|${s.settings.rules.environmentYear}|${s.settings.rules.dh}|${s.settings.basics.teams}|${dyn.length ? `${s.id}|${s.seasonNo}|${dyn.length}` : ""}`;
    let p = pools.get(key);
    if (!p) {
      const base = s.settings.pool.mode === "prime" ? peakOf(d.season, d.stray) : d.season;
      p = leaguePool(dyn.length ? [...base, ...dyn] : base, s.settings, environment(s.settings, d.envs), d.teams, d.spread);
      pools.set(key, p);
    }
    return p;
  };

  let played = 0, leagues = 0, opened = 0;
  for (const { id } of list) {
    if ((Date.now() - t0) / 1000 > BUDGET_S) { console.log("Out of time for this run: the rest play next run."); break; }
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: row, error: e1 } = await db.from("leagues").select("id,save,version,code,owner").eq("id", id).single<Row>();
      if (e1 || !row) { console.log(`${id}: couldn't read (${e1?.message ?? "gone"})`); break; }
      const save: LeagueSave = { ...migrate(row.save), online: { id, code: row.code, owner: row.owner, version: row.version } };
      const opens = openingDue(save);
      if (!opens && !due(save)) break;
      data ??= await loadData();
      const pool = await poolOf(save, data);
      let start = save;
      if (opens) {
        const o = await openSeason(save, pool, data);
        if (o.why) { console.log(`${id}: Opening Day is here, but it can't start. ${o.why}`); break; }
        start = o.save;
      }
      const owed = due(start), r = playDue(start, pool, data);
      console.log(`${id}: ${opens ? "the season starts, " : ""}${owed} game day(s) due, ${r.games.length} game(s) played, now ${r.save.phase}.`);
      if (DRY) break;
      const v = row.version;
      const next = { ...r.save, online: { ...r.save.online!, version: v + 1 } };
      const { data: ok, error: e2 } = await db.from("leagues").update({ save: next, name: next.name, version: v + 1, updated_at: new Date().toISOString() }).eq("id", id).eq("version", v).select("version");
      if (e2) { console.log(`${id}: couldn't save (${e2.message})`); break; }
      if (!ok?.length) { console.log(`${id}: someone changed the league meanwhile; reading it again.`); continue; }
      const boxes = r.games.map((g) => ({ league_id: id, key: g.key, day: g.summary.day, box: compactBox(g) }));
      for (let i = 0; i < boxes.length; i += 200) {
        const { error: e3 } = await db.from("boxes").upsert(boxes.slice(i, i + 200));
        if (e3) { console.log(`${id}: box scores not stored (${e3.message})`); break; }
      }
      // And the recent games whole, so anyone in the league can watch them (D-191).
      const replays = await replayRows(id, r.save.clubs.length, r.games);
      for (let i = 0; i < replays.length; i += 40) {
        const { error: e4 } = await db.from("boxes").upsert(replays.slice(i, i + 40));
        if (e4) { console.log(`${id}: replays not stored (${e4.message})`); break; }
      }
      played += owed;
      if (opens) opened++;
      leagues++;
      break;
    }
  }
  console.log(`Started ${opened} season(s) and played ${played} game day(s) in ${leagues} league(s) in ${Math.round((Date.now() - t0) / 1000)} s.`);
}

// A failed run is retried by the next one: say so in the log, without failing the job (and mailing the owner).
main().catch((e) => { console.log(`::warning::The league clock didn't finish this run: ${e instanceof Error ? e.message : e}. The next run tries again.`); });
