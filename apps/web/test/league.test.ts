import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hitterProfile, isPitcher, paceOuts, Pool, TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { table } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { canStart, cantBuild, cpuBuild, cpuDraftsLast, fillClub, fillSplit, newLeague, nextPostGames, poolShort, readyClubs, updateClub, setSlot, simPostAll, simPostDay, simPostRound, simulate, startSeason } from "../src/game/league.js";
import { basesBefore, movesOn } from "../src/game/runners.js";
import { analyze, races } from "../src/game/analytics.js";
import { awards } from "../src/game/stats.js";
import { nextSeason, recordBook } from "../src/game/history.js";
import { seasonNews, type LeagueSave } from "../src/game/model.js";
import { summarize } from "../src/game/store.js";
import { environment, isLegal, leaguePool, legality, reshape, rosterShape, slotsFor } from "../src/game/rules.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("a Standard league on one device, start to champion", () => {
  const data = dir ? gameData() : (null as unknown as GameData);

  it("auto-fills hitters and pitchers in their own styles, with the money split and an era (D-151)", () => {
    const settings = fromPreset("standard", "Split");
    const save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "t-split" });
    const env = environment(settings, data.envs);
    const pool = leaguePool(data.season, settings, env, data.teams, data.spread);
    const i = save.clubs.findIndex((c) => c.human);
    const slots = slotsFor(settings, save.clubs[i]);
    const bat = new Set(slots.filter((x) => x.group === "lineup" || x.group === "bench").map((x) => x.id));
    const spend = (club: typeof save.clubs[number], side: boolean) => Object.entries(club.slots).filter(([k]) => bat.has(k) === side).reduce((t, [, id]) => t + pool.byId.get(id)!.salary, 0);
    const lean = fillSplit(save, i, pool, data.teams, { fill: slots.map((x) => x.id), bat: "power", pit: "ace", batShare: 0.75, seed: "a" }).club;
    const arms = fillSplit(save, i, pool, data.teams, { fill: slots.map((x) => x.id), bat: "power", pit: "ace", batShare: 0.35, seed: "a" }).club;
    expect(Object.keys(lean.slots)).toHaveLength(slots.length);
    for (const b of [0.35, 0.58, 0.75]) {
      const c = fillSplit(save, i, pool, data.teams, { fill: slots.map((x) => x.id), bat: "balanced", pit: "balanced", batShare: b, seed: "z" }).club;
      expect(Math.abs(spend(c, true) / (spend(c, true) + spend(c, false)) - b)).toBeLessThan(0.04);
    }
    expect(spend(lean, true) / (spend(lean, true) + spend(lean, false))).toBeGreaterThan(spend(arms, true) / (spend(arms, true) + spend(arms, false)) + 0.15);
    const total = (c: typeof lean) => spend(c, true) + spend(c, false);
    expect(total(lean)).toBeLessThanOrEqual(settings.economy.cap + 1e-6);
    // Hitters only: the pitching spots stay open.
    const only = fillSplit(save, i, pool, data.teams, { fill: [...bat], bat: "speed", pit: "gas", seed: "b" }).club;
    expect(Object.keys(only.slots).every((k) => bat.has(k))).toBe(true);
    // An era keeps to its years where it can.
    const dead = fillClub(save, i, pool, data.teams, { fill: slots.map((x) => x.id), filters: { yearMin: 1901, yearMax: 1919 }, seed: "c" }).club;
    const years = Object.values(dead.slots).map((id) => pool.byId.get(id)!.year);
    expect(years.filter((y) => y >= 1901 && y <= 1919).length / years.length).toBeGreaterThan(0.85);
  });

  it("creates, builds, plays and crowns a champion; rivals may share a player", () => {
    const settings = fromPreset("standard", "Test League");
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "t1" });
    expect(save.clubs).toHaveLength(12);
    expect(save.clubs.filter((c) => c.human)).toHaveLength(1);
    const env = environment(settings, data.envs);
    const pool = leaguePool(data.season, settings, env, data.teams, data.spread);
    expect(pool.cards.length).toBeGreaterThan(80000);
    // Era translation (D-098): 1943 Josh Gibson is a legend in a modern league, not a 100-homer cartoon.
    const gibson = pool.cards.find((c) => c.name === "Josh Gibson" && c.year === 1943)!;
    const p = hitterProfile(gibson)!;
    expect(p.hr600).toBeGreaterThan(45);
    expect(p.hr600).toBeLessThan(90);
    save = cpuBuild(save, pool, data.teams);
    const slots = slotsFor(settings);
    // MLB's 26-man roster (D-100): 13 position players (9 starters with the DH, 4 on the bench) and 13 pitchers.
    expect(slots).toHaveLength(26);
    expect(slots.filter((s) => s.group === "rotation" || s.group === "bullpen" || s.group === "closer")).toHaveLength(13);
    expect(rosterShape({ ...settings, rules: { ...settings.rules, dh: false } })).toEqual({ bench: 5, rotation: 5, bullpen: 8 });
    for (let i = 1; i < 12; i++) expect(Object.keys(save.clubs[i]!.slots).length, save.clubs[i]!.name).toBe(26);
    // CPU clubs never share a player with each other (D-122): no league of identical rosters.
    const cpuPeople = save.clubs.slice(1).flatMap((c) => Object.values(c.slots).map((id) => id.slice(0, id.lastIndexOf("-"))));
    expect(new Set(cpuPeople).size).toBe(cpuPeople.length);
    // The person may pick a player a CPU club already has (rivals may share, D-096).
    const star = pool.search({ role: "hitter", positions: ["RF"] }, "war", 1).cards[0]!;
    save = setSlot(save, 0, "RF", star.id);
    expect(legality(save, 0, pool).find((c) => c.label.startsWith("Roster"))!.ok).toBe(false);
    expect(canStart(save, pool).ok).toBe(false);
    // Fill the rest; the club stays legal.
    const { club } = fillClub(save, 0, pool, data.teams, { styles: [{ id: "balanced" }] });
    save = { ...save, clubs: [club, ...save.clubs.slice(1)] };
    expect(save.clubs[0]!.slots.RF).toBe(star.id);
    const issues = legality(save, 0, pool).filter((c) => !c.ok && c.hard);
    expect(issues, JSON.stringify(issues)).toEqual([]);
    // Roster split (D-104): 11 pitchers and 6 bench bats. Two relievers must go first.
    const full = save.clubs[0]!;
    const refused = reshape(full, settings, pool, { pitchers: 11, rotation: 5 });
    expect("error" in refused && refused.error).toMatch(/Release 2 first/);
    const lighter = { ...full, slots: Object.fromEntries(Object.entries(full.slots).filter(([k]) => k !== "RP6" && k !== "RP7")) };
    const ok = reshape(lighter, settings, pool, { pitchers: 11, rotation: 4 });
    expect("club" in ok).toBe(true);
    if ("club" in ok) {
      const sl = slotsFor(settings, ok.club);
      expect(sl).toHaveLength(26);
      expect(sl.filter((x) => x.group === "bench")).toHaveLength(6);
      expect(sl.filter((x) => x.group === "rotation")).toHaveLength(4);
      // The fifth starter heads the bullpen; nobody was lost.
      expect(Object.keys(ok.club.slots)).toHaveLength(24);
      expect(Object.values(ok.club.slots)).toContain(full.slots.SP5);
      // Two bench bats later, the 11-pitcher club is legal.
      const more = fillClub({ ...save, clubs: [ok.club, ...save.clubs.slice(1)] }, 0, pool, data.teams, { styles: [{ id: "balanced" }] }).club;
      expect(Object.keys(more.slots)).toHaveLength(26);
      expect(legality({ ...save, clubs: [more, ...save.clubs.slice(1)] }, 0, pool).filter((c) => !c.ok && c.hard)).toEqual([]);
    }
    for (let i = 0; i < 12; i++) expect(isLegal(save, i, pool), `${save.clubs[i]!.name}: ${JSON.stringify(legality(save, i, pool).filter((c) => !c.ok))}`).toBe(true);
    const before = save;
    save = startSeason(save, pool, data);
    expect(save.phase).toBe("season");
    // Score like the era (D-158): one multiplier per outcome, measured at Opening Day, the same on every device.
    expect(save.season!.calib).toHaveLength(8);
    expect(startSeason(before, pool, data).season!.calib).toEqual(save.season!.calib);
    for (const c of save.season!.calib!) { expect(c).toBeGreaterThanOrEqual(0.5); expect(c).toBeLessThanOrEqual(2); }
    let r = simulate(save, pool, data, 7);
    save = r.save;
    expect(r.games.length).toBeGreaterThan(30);
    expect(r.games.some((g) => g.pbp)).toBe(true);
    r = simulate(save, pool, data, Infinity);
    save = r.save;
    expect(save.phase).toBe("post");
    const t = table(save.season!);
    expect(t.reduce((s, x) => s + x.w + x.l + x.t, 0)).toBe(12 * 162);
    const rpg = t.reduce((s, x) => s + x.rs, 0) / (12 * 162);
    // Calibrated to its environment: 4.37 a game in the all-time average (D-197). Uncalibrated, a drafted league scores about a run more (D-158).
    expect(Math.abs(rpg - env.rPerG)).toBeLessThan(0.45);
    // The leaders read like real ones (D-197): in AL and NL seasons since 1947 the strikeout king averaged 253 (383 at most), the home-run king 45 (73), and no batter has struck out more than 223 times.
    const best = (rows: object[], k: string) => Math.max(...rows.map((x) => (x as Record<string, number>)[k]!)), B = Object.values(save.season!.bat), P = Object.values(save.season!.pit);
    expect(best(P, "SO")).toBeGreaterThan(200); expect(best(P, "SO")).toBeLessThan(385);
    expect(best(B, "HR")).toBeGreaterThan(35); expect(best(B, "HR")).toBeLessThan(74);
    expect(best(B, "SO")).toBeLessThan(250);
    expect(best(B, "H")).toBeLessThan(263);
    expect(best(P, "outs") / 3).toBeLessThan(330);
    const pas = B.reduce((n, b) => n + b.PA, 0);
    expect(Math.abs(B.reduce((n, b) => n + b.SO, 0) / pas - env.ctx.rates[0]!)).toBeLessThan(0.012);
    expect(Math.abs(B.reduce((n, b) => n + b.HR, 0) / pas - env.ctx.rates[6]!)).toBeLessThan(0.004);
    // The same player-season on two clubs keeps two stat lines.
    const shared = save.clubs.slice(1).find((c) => Object.values(c.slots).includes(star.id));
    if (shared) {
      expect(save.season!.bat[`${star.id}@c0`]!.G).toBeGreaterThan(100);
      expect(save.season!.bat[`${star.id}@${shared.id}`]!.G).toBeGreaterThan(100);
    }
    // Our own analytics (D-100) add up: batting runs net to zero before park
    // adjustment, WAR is sized to the league (1,000 per 2,430 games), and the
    // races have sane leaders.
    const a = analyze(save, save.season!, pool);
    expect(a.bat.every((b) => Number.isFinite(b.war) && Number.isFinite(b.wrcPlus))).toBe(true);
    expect(a.pit.every((p) => Number.isFinite(p.war) && Number.isFinite(p.fip))).toBe(true);
    const rawRuns = a.bat.reduce((s, b) => s + b.bat + ((1 + (a.lg.pf.get(b.club) ?? 1)) / 2 - 1) * a.lg.runsPerPa * b.t.PA, 0);
    expect(Math.abs(rawRuns)).toBeLessThan(1);
    const war = a.bat.reduce((s, b) => s + b.war, 0) + a.pit.reduce((s, p) => s + p.war, 0);
    const pool1000 = (1000 * a.lg.games) / 2430;
    expect(war / pool1000).toBeGreaterThan(0.8);
    expect(war / pool1000).toBeLessThan(1.2);
    const mvp = races(a)[0]!.rows[0]!;
    expect(mvp.score).toBeGreaterThan(3);
    expect(mvp.score).toBeLessThan(16);
    expect(awards(save, pool).map((x) => x.title)).toContain("Most Valuable Player");
    // Nobody is the rookie of the year twice (D-205).
    const roy = (x: typeof a) => races(x).find((r0) => r0.title === "Rookie of the Year")?.rows[0]?.id;
    const won = roy(a);
    expect(won).toBeDefined();
    expect(roy({ ...a, seen: new Set([pool.byId.get(won!.split("@")[0]!)!.person]) })).not.toBe(won);
    // The playoffs a game day, a round or the rest at a time (D-179).
    const first = nextPostGames(save);
    expect(first.length).toBe(save.post!.series.filter((x) => x.round === 0).length);
    expect(first.every((x) => x.game === 1 && x.home === x.series.a)).toBe(true);
    r = simPostDay(save, pool, data);
    save = r.save;
    expect(r.games.length).toBe(first.length);
    // Every playoff game keeps its play-by-play, and the runners rebuilt from it match the logged bases (D-180).
    for (const gm of r.games) {
      const pbp = gm.pbp!;
      const b = basesBefore(pbp);
      pbp.forEach((e, i) => expect(b[i]!.reduce((m, id, k) => m | (id ? 1 << k : 0), 0)).toBe(e.basesBefore));
      const unknown = b.flat().filter((x) => x === "?").length, known = b.flat().filter((x) => x && x !== "?").length;
      expect(unknown).toBeLessThanOrEqual(known * 0.02);
      for (let i = 0; i < pbp.length; i++) for (const mv of movesOn(pbp, b, i)) { expect(mv.to).toBeGreaterThanOrEqual(0); expect(mv.to).toBeLessThanOrEqual(4); }
    }
    // Five days off first, so every club opens with its ace (D-200).
    expect(r.games[0]!.summary.day).toBe(save.season!.games.at(-1)!.day + 6);
    for (const { summary: gm } of r.games) for (const [k, cid] of [gm.away, gm.home].entries()) expect(gm.sp![k]).toBe(`${save.clubs.find((c) => c.id === cid)!.slots.SP1}@${cid}`);
    const round0 = save.post!.round;
    r = simPostRound(save, pool, data);
    save = r.save;
    expect(save.phase === "done" || save.post!.round === round0 + 1).toBe(true);
    expect(save.post!.series.filter((x) => x.round === round0).every((x) => x.winner !== undefined)).toBe(true);
    r = simPostAll(save, pool, data);
    save = r.save;
    expect(save.phase).toBe("done");
    expect(save.post!.champion).toBeGreaterThanOrEqual(0);
    expect(save.news.some((n) => n.text.startsWith("CHAMPIONS!"))).toBe(true);
    // A day to travel when a series changes parks, a day off before each round, and nobody starts on short rest (D-200).
    for (const x of save.post!.series) {
      const gs = x.games.map((k) => save.post!.state.games[k]!);
      gs.forEach((gm, k) => { if (k) expect(gm.day - gs[k - 1]!.day, `game ${k + 1} of ${x.bestOf}`).toBe(gm.home === gs[k - 1]!.home || x.bestOf < 5 ? 1 : 2); });
      const last = x.round && Math.max(...save.post!.series.filter((y) => y.round === x.round - 1).flatMap((y) => y.games.map((k) => save.post!.state.games[k]!.day)));
      if (x.round) expect(gs[0]!.day).toBe(last + 2);
    }
    const starts = new Map<string, number>();
    for (const gm of save.post!.state.games) for (const id of gm.sp!) { expect(gm.day - (starts.get(id) ?? -99)).toBeGreaterThan(4); starts.set(id, gm.day); }
    // The save is plain JSON.
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
    // The hub's summary (D-101) knows the person's club, its record and what's next.
    const sum = summarize(save);
    expect(sum.mine!.name).toBe("Harbor City Lamplighters");
    expect(sum.mine!.w + sum.mine!.l).toBe(162);
    expect(sum.mine!.rank).toBeGreaterThanOrEqual(1);
    expect(sum.next).toMatch(/won it all/);
    // Next season (D-101): the season is archived, the league goes back to building with the same clubs.
    const champ = save.clubs[save.post!.champion!]!.id;
    const s2 = nextSeason({ ...save, clubs: save.clubs.map((c) => ({ ...c, ready: true })) }, pool, { rebuildCpu: true });
    expect(s2.phase).toBe("build");
    // Last season's "I'm done drafting" is not this season's (D-200): the league waits for everybody again.
    expect(s2.clubs.filter((c) => c.ready)).toEqual([]);
    expect(s2.seasonNo).toBe(2);
    expect(s2.season).toBeUndefined();
    expect(s2.post).toBeUndefined();
    expect(s2.history).toHaveLength(1);
    const rec = s2.history[0]!;
    expect(rec.champion).toBe(champ);
    expect(rec.runnerUp).toBeDefined();
    expect(rec.runnerUp).not.toBe(champ);
    expect(rec.standings).toHaveLength(12);
    expect(rec.standings.reduce((n, x) => n + x.w, 0)).toBe(rec.standings.reduce((n, x) => n + x.l, 0));
    expect(rec.awards.map((x) => x.title)).toContain("Most Valuable Player");
    expect(rec.leaders.find((l) => l.stat === "HR")!.rows[0]!.value).toBeGreaterThan(20);
    expect(s2.clubs[0]!.slots).toEqual(save.clubs[0]!.slots);
    expect(Object.keys(s2.clubs[1]!.slots)).toHaveLength(0);
    expect(s2.seed).not.toBe(save.seed);
    // Last season's wire is still in the save, and none of it is this season's news (D-201).
    expect(seasonNews(save)).toEqual(save.news);
    expect(seasonNews(s2)[0]!.text).toMatch(/^Season 2 of .* is open for building\. The .* are the champions to beat\.$/);
    expect(seasonNews(s2).every((x) => x.day === 0 && !x.text.startsWith("CHAMPIONS!"))).toBe(true);
    expect(s2.news.some((x) => x.text.startsWith("CHAMPIONS!"))).toBe(true);
    // The record book reads the archive.
    const book = recordBook(s2);
    expect(book.seasons).toHaveLength(1);
    expect(book.clubs.find((c) => c.club === champ)!.titles).toBe(1);
    expect(book.clubs.reduce((n, c) => n + c.w, 0)).toBe(rec.standings.reduce((n, x) => n + x.w, 0));
    expect(book.records.find((r) => r.stat === "HR")!.rows[0]!.season).toBe(1);
    expect(book.teamRecords.find((r) => r.label === "Best record")).toBeDefined();
    // Season 2 builds and starts like the first.
    const s2b = cpuBuild(s2, pool, data.teams);
    for (let i = 1; i < 12; i++) expect(isLegal(s2b, i, pool)).toBe(true);
    const s2c = startSeason(s2b, pool, data);
    expect(s2c.phase).toBe("season");
    expect(summarize(s2c).seasons).toBe(1);
    expect(JSON.parse(JSON.stringify(s2c))).toEqual(s2c);
  });

  it("one missing friend never holds up Opening Day: the scouts finish the roster and keep every pick that fits (D-193)", () => {
    const settings = fromPreset("standard", "Test League");
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    const built = cpuBuild(newLeague({ settings, presetId: "standard", people: [], data, seed: "t3" }), pool, data.teams);
    const friend = (slots: Record<string, string>) => ({ ...built, clubs: built.clubs.map((c, i) => (i === 1 ? { ...c, human: true, uid: "bo", manager: "Bo", slots } : c)) });
    const full = built.clubs[1]!.slots, card = (id: string) => pool.byId.get(id)!;
    const legal = (s: LeagueSave) => legality(s, 1, pool).filter((c) => !c.ok && c.hard).map((c) => c.label);
    const nobodyMine = () => false;

    // Half a roster: only the open spots change.
    const half = Object.fromEntries(Object.entries(full).filter((_, k) => k % 2 === 0));
    const a = readyClubs(friend(half), pool, data.teams, nobodyMine);
    expect(legal(a)).toEqual([]);
    expect(a.clubs[1]!.slots).toMatchObject(half);
    expect(canStart(a, pool).ok).toBe(true);
    expect(a.news[0]!.clubs).toEqual([built.clubs[1]!.id]);
    expect(a.news[0]!.text).toMatch(/scouts fill 13 open spots/);

    // Nobody at all: a whole roster.
    expect(legal(readyClubs(friend({}), pool, data.teams, nobodyMine))).toEqual([]);

    // Over the cap (a star traded for with last season's cash): one player makes the room, the rest stay.
    const cheap = Object.entries(full).filter(([k]) => k.startsWith("SP")).sort((x, y) => card(x[1]).salary - card(y[1]).salary)[0]!;
    const on = new Set(Object.values(full).map((id) => card(id).person));
    const star = pool.search({ role: "pitcher", positions: ["SP"] }, "salary", 200).cards.find((c) => !on.has(c.person) && c.salary < 40)!;
    const over = friend({ ...full, [cheap[0]]: star.id });
    expect(legal(over).some((x) => x.startsWith("Payroll"))).toBe(true);
    const b = readyClubs(over, pool, data.teams, nobodyMine);
    expect(legal(b)).toEqual([]);
    const kept = Object.values(over.clubs[1]!.slots).filter((id) => Object.values(b.clubs[1]!.slots).includes(id));
    expect(kept.length).toBeGreaterThanOrEqual(24);
    expect(b.news[0]!.text).toMatch(/To fit the rules, .+ (is|are) let go\. .+ signs?\./);

    // Too few real innings: relievers' arms out of the rotation until the staff covers a season.
    const relievers = pool.cards.filter((c) => isPitcher(c) && c.pos === "P" && paceOuts(c) / 3 < 45 && c.salary < 1.5 && !on.has(c.person));
    const thin = friend(Object.fromEntries(Object.entries(full).map(([k, id]) => (/^(SP|RP|CL)/.test(k) ? [k, relievers.splice(0, 1)[0]!.id] : [k, id]))));
    expect(legal(thin).some((x) => x.startsWith("Real IP"))).toBe(true);
    const d = readyClubs(thin, pool, data.teams, nobodyMine);
    expect(legal(d)).toEqual([]);

    // The commissioner's own club is theirs to fix.
    expect(readyClubs(over, pool, data.teams, (c) => c.uid === "bo").clubs[1]!.slots).toEqual(over.clubs[1]!.slots);
  });

  it("one club per player: the CPU never takes a player who is already on a club", () => {
    const settings = fromPreset("standard", "Test League");
    settings.pool.duplicates = "perLeague";
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "t2" });
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    const star = pool.search({ role: "pitcher", positions: ["SP"] }, "war", 1).cards[0]!;
    save = setSlot(save, 0, "SP1", star.id);
    save = cpuBuild(save, pool, data.teams);
    const people = save.clubs.flatMap((c) => Object.values(c.slots).map((id) => id.slice(0, id.lastIndexOf("-"))));
    expect(new Set(people).size).toBe(people.length);
  });

  it("a Peak League opens: people pick first, then every CPU club builds a legal roster (D-199)", () => {
    const settings = fromPreset("peak", "Peaks");
    expect(cpuDraftsLast(settings)).toBe(true);
    expect(cpuDraftsLast(fromPreset("standard", "x"))).toBe(false);
    const peak = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "prime_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "prime" }))));
    const pool = leaguePool(peak, settings, environment(settings, data.envs), data.teams, data.spread);
    expect(poolShort(settings, pool)).toBeNull();
    for (const seed of ["pk0", "pk1", "pk2"]) {
      let save = newLeague({ settings, presetId: "peak", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed });
      save = updateClub(save, 0, { slots: fillClub(save, 0, pool, data.teams, { seed: "me" }).club.slots });
      const mine = Object.values(save.clubs[0]!.slots);
      const ready = readyClubs(save, pool, data.teams, () => true);
      expect(canStart(ready, pool).problems).toEqual([]);
      ready.clubs.forEach((c, i) => expect(legality(ready, i, pool).filter((x) => !x.ok && x.hard).map((x) => `${c.name}: ${x.label}`)).toEqual([]));
      expect(Object.values(ready.clubs[0]!.slots)).toEqual(mine);
      const people = ready.clubs.flatMap((c) => Object.values(c.slots).map((id) => pool.byId.get(id)!.person));
      expect(new Set(people).size).toBe(people.length);
    }
  });

  it("a CPU club nobody can mend never holds up Opening Day, and a pool too small for the league says so (D-199)", () => {
    const settings = fromPreset("standard", "Test League");
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    let save = cpuBuild(newLeague({ settings, presetId: "standard", people: [], data, seed: "t4" }), pool, data.teams);
    const on = new Set(Object.values(save.clubs[1]!.slots).map((id) => pool.byId.get(id)!.person));
    const arms = pool.cards.filter((c) => c.pos === "P" && paceOuts(c) / 3 < 45 && c.salary < 1.5 && !on.has(c.person));
    save = updateClub(save, 1, { slots: Object.fromEntries(Object.entries(save.clubs[1]!.slots).map(([k, id]) => (/^(SP|RP|CL)/.test(k) ? [k, arms.splice(0, 1)[0]!.id] : [k, id]))) });
    expect(isLegal(save, 1, pool)).toBe(false);
    expect(canStart(save, pool).ok).toBe(true);
    expect(canStart({ ...save, clubs: save.clubs.map((c, i) => (i === 1 ? { ...c, human: true } : c)) }, pool).ok).toBe(false);
    // Left to itself, the CPU mends it.
    expect(isLegal(cpuBuild(save, pool, data.teams), 1, pool)).toBe(true);
    // No players at all does hold it up.
    expect(canStart(updateClub(save, 1, { slots: {} }), pool).problems[0]!.issues[0]).toMatch(/0 hitters and 0 pitchers is too few/);

    expect(poolShort(settings, pool)).toBeNull();
    expect(cantBuild(updateClub(save, 0, { human: true, slots: {} }), pool, data.teams)).toBeNull();
    // Rules no club can meet are said too: 2,000 real innings from pitchers who never threw 60.
    const mean = { ...settings, roster: { ...settings.roster, minRealIp: 2000 } }, short = new Pool(pool.cards.filter((c) => (c.ip ?? 0) < 60), data.teams);
    expect(cantBuild({ ...updateClub(save, 0, { human: true, slots: {} }), settings: mean }, short, data.teams)).toMatch(/^No club can meet these rules with this player pool. The best try: Real IP/);
    // The last club of a thin pool goes over the cap for the cheapest left rather than hold everyone up.
    const dear = new Pool(pool.cards.filter((c) => c.salary >= 9), data.teams);
    const full = cpuBuild(updateClub(save, 1, { slots: {} }), dear, data.teams);
    expect(Object.keys(full.clubs[1]!.slots)).toHaveLength(26);
    const old = { ...settings, pool: { ...settings.pool, yearTo: 1874, duplicates: "perLeague" as const } };
    const few = leaguePool(data.season, old, environment(old, data.envs), data.teams, data.spread);
    expect(poolShort(old, few)).toMatch(/^The player pool is too small: 12 clubs need \d+ .+, and it has \d+\. Take in more years/);
  });
});
