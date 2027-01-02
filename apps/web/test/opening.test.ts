import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread, loadTeams } from "@prime/draft/node";
import { fromPreset, setPath } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { arrivals } from "../src/game/inbox.js";
import { cpuBuild, newLeague, updateClub } from "../src/game/league.js";
import type { ClubSave, LeagueSave } from "../src/game/model.js";
import { badDay, calendarFile, dayWords, evenings, firstGames, fromBox, openingDue, openSeason, setOpening, toBox, turnToOpen, until } from "../src/game/opening.js";
import { environment, leaguePool } from "../src/game/rules.js";
import { playDue } from "../src/game/server.js";
import { nextLine, summarize } from "../src/game/store.js";
import { claimClub, editsOf, mergeLeague, sameLeague } from "../src/online/merge.js";

const HOUR = 3600_000, DAY = 24 * HOUR;
const club = (id: string, extra: Partial<ClubSave> = {}): ClubSave => ({ id, name: `Club ${id}`, abbr: id.toUpperCase(), human: false, manager: "CPU · Power", style: "power", color: 0, slots: {}, ...extra } as ClubSave);
const league = (extra: Partial<LeagueSave> = {}): LeagueSave => ({
  id: "L", name: "Test", phase: "build", updated: 1, news: [], settings: { moves: { tradeReview: "vote" } },
  clubs: [club("c0", { human: true, uid: "ann", manager: "Ann" }), club("c1", { human: true, uid: "bo", manager: "Bo" }), club("c2"), club("c3", { human: true, uid: "cy", manager: "Cy" })],
  online: { id: "L", code: "ABC234", owner: "ann", version: 3 }, ...extra,
} as unknown as LeagueSave);
const sent = (s: LeagueSave): LeagueSave => ({ ...s, online: { ...s.online!, version: s.online!.version + 1 } });
/** Newer phones put a narrow space before PM. */
const plain = (s: string) => s.replace(/\u202f/g, " ");

describe("Opening Day by the calendar (D-209)", () => {
  // A Wednesday afternoon.
  const now = new Date(2027, 0, 6, 15, 20).getTime();

  it("offers evenings that are still ahead, each once, soonest first", () => {
    const say = (t: number) => evenings(t).map((x) => `${x.label} ${new Date(x.at).getDate()}`);
    expect(say(now)).toEqual(["Tonight, 8 PM 6", "Tomorrow, 8 PM 7", "Friday, 8 PM 8", "Sunday, 7 PM 10", "In a week, 8 PM 13"]);
    // At seven in the evening tonight is too soon to draft for. On a Thursday tomorrow is the Friday.
    expect(say(new Date(2027, 0, 7, 19).getTime())).toEqual(["Tomorrow, 8 PM 8", "Sunday, 7 PM 10", "In a week, 8 PM 14"]);
    // On a Friday the Friday on offer is next week's, which is also a week from today.
    expect(say(new Date(2027, 0, 8, 9).getTime())).toEqual(["Tonight, 8 PM 8", "Tomorrow, 8 PM 9", "Sunday, 7 PM 10", "Friday, 8 PM 15"]);
    // On a Saturday tomorrow is the Sunday: one choice for it, not two an hour apart.
    expect(say(new Date(2027, 0, 9, 12).getTime())).toEqual(["Tonight, 8 PM 9", "Tomorrow, 8 PM 10", "Friday, 8 PM 15", "In a week, 8 PM 16"]);
    for (const x of evenings(now)) expect(badDay(x.at, now)).toBeNull();
  });

  it("says when it is and how long until then", () => {
    const at = new Date(2027, 0, 8, 20).getTime();
    expect(plain(dayWords(at))).toBe("Friday, January 8 at 8:00 PM");
    expect(plain(dayWords(at, true))).toMatch(/^Friday, January 8 at 8:00 PM \S+$/);
    expect(until(at, now)).toMatchObject({ d: 2, h: 4, m: 40, words: "2 days and 4 hours" });
    expect(until(at, at - DAY).words).toBe("1 day");
    expect(until(at, at - 3 * HOUR - 12 * 60_000).words).toBe("3 hours and 12 minutes");
    expect(until(at, at - 45 * 60_000 - 20_000)).toMatchObject({ m: 45, s: 20, words: "45 minutes" });
    expect(until(at, at - 30_000).words).toBe("less than a minute");
    expect(until(at, at + DAY)).toMatchObject({ d: 0, h: 0, m: 0, s: 0 });
    // The date box holds the same minute, and an emptied one is no day at all.
    expect(toBox(at)).toBe("2027-01-08T20:00");
    expect(fromBox(toBox(at))).toBe(at);
    expect(fromBox("")).toBeNull();
    expect([badDay(null, now), badDay(now - HOUR, now), badDay(now + 400 * DAY, now), badDay(at, now)].map((x) => !!x)).toEqual([true, true, true, false]);
  });

  it("makes a calendar file phones and computers take, and moves the day already in there", () => {
    const at = Date.UTC(2027, 0, 9, 1), url = "https://example.com/prime-league/?join=ABC234#join", file = calendarFile({ id: "L1", name: "Bats; Balls, and a Very Long Name for a League of Old Friends" }, at, url, Date.UTC(2027, 0, 2));
    const lines = file.split("\r\n");
    expect(lines.at(-1)).toBe("");
    expect(file.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    // Folded lines put back together say what they should.
    const whole = file.replace(/\r\n /g, "").split("\r\n");
    expect(whole).toContain("DTSTART:20270109T010000Z");
    expect(whole).toContain("SUMMARY:Opening Day: Bats\\; Balls\\, and a Very Long Name for a League of Old Friends");
    expect(whole).toContain(`URL:${url}`);
    expect(whole.filter((l) => l === "BEGIN:VEVENT" || l === "END:VEVENT" || l === "BEGIN:VALARM" || l === "END:VALARM")).toEqual(["BEGIN:VEVENT", "BEGIN:VALARM", "END:VALARM", "END:VEVENT"]);
    const uid = (f: string) => f.match(/UID:(\S+)/)![1], seq = (f: string) => Number(f.match(/SEQUENCE:(\d+)/)![1]), later = calendarFile({ id: "L1", name: "Bats" }, at + DAY, url, Date.UTC(2027, 0, 3));
    expect(uid(later)).toBe(uid(file));
    expect(seq(later)).toBeGreaterThan(seq(file));
    expect(seq(later)).toBeLessThan(2 ** 31);
  });

  it("says when a scheduled league's first games play", () => {
    const s = (advance: string, simHours: number[]) => ({ season: { advance, simHours } }) as never, at = new Date(2027, 0, 8, 20).getTime();
    expect(firstGames(s("scheduled", [9, 15, 21]), at)).toBe(new Date(2027, 0, 8, 21).getTime());
    expect(firstGames(s("scheduled", [9]), at)).toBe(new Date(2027, 0, 9, 9).getTime());
    expect(firstGames(s("manual", [9]), at)).toBeNull();
  });

  it("is due once its hour has come, online and before the season only", () => {
    const at = now + DAY, s = setOpening(league(), at);
    expect(s.opening).toEqual({ at, tz: new Date(at).getTimezoneOffset() });
    expect([openingDue(s, at - 1), openingDue(s, at), openingDue(setOpening(s, null), at), openingDue({ ...s, phase: "season" }, at), openingDue({ ...s, online: undefined }, at), openingDue(league(), at)]).toEqual([false, true, false, false, false, false]);
    // The commissioner's device starts it, then the other managers' in turn. Somebody without a club never does.
    const turns = ["ann", "bo", "cy"].map((u) => turnToOpen(s, u));
    expect([...turns].sort((a, b) => a - b)).toEqual(turns);
    expect(new Set(turns).size).toBe(3);
    expect(turnToOpen(s, "stranger")).toBe(Infinity);
  });

  it("reaches everyone, survives a friend's save at the same moment, and is gone once the season is on", () => {
    const base = league(), at = now + DAY, boss = setOpening(base, at);
    expect(editsOf(base, boss)).toContain("@opening");
    const ready = (s: LeagueSave) => ({ ...s, clubs: s.clubs.map((c) => (c.id === "c1" ? { ...c, ready: true } : c)) });
    // Bo says he's done while Ann sets the day: both stand, whoever is first.
    expect(mergeLeague(boss, sent(ready(base)), "ann", editsOf(base, boss))).toMatchObject({ opening: { at }, clubs: [{}, { ready: true }, {}, {}] });
    const bos = ready(base), got = mergeLeague(bos, sent(boss), "bo", editsOf(base, bos));
    expect([got.opening?.at, got.clubs[1]!.ready]).toEqual([at, true]);
    // Moved, then dropped: a friend's older copy doesn't bring the old day back.
    const moved = sent(setOpening(boss, at + DAY)), dropped = sent(setOpening(boss, null)), old = ready(boss);
    expect(mergeLeague(old, moved, "bo", editsOf(boss, old)).opening?.at).toBe(at + DAY);
    expect("opening" in mergeLeague(old, dropped, "bo", editsOf(boss, old))).toBe(false);
    // The season has started on the server: a copy from before it has no say.
    const { opening: _o, ...rest } = boss, on = sent({ ...rest, phase: "season" } as LeagueSave);
    const late = setOpening(boss, at + 2 * DAY);
    expect(mergeLeague(late, on, "ann", editsOf(boss, late))).not.toHaveProperty("opening");
  });

  it("is news to everybody but the commissioner, and in the list of leagues", () => {
    const base = league(), at = new Date(2027, 0, 8, 20).getTime(), s = setOpening(base, at);
    expect(arrivals(base, s, "bo").map(plain)).toEqual(["Opening Day is set for Friday, January 8 at 8:00 PM."]);
    expect(arrivals(s, setOpening(s, at + DAY), "bo").map(plain)).toEqual(["Opening Day has moved to Saturday, January 9 at 8:00 PM."]);
    expect(arrivals(s, base, "bo")[0]).toMatch(/^Opening Day has no date any more/);
    expect([arrivals(base, s, "ann"), arrivals(s, s, "bo")]).toEqual([[], []]);
    const row = { next: "Draft room: 5 roster spots to fill", opens: at } as ReturnType<typeof summarize>;
    expect(plain(nextLine(row, now))).toBe("Draft room: 5 roster spots to fill · Opening Day Fri, Jan 8, 8:00 PM");
    expect(nextLine(row, at + 1)).toBe("It's Opening Day: open it and play ball");
    expect(nextLine({ ...row, opens: undefined }, now)).toBe("Draft room: 5 roster spots to fill");
  });
});

const dir = buildDir();
function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(loadTeams(dir!)), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("a season that starts by itself (D-209)", () => {
  it("finishes the clubs that aren't done, counts the calendar from the hour that was set, and comes out the same on every device", async () => {
    const data = gameData();
    let settings = fromPreset("standard", "Night Owls");
    for (const [k, v] of [["season.games", 20], ["basics.teams", 4], ["basics.divisions", 0], ["playoffs.teams", 2], ["playoffs.rounds", [3]], ["season.advance", "scheduled"], ["season.simsPerDay", 3], ["season.simHours", [9, 15, 21]]] as [string, unknown][]) settings = setPath(settings, k, v);
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    let s = cpuBuild(newLeague({ settings, presetId: "standard", people: [{ manager: "Ann", club: "Harbor City Lamplighters" }], data, seed: "open1" }), pool, data.teams);
    s = { ...s, clubs: s.clubs.map((c, i) => (i ? c : { ...c, uid: "ann" })), online: { id: s.id, code: "ABC234", owner: "ann", version: 1 } };
    s = claimClub(s, s.clubs[1]!.id, "bo", "Bo");
    // Bo let two players go and never came back; Ann has signed nobody at all.
    const [x, y, ...kept] = Object.entries(s.clubs[1]!.slots);
    s = updateClub(s, 1, { slots: Object.fromEntries(kept) });
    expect(Object.keys(s.clubs[0]!.slots)).toHaveLength(0);

    // The hour was eight in the evening on a clock five hours behind UTC, two days ago. Nobody has looked since.
    const at = Date.now() - 2 * DAY, set: LeagueSave = { ...s, opening: { at, tz: 300 } };
    const r = await openSeason(set, pool, data, { cities: async () => null, mine: (c) => c.uid === "ann" });
    expect(r.why).toBeUndefined();
    expect(r.save.phase).toBe("season");
    expect(r.save).not.toHaveProperty("opening");
    expect(r.save.clock).toEqual({ start: at, done: 0, tz: 300 });
    // Both are whole now, Bo with everybody he had kept, and the news says what was done for him.
    const full = s.clubs[2]!.slots, [a, b] = r.save.clubs;
    expect([Object.keys(a!.slots).length, Object.keys(b!.slots).length]).toEqual([Object.keys(full).length, Object.keys(full).length]);
    for (const [slot, id] of kept) expect(b!.slots[slot]).toBe(id);
    expect([x, y].every(Boolean)).toBe(true);
    expect(r.save.news.filter((n) => n.text.startsWith("The scouts fill")).map((n) => n.clubs[0]).sort()).toEqual([a!.id, b!.id].sort());
    // Two days on the league's clock are six sim times, and they're all played by whoever opens it.
    expect(playDue(r.save, pool, data).days).toBe(6);

    // Bo's phone did the same at the same moment: the same league, with nothing left to send.
    const other = await openSeason(structuredClone(set), pool, data, { cities: async () => null });
    expect(sameLeague(other.save, r.save)).toBe(true);

    // Before the hour, somebody pressing start mends their own club by hand first, and the calendar starts now.
    const early = await openSeason({ ...s, opening: { at: Date.now() + DAY, tz: 300 } }, pool, data, { cities: async () => null, mine: (c) => c.uid === "ann" });
    expect(early.why).toMatch(/^Harbor City Lamplighters: /);
    expect(early.save.phase).toBe("build");
    const byHand = await openSeason({ ...r.save, phase: "build", season: undefined, clock: undefined, opening: { at: Date.now() + DAY, tz: 300 } }, pool, data, { cities: async () => null });
    expect(Math.abs(byHand.save.clock!.start - Date.now())).toBeLessThan(60_000);
    expect(byHand.save.clock!.tz).toBe(new Date().getTimezoneOffset());
  });
});
