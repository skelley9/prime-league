import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, withDefaults } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { cardIdOf } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { allTime, isStarter, lineScore, nameSides, seriesWords, soFar, starDay, starDays, starFresh, starGame, starHost, starKey, starPark, starScore, starSideOf, theVote, timesNamed, withStars } from "../src/game/allstar.js";
import { compactBox, fromCompact, gameStar, parseKey, summaryOf } from "../src/game/boxes.js";
import { nextSeason, seasonRecord } from "../src/game/history.js";
import { cpuBuild, fillClub, newLeague, seasonClubs, simPostAll, simulate, startSeason } from "../src/game/league.js";
import { edition } from "../src/game/media.js";
import type { LeagueSave, StarGame } from "../src/game/model.js";
import { inRing, ringKey } from "../src/game/replay.js";
import { collect } from "../src/game/room.js";
import { environment, leaguePool } from "../src/game/rules.js";

const dir = buildDir();

/** A league with a schedule of one game a day for as many days as it has games. */
const fake = (teams: number, games: number, over: Partial<LeagueSave> = {}): LeagueSave => ({
  id: "L", seasonNo: 1, phase: "season", settings: withDefaults({ basics: { teams }, season: { games } }, fromPreset("standard", "T")),
  clubs: Array.from({ length: teams }, (_, i) => ({ id: `c${i}`, name: `Harbor City ${["Gulls", "Owls", "Bears", "Larks", "Foxes", "Hawks", "Otters", "Rams"][i]}`, abbr: `T${i}`, human: i > 1 && i < 4, park: { kind: "neutral" }, slots: {} })),
  season: { schedule: Array.from({ length: games }, (_, d) => ({ day: d, home: 0, away: 1 })), next: 0, games: [] }, ...over,
} as unknown as LeagueSave);
const star = (o: number, n: number, over: Partial<StarGame> = {}): StarGame => ({ season: 1, by: "year", at: 1968, host: "c2", old: [], new: [], g: { day: 80, home: "new", away: "old", homeRuns: n, awayRuns: o, innings: 9 } as StarGame["g"], ...over });
const was = (n: number, o: number, m: number, by: StarGame["by"] = "year") => ({ n, star: { by, at: 1968, old: o, new: m, innings: 9, park: "", host: "c0", men: [] } }) as unknown as NonNullable<LeagueSave["history"]>[number];

describe("the All-Star Game on paper (D-206)", () => {
  it("is played halfway through, its sides named a week ahead, in a league big and long enough", () => {
    expect(starDays(fake(8, 162))).toEqual({ named: 75, game: 80 });
    expect(starDays(fake(6, 40))).toEqual({ named: 18, game: 19 });
    expect(starDays(fake(5, 162))).toBeNull();
    expect(starDays(fake(8, 39))).toBeNull();
    const off = fake(8, 162);
    off.settings.social.allStar = false;
    expect(starDays(off)).toBeNull();
    // A league made before there was one has no such setting: it gets the game.
    delete (off.settings.social as { allStar?: boolean }).allStar;
    expect(starDays(off)).not.toBeNull();
  });

  it("goes around the league, people's parks first", () => {
    const hosts = Array.from({ length: 9 }, (_, i) => starHost(fake(8, 162, { seasonNo: i + 1 })).id);
    expect(hosts).toEqual(["c2", "c3", "c0", "c1", "c4", "c5", "c6", "c7", "c2"]);
    // A neutral park has no name worth printing.
    expect(starPark(fake(8, 162), { host: "c2" })).toBe("the home of the Bears");
  });

  it("keeps the argument going from season to season", () => {
    expect(starScore(star(3, 5), star(3, 5).g!)).toBe("Moderns 5, Old-Timers 3");
    expect(lineScore(was(1, 4, 1, "age").star!)).toBe("Veterans\u00a04, Kids\u00a01");
    const save = fake(8, 162, { seasonNo: 3, star: star(3, 5, { season: 3 }), history: [was(1, 4, 1), was(2, 1, 2), was(2, 9, 0, "age")] });
    expect(allTime(save, "year")).toEqual({ old: 1, new: 2 });
    expect(seriesWords(save, "year")).toBe("The Moderns lead the series 2-1.");
    expect(seriesWords(save, "age")).toBe("");
    expect(seriesWords(fake(8, 162, { history: [was(1, 4, 1), was(2, 1, 2)] }), "year")).toBe("The series is tied at 1.");
    // Once the season is in the archive it counts once.
    expect(allTime({ ...save, history: [...save.history!, was(3, 3, 5)] }, "year")).toEqual({ old: 1, new: 2 });
  });

  it("is news for a week of games after it's played, and last season's isn't", () => {
    const at = (played: number, over: Partial<LeagueSave> = {}) => { const s = fake(8, 162, { star: star(3, 5), ...over }); s.season!.games = Array.from({ length: played }, (_, d) => ({ day: d })) as never; return s; };
    expect([starFresh(at(81)), starFresh(at(88)), starFresh(at(89))]).toEqual([true, true, false]);
    expect(starGame(at(20, { seasonNo: 2 }))).toBeUndefined();
  });

  it("has a key of its own", () => {
    const save = fake(8, 162, { star: star(3, 5) });
    expect(starKey(save)).toBe("L:s:0");
    expect(parseKey("L:s:0")).toEqual({ phase: "s", i: 0 });
    expect(summaryOf(save, "L:s:0")?.homeRuns).toBe(5);
    expect(summaryOf({ ...save, seasonNo: 2 }, "L:s:0")).toBeUndefined();
    expect([ringKey("L:s:0", 8), inRing(save, "L:s:0")]).toEqual(["replay:s0", true]);
  });

  it("names the man with the best night, not the first big swing", () => {
    const bat = (id: string, x: object) => ({ id, PA: 4, AB: 4, R: 0, H: 0, "2B": 0, "3B": 0, HR: 0, RBI: 0, BB: 0, SO: 0, SB: 0, HBP: 0, wpa: 0, ...x }), pit = (id: string, x: object) => ({ id, outs: 6, H: 0, R: 0, ER: 0, BB: 0, SO: 3, HR: 0, W: 0, L: 0, SV: 0, wpa: 0, ...x });
    const box = (batting: object[], pitching: object[]) => ({ home: { runs: 6, batting, pitching }, away: { runs: 2, batting: [bat("lost", { H: 4, HR: 4, RBI: 2, R: 2 })], pitching: [] } }) as never;
    expect(gameStar(box([bat("first", { AB: 3, H: 1, "2B": 1, RBI: 1, R: 1, wpa: 0.1 }), bat("big", { H: 3, HR: 1, RBI: 3, R: 2, SB: 1, wpa: 0.05 })], [pit("arm", { W: 1, wpa: 0.1 })]))).toEqual({ id: "big", line: "3-for-4, HR, 3 RBI, 2 R, SB" });
    // A complete game is a star's night in the league; two good innings aren't one among All-Stars.
    expect(gameStar(box([bat("big", { H: 2, HR: 1, RBI: 1, R: 1 })], [pit("arm", { outs: 27, H: 4, SO: 11, W: 1, wpa: 0.3 })]))?.line).toBe("9.0 IP, 4 H, 0 ER, 11 K, the win");
  });
});

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("the All-Star Game played", () => {
  const data = dir ? gameData() : (null as unknown as GameData);
  const made = (social: object = {}) => {
    const settings = withDefaults({ basics: { teams: 6 }, season: { games: 40 }, social }, fromPreset("standard", "Star League"));
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "stars-1" });
    const me = save.clubs.findIndex((c) => c.human), pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    save = cpuBuild(save, pool, data.teams);
    save = { ...save, id: "stars", clubs: save.clubs.map((c, i) => (i === me ? fillClub(save, me, pool, data.teams, { seed: "me" }).club : c)) };
    return { pool, save: startSeason(save, pool, data) };
  };
  const { pool, save: opening } = dir ? made() : ({} as ReturnType<typeof made>);
  const when = dir ? starDays(opening)! : (null as unknown as NonNullable<ReturnType<typeof starDays>>);
  const upTo = (s: LeagueSave, day: number) => simulate(s, pool, data, new Set(s.season!.schedule.slice(s.season!.next).map((x) => x.day).filter((d) => d <= day)).size);
  const eve = dir ? upTo(opening, when.game - 1).save : (null as unknown as LeagueSave), night = dir ? upTo(eve, when.game) : (null as unknown as ReturnType<typeof simulate>);

  it("has a vote until the sides are named, then twenty-one a side with somebody from every club", () => {
    const early = upTo(opening, when.named - 3).save, vote = theVote(early, pool, seasonClubs(early, pool, data), when.game)!;
    expect(starGame(early)).toBeUndefined();
    expect(vote.old.map((x) => x.slot)).toEqual(vote.new.map((x) => x.slot));
    expect(vote.old).toHaveLength(9);
    for (const row of [...vote.old, ...vote.new]) { expect(row.top[0]!.share).toBe(1); expect(row.top.every((x) => x.share >= 0 && x.share <= 1)).toBe(true); }

    const s = starGame(eve)!;
    expect(s.g).toBeUndefined();
    for (const side of [s.old, s.new]) {
      expect(side).toHaveLength(21);
      expect(side.filter((x) => isStarter(x.slot)).map((x) => x.slot).sort()).toEqual(["1B", "2B", "3B", "C", "CF", "DH", "LF", "RF", "SS"]);
      expect(side.slice(0, 9).every((x) => isStarter(x.slot))).toBe(true);
    }
    const all = [...s.old, ...s.new];
    expect(new Set(all.map((x) => cardIdOf(x.id))).size).toBe(42);
    for (const c of eve.clubs) expect(all.some((x) => x.id.endsWith(`@${c.id}`))).toBe(true);
    for (const x of s.old) if (!x.guest && s.by === "year") expect(pool.byId.get(cardIdOf(x.id))!.year).toBeLessThanOrEqual(s.at);
    // The ones left out really were, best season first.
    expect(s.out).toHaveLength(4);
    expect(s.out!.every((x) => !all.some((y) => cardIdOf(y.id) === cardIdOf(x.id)))).toBe(true);
    expect([...s.out!].sort((a, b) => b.war - a.war)).toEqual(s.out);
    expect(eve.news.some((x) => /^The All-Star teams are in: the Old-Timers play the Moderns/.test(x.text))).toBe(true);
    expect(eve.news.some((x) => /^Going to the All-Star Game for the Lamplighters: /.test(x.text))).toBe(true);
  });

  it("is the same game on every device, however the days are played, and counts for nothing", () => {
    const s = starGame(night.save)!, key = starKey(opening), once = upTo(opening, when.game);
    expect(s.g).toBeDefined();
    expect(starGame(once.save)).toEqual(s);
    expect(night.games.at(-1)!.key).toBe(key);
    expect(once.games.find((g) => g.key === key)!.box).toEqual(night.games.at(-1)!.box);
    // The same league without it: every game, every line and every standing is the same.
    const off = made({ allStar: false }), plain = upTo(off.save, when.game);
    expect(plain.save.star).toBeUndefined();
    expect(plain.save.season).toEqual(night.save.season);
    expect(once.games.filter((g) => g.key !== key).map((g) => g.summary)).toEqual(plain.games.map((g) => g.summary));
    // It isn't played twice, and a league that's past it when it comes along goes without until next season.
    expect(upTo(night.save, when.game + 2).games.some((g) => g.key === key)).toBe(false);
    const late = upTo({ ...night.save, star: undefined }, when.game + 2);
    expect(late.save.star).toBeUndefined();
  }, 60_000);

  it("gets nearly everybody in, and gives a hurt or traded man's place away or along with him", () => {
    const s = starGame(night.save)!, box = night.games.at(-1)!.box;
    const played = new Set([...box.away.batting, ...box.home.batting, ...box.away.pitching, ...box.home.pitching].map((x) => x.id));
    expect([...s.old, ...s.new].filter((x) => played.has(x.id)).length).toBeGreaterThanOrEqual(38);
    expect([box.away.id, box.home.id].sort()).toEqual(["new", "old"]);
    expect([...s.old, ...s.new].some((x) => x.id === s.mvp!.id)).toBe(true);

    // On the day: one of the nine is hurt, and another has changed clubs since he was named.
    const named = starGame(eve)!, hurt = named.old[0]!, moved = named.new[1]!, from = eve.clubs.find((c) => moved.id.endsWith(`@${c.id}`))!, card = cardIdOf(moved.id);
    const slot = Object.keys(from.slots).find((k) => from.slots[k] === card)!, to = eve.clubs.find((c) => c.id !== from.id && c.slots[slot] && !Object.values(c.slots).includes(card) && ![...named.old, ...named.new].some((x) => x.id === `${c.slots[slot]}@${c.id}`) && !Object.values(from.slots).includes(c.slots[slot]!))!;
    const clubs = eve.clubs.map((c) => (c.id === from.id ? { ...c, slots: { ...c.slots, [slot]: to.slots[slot]! } } : c.id === to.id ? { ...c, slots: { ...c.slots, [slot]: card } } : c));
    const day = { ...night.save, star: named, clubs, season: { ...night.save.season!, injured: { [hurt.id]: { until: 999, what: "a pulled hamstring" } } } } as unknown as LeagueSave;
    const r = starDay(day, when.game, pool, seasonClubs(day, pool, data), environment(day.settings, data.envs).ctx)!;
    const at = r.star.old.find((x) => x.slot === hurt.slot)!;
    expect(at.id).not.toBe(hurt.id);
    expect(r.star.old).toHaveLength(21);
    expect(r.news.some((x) => x.text.includes("'s place in the All-Star Game."))).toBe(true);
    expect(r.star.new.map((x) => x.id)).toContain(`${card}@${to.id}`);
    expect(r.star.new.map((x) => x.id)).not.toContain(moved.id);
    // His season so far comes along.
    expect(soFar(day, pool)(`${card}@${to.id}`).ab).toBe(night.save.season!.bat[moved.id]?.AB ?? 0);
  });

  it("opens from the league server's short box, each man on his own side", () => {
    const g = night.games.at(-1)!, back = fromCompact(g.key, g.summary, compactBox(g), starSideOf(night.save));
    for (const side of ["away", "home"] as const) {
      expect(back.box[side].runs).toBe(g.box[side].runs);
      expect(back.box[side].hits).toBe(g.box[side].hits);
      expect(back.box[side].batting.map((b) => b.id).sort()).toEqual(g.box[side].batting.map((b) => b.id).sort());
    }
    expect(withStars(night.save).clubs.slice(-2).map((c) => c.id)).toEqual(["old", "new"]);
  });

  it("makes the front page the day the sides are named and the days after it's played", () => {
    const before = edition(eve, pool).stories, after = edition(night.save, pool).stories, front = (x: typeof after) => x.filter((y) => y.section === "front");
    expect(front(before)).toHaveLength(1);
    expect(front(before)[0]).toMatchObject({ id: "star", head: "The All-Star teams are in" });
    expect(front(after)).toHaveLength(1);
    expect(front(after)[0]!.head).toMatch(/^(Old-Timers \d+, Moderns \d+|Moderns \d+, Old-Timers \d+)/);
    expect(front(after)[0]!.deck).toContain(" is the MVP: ");
    // Not on the wire as well.
    expect(after.filter((x) => x.section === "wire" && /^The All-Star Game:/.test(x.head))).toHaveLength(0);
    const later = edition(upTo(night.save, when.game + 3).save, pool).stories;
    expect(front(later)[0]!.id).not.toBe("star");
    expect(later.some((x) => x.section === "wire" && /^The All-Star Game:/.test(x.head))).toBe(true);
  });

  it("goes in the almanac, the trophy room and a player's record, and the next season starts without it", () => {
    const end = simulate(night.save, pool, data, 999).save, done = end.phase === "post" ? simPostAll(end, pool, data).save : end, s = starGame(done)!;
    const rec = seasonRecord(done, pool), me = done.clubs.find((c) => c.human)!;
    expect(rec.star).toMatchObject({ by: s.by, at: s.at, host: s.host });
    expect(rec.star!.men).toHaveLength(42);
    expect(rec.star!.mvp!.line).toBe(s.mvp!.line);
    expect(rec.players!.filter((p) => p.star).length).toBeGreaterThan(20);
    const store = new Map<string, string>();
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
    collect(done, pool, (id) => id === me.id);
    const room = JSON.parse(store.get("pl-trophy-room")!) as { id: string; title: string; who: string }[];
    expect(room.find((x) => x.id.startsWith("stars:"))!.title).toMatch(/^All-Stars?$/);

    const next = nextSeason(done, pool, { rebuildCpu: false });
    expect(next.star).toBeUndefined();
    expect(next.history!.at(-1)!.star).toEqual(rec.star);
    const one = [...s.old, ...s.new].find((x) => rec.players!.some((p) => p.star && `${p.card}@${p.club}` === x.id))!;
    expect(timesNamed(done, pool.byId.get(cardIdOf(one.id))!, one.id)).toBe(1);
    expect(timesNamed(next, pool.byId.get(cardIdOf(one.id))!, one.id)).toBe(1);
  }, 60_000);

  it("needs a season's worth of regulars before it can count votes", () => {
    expect(nameSides(opening, pool, seasonClubs(opening, pool, data), when.game)).toBeNull();
  });
});
