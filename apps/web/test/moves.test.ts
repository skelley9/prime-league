import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath, type LeagueSettings } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { applyDepth, cpuBuild, newLeague, simPostAll, simulate, startSeason, swapSlots } from "../src/game/league.js";
import { addDrop, answer, claim, cpuView, deadlineDay, evenCash, freeAgents, gameDay, weekLimit, onWaivers, propose, release, reslot, settle, sign, suggestDeal, tradeDays, tradeProblem, tradeWindow, unclaim } from "../src/game/moves.js";
import { markOf, missed, starOf } from "../src/game/since.js";
import { arrivals } from "../src/game/inbox.js";
import { nextSeason } from "../src/game/history.js";
import { clubCards, environment, fits, isLegal, leaguePool, legality, slotsFor } from "../src/game/rules.js";
import { books } from "../src/game/money.js";
import { editsOf, mergeLeague, reconcile } from "../src/online/merge.js";
import type { LeagueSave } from "../src/game/model.js";

const dir = buildDir();

function gameData(): GameData {
  const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir!, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
  const envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir!, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir!), persons: [], spread: loadSpread(dir!)! };
}

describe.skipIf(!dir)("in-season moves, injuries and the series (D-112 to D-114)", () => {
  const data = dir ? gameData() : (null as unknown as GameData);
  let shared: { settings: LeagueSettings; pool: ReturnType<typeof leaguePool> } | null = null;
  const setup = (over: (s: LeagueSettings) => LeagueSettings = (s) => s) => {
    let settings = over(fromPreset("standard", "Moves League"));
    settings = setPath(settings, "season.games", 30);
    settings = setPath(settings, "basics.teams", 6);
    settings = setPath(settings, "basics.divisions", 0);
    settings = setPath(settings, "playoffs.teams", 2);
    settings = setPath(settings, "playoffs.rounds", [3]);
    const pool = shared && JSON.stringify(shared.settings.economy) === JSON.stringify(settings.economy) ? shared.pool : leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    shared ??= { settings, pool };
    let save = newLeague({ settings, presetId: "standard", people: [{ manager: "Me", club: "Harbor City Lamplighters" }, { manager: "Me", club: "Prairie Junction Owls" }], data, seed: "mv1" });
    // Every club, people's included, gets built by the CPU for the test.
    save = cpuBuild({ ...save, clubs: save.clubs.map((c) => ({ ...c, human: false })) }, pool, data.teams);
    save = { ...save, clubs: save.clubs.map((c, i) => ({ ...c, human: i < 2 })) };
    for (let i = 0; i < save.clubs.length; i++) expect(isLegal(save, i, pool), save.clubs[i]!.name).toBe(true);
    save = startSeason(save, pool, data);
    save = simulate(save, pool, data, 3).save;
    return { save, pool };
  };

  it("a fair trade with a CPU club goes through, a lopsided one is declined, and both rosters stay legal", () => {
    const { save, pool } = setup();
    const me = save.clubs[0]!, cpu = save.clubs[2]!;
    const mine = Object.values(me.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos !== "P");
    const theirs = Object.values(cpu.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos !== "P");
    // A cheap hitter of mine for a much better one of theirs (that still fits my cap): declined, with how much more they want.
    let lopsided = false;
    for (const g of [...mine].sort((a, b) => a.salary - b.salary)) {
      for (const t of [...theirs].sort((a, b) => b.salary - a.salary)) {
        // Asking for cash back keeps my payroll legal (both clubs are built to the cap).
        const need = t.salary - g.salary - books(save.settings, me, clubCards(me, pool)).room;
        const offer = { from: me.id, to: cpu.id, give: [g.id], get: [t.id], cash: need > 0 ? -Math.ceil(need * 100) / 100 : 0 };
        const v = cpuView(save, pool, offer);
        if (v.gets >= v.wants * 0.7 || tradeProblem(save, pool, offer)) continue;
        const no = propose(save, pool, offer);
        expect("tx" in no && no.tx.status).toBe("declined");
        expect("tx" in no && no.tx.note).toMatch(/want about \$[\d.]+M more/);
        lopsided = true;
        break;
      }
      if (lopsided) break;
    }
    expect(lopsided).toBe(true);
    // A hitter of mine worth more than one of theirs, with cash to even the payrolls (both clubs are built to the cap): accepted and carried out.
    let deal: { give: string; get: string; cash: number } | null = null;
    for (const g of [...mine].sort((a, b) => b.salary - a.salary)) {
      for (const t of theirs) {
        const cash = g.salary - t.salary;
        if (cash <= 0 || cash > 20) continue;
        const offer = { from: me.id, to: cpu.id, give: [g.id], get: [t.id], cash };
        const v = cpuView(save, pool, offer);
        if (v.gets >= v.wants + 0.5 && !tradeProblem(save, pool, offer)) { deal = { give: g.id, get: t.id, cash }; break; }
      }
      if (deal) break;
    }
    expect(deal).not.toBeNull();
    const yes = propose(save, pool, { from: me.id, to: cpu.id, give: [deal!.give], get: [deal!.get], cash: deal!.cash });
    expect("tx" in yes && yes.tx.status).toBe("accepted");
    const after = (yes as { save: LeagueSave }).save;
    expect(Object.values(after.clubs[0]!.slots)).toContain(deal!.get);
    expect(Object.values(after.clubs[2]!.slots)).toContain(deal!.give);
    expect(isLegal(after, 0, pool)).toBe(true);
    expect(isLegal(after, 2, pool)).toBe(true);
    expect(after.news[0]!.text).toMatch(/^TRADE:.*cash/);
    expect(after.clubs[0]!.capAdj).toBeCloseTo(deal!.cash, 5);
    expect(after.clubs[2]!.capAdj).toBeCloseTo(-deal!.cash, 5);
    // Carrying the log out again changes nothing.
    expect(JSON.stringify(settle(after, pool).clubs)).toBe(JSON.stringify(after.clubs));
    // And the season keeps playing with the new rosters.
    const later = simulate(after, pool, data, 2).save;
    expect(later.season!.next).toBeGreaterThan(after.season!.next);
  });

  it("CPU clubs can't be fleeced (D-187): filler for a star, holes at key spots, their best player, cash, too many deals", () => {
    const { save, pool } = setup();
    const me = save.clubs[0]!, cpu = save.clubs[2]!;
    const card = (id: string) => pool.byId.get(id)!;
    const hitters = (c: typeof me) => Object.values(c.slots).map(card).filter((x) => x.pos !== "P").sort((a, b) => b.salary - a.salary);
    const all = (c: typeof me) => Object.values(c.slots).map(card).sort((a, b) => b.salary - a.salary);
    // Two of mine for one of theirs: the second counts half, as depth, and they say so.
    const star = all(cpu)[0]!, [a1, a2] = all(me);
    const one = (id: string) => cpuView(save, pool, { from: me.id, to: cpu.id, give: [id], get: [star.id], cash: 0 }).gets;
    const v2 = cpuView(save, pool, { from: me.id, to: cpu.id, give: [a1!.id, a2!.id], get: [star.id], cash: 0 });
    expect(v2.gets).toBeLessThan(one(a1!.id) + one(a2!.id) - 1);
    expect(v2.reasons.join(" ")).toMatch(/2 for 1/);
    // Their best player takes an overpay.
    // Their best player (price by form) takes an overpay: exactly one of them.
    const faces = all(cpu).filter((x) => cpuView(save, pool, { from: me.id, to: cpu.id, give: [all(me)[0]!.id], get: [x.id], cash: 0 }).reasons.some((r) => /face of their franchise/.test(r)));
    expect(faces).toHaveLength(1);
    // A regular at shortstop (or catcher, or center) for a pitcher: they want the hole paid for.
    const spots = slotsFor(save.settings, cpu);
    const key = spots.find((x) => x.group === "lineup" && ["SS", "C", "CF"].includes(x.pos) && cpu.slots[x.id]);
    const arm = Object.values(me.slots).map(card).find((x) => x.pos === "P")!;
    if (key) {
      const v = cpuView(save, pool, { from: me.id, to: cpu.id, give: [arm.id], get: [cpu.slots[key.id]!], cash: 0 });
      expect(v.reasons.join(" ")).toMatch(/without a regular/);
    }
    // Cash counts at 75 cents on the dollar.
    const g1 = hitters(me)[5]!;
    const plain = cpuView(save, pool, { from: me.id, to: cpu.id, give: [g1.id], get: [], cash: 0 });
    const paid = cpuView(save, pool, { from: me.id, to: cpu.id, give: [g1.id], get: [], cash: 4 });
    expect(paid.gets - plain.gets).toBeCloseTo(3, 5);
    // Two deals with the same club in 30 game days: the third waits, whatever the value.
    const day = save.season!.games.at(-1)?.day ?? 0;
    const tx = [1, 2].map((n) => ({ id: `t${n}`, kind: "trade" as const, at: n, day, from: me.id, to: cpu.id, give: [], get: [], cash: 0, status: "accepted" as const, rev: 2, objections: [] }));
    const tired = cpuView({ ...save, tx }, pool, { from: me.id, to: cpu.id, give: [hitters(me)[0]!.id], get: [hitters(cpu).at(-1)!.id], cash: 0 });
    expect(tired.hard).toMatch(/last 30 game days/);
    const r = propose({ ...save, tx }, pool, { from: me.id, to: cpu.id, give: [hitters(me)[0]!.id], get: [hitters(cpu).at(-1)!.id], cash: 0 });
    if ("tx" in r) expect(r.tx.status).toBe("declined");
  });

  it("find a deal (D-156): what a CPU club would give for a player, and what it would take, both go through", () => {
    const { save, pool } = setup();
    const me = save.clubs[0]!, cpu = save.clubs[2]!;
    const mine = Object.values(me.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos !== "P").sort((a, b) => b.salary - a.salary);
    let found = 0;
    for (const g of mine.slice(0, 6)) {
      const d = suggestDeal(save, pool, { from: me.id, to: cpu.id, give: [g.id], get: [], cash: 0 });
      if (!d) continue;
      expect(d.get.length).toBeGreaterThan(0);
      const r = propose(save, pool, d);
      expect("tx" in r && r.tx.status).toBe("accepted");
      found++;
    }
    expect(found).toBeGreaterThan(0);
    const theirs = Object.values(cpu.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos !== "P").sort((a, b) => a.salary - b.salary);
    const ask = suggestDeal(save, pool, { from: me.id, to: cpu.id, give: [], get: [theirs[2]!.id], cash: 0 });
    expect(ask).not.toBeNull();
    expect("tx" in propose(save, pool, ask!) && (propose(save, pool, ask!) as { tx: { status: string } }).tx.status).toBe("accepted");
  });

  it("add / drop (D-156): one move, or nothing when the signing can't happen", () => {
    const { save, pool } = setup();
    const me = save.clubs[0]!;
    const fa = freeAgents(save, pool, me.id);
    const slots = slotsFor(save.settings, me);
    const room = books(save.settings, me, clubCards(me, pool)).room;
    let done = false;
    for (const id of Object.values(me.slots)) {
      const out = pool.byId.get(id)!, sl = slots.find((x) => me.slots[x.id] === id)!;
      const add = fa.find((c) => fits(c, sl) && c.salary <= out.salary + room && c.person !== out.person);
      if (!add) continue;
      const r = addDrop(save, pool, me.id, add.id, id);
      expect("save" in r).toBe(true);
      const after = (r as { save: LeagueSave }).save.clubs[0]!;
      expect(after.slots[sl.id]).toBe(add.id);
      expect(Object.values(after.slots)).not.toContain(id);
      done = true;
      break;
    }
    expect(done).toBe(true);
    // Too dear: the release isn't kept either.
    const first = Object.values(me.slots)[0]!, sl0 = slots.find((x) => me.slots[x.id] === first)!;
    const dear = fa.filter((c) => fits(c, sl0)).sort((a, b) => b.salary - a.salary)[0]!;
    if (dear.salary > pool.byId.get(first)!.salary + room) {
      const r = addDrop(save, pool, me.id, dear.id, first);
      expect("error" in r).toBe(true);
    }
  });

  it("the weekly limit (D-194): one player for another is one move, a move that fell through is none, and the next one opens a week later", () => {
    const { save, pool } = setup((s) => setPath(s, "moves.movesPerWeek", 2));
    const me = save.clubs[0]!, spots = slotsFor(save.settings, me).filter((x) => x.group === "bullpen");
    // Swap relievers until the league says no.
    const swap = (s: LeagueSave, k: number) => {
      const c = s.clubs[0]!, out = pool.byId.get(c.slots[spots[k]!.id]!)!, room = books(s.settings, c, clubCards(c, pool)).room;
      return addDrop(s, pool, c.id, freeAgents(s, pool, c.id).find((x) => fits(x, spots[k]!) && x.salary <= out.salary + room)!.id, out.id);
    };
    expect(weekLimit(save, me.id)).toEqual({ most: 2, used: 0, next: null });
    let s = (swap(save, 0) as { save: LeagueSave }).save;
    const first = gameDay(s);
    expect(weekLimit(s, me.id)).toEqual({ most: 2, used: 1, next: null });
    s = (swap(simulate(s, pool, data, 1).save, 1) as { save: LeagueSave }).save;
    expect(weekLimit(s, me.id)).toEqual({ most: 2, used: 2, next: first + 7 });
    const why = `That's 2 moves this week, the league's limit. The next one opens up on game day ${first + 8}.`;
    expect(swap(s, 2)).toEqual({ error: why });
    expect(release(s, pool, me.id, s.clubs[0]!.slots[spots[2]!.id]!)).toEqual({ error: why });
    // The other club has its own count. A week after the first swap, one opens up, and only one.
    expect(weekLimit(s, save.clubs[1]!.id).used).toBe(0);
    s = simulate(s, pool, data, first + 7 - gameDay(s)).save;
    expect(weekLimit(s, me.id)).toEqual({ most: 2, used: 1, next: null });
    s = (swap(s, 2) as { save: LeagueSave }).save;
    expect(weekLimit(s, me.id).next).toBe(first + 8);
  });

  it("dead money (soft cap): a player released in season leaves the rest of his salary on the cap (D-138)", () => {
    const { save, pool } = setup((s) => setPath(setPath(s, "economy.capType", "soft"), "economy.deadMoney", "prorated"));
    const me = save.clubs[0]!;
    const out = Object.values(me.slots).map((id) => pool.byId.get(id)!).sort((a, b) => b.salary - a.salary)[0]!;
    const ci = save.season!.clubs.indexOf(me.id);
    const games = save.season!.schedule.filter((g) => g.home === ci || g.away === ci);
    const played = save.season!.schedule.slice(0, save.season!.next).filter((g) => g.home === ci || g.away === ci).length;
    expect(played).toBeGreaterThan(0);
    const r = release(save, pool, me.id, out.id) as { save: LeagueSave };
    const dead = r.save.clubs[0]!.dead!;
    expect(dead).toBeCloseTo(out.salary * (1 - played / games.length), 1);
    expect(r.save.news[0]!.text).toMatch(/of his salary stays on their cap/);
    // The dead money is payroll: a free agent who costs more than the room left is refused, and one who fits signs.
    const room = books(r.save.settings, r.save.clubs[0]!, clubCards(r.save.clubs[0]!, pool)).room;
    const slot = Object.entries(me.slots).find(([, id]) => id === out.id)![0];
    const sl = slotsFor(save.settings, me).find((x) => x.id === slot)!;
    const fa = freeAgents(r.save, pool, me.id).filter((c) => fits(c, sl));
    const dear = fa.find((c) => c.salary > room + 1);
    if (dear) {
      const no = sign(r.save, pool, me.id, dear.id, slot);
      expect("error" in no && no.error).toMatch(/over the cap|minimum-salary|apron/);
    }
    const ok = fa.find((c) => c.salary <= room);
    if (ok) expect("save" in sign(r.save, pool, me.id, ok.id, slot)).toBe(true);
    expect(dear ?? ok).toBeDefined();
  });

  it("one person's two clubs can't trade with each other unless the league allows it", () => {
    const { save, pool } = setup((s) => setPath(s, "basics.multiClub", true));
    const a = save.clubs[0]!, b = save.clubs[1]!;
    const x = Object.values(a.slots).find((id) => pool.byId.get(id)!.pos === "P")!;
    const y = Object.values(b.slots).find((id) => pool.byId.get(id)!.pos === "P")!;
    expect(tradeProblem(save, pool, { from: a.id, to: b.id, give: [x], get: [y], cash: 0 })).toMatch(/your own clubs/);
    const open = { ...save, settings: setPath(save.settings, "moves.selfTrades", true) };
    const why = tradeProblem(open, pool, { from: a.id, to: b.id, give: [x], get: [y], cash: 0 });
    // Allowed now: either it goes through, or it fails only for a roster reason.
    if (!why) {
      const r = propose(open, pool, { from: a.id, to: b.id, give: [x], get: [y], cash: 0 });
      expect("tx" in r && r.tx.status).toBe("accepted");
    } else expect(why).not.toMatch(/your own clubs/);
  });

  it("release and sign: the spot opens, a free agent fills it, the cap holds", () => {
    // Standard's hard cap: a released salary comes straight off the books (soft-cap dead money is tested below).
    const { save, pool } = setup();
    const me = save.clubs[0]!;
    const slot = slotsFor(save.settings, me).find((x) => x.group === "bench")!;
    const out = me.slots[slot.id]!;
    const r = release(save, pool, me.id, out);
    expect("save" in r).toBe(true);
    const s1 = (r as { save: LeagueSave }).save;
    expect(s1.clubs[0]!.slots[slot.id]).toBeUndefined();
    const fa = freeAgents(s1, pool, me.id).filter((c) => c.pos !== "P" && c.salary <= 1 && c.pa && c.pa > 300)[0]!;
    const sgn = sign(s1, pool, me.id, fa.id, slot.id);
    expect("save" in sgn, "error" in sgn ? sgn.error : "").toBe(true);
    const s2 = (sgn as { save: LeagueSave }).save;
    expect(s2.clubs[0]!.slots[slot.id]).toBe(fa.id);
    // An open spot left open is filled before the next game day.
    const r2 = release(s2, pool, me.id, me.slots[slotsFor(save.settings, me).find((x) => x.group === "bullpen")!.id]!) as { save: LeagueSave };
    const played = simulate(r2.save, pool, data, 1).save;
    expect(Object.keys(played.clubs[0]!.slots)).toHaveLength(slotsFor(save.settings, me).length);
  });

  it("waiver claims (D-194): one into an open spot outlasts the stopgap, one can name who to drop, the worst record wins, and one can be taken back", () => {
    const { save, pool } = setup((s) => setPath(setPath(s, "pool.duplicates", "perLeague"), "moves.movesPerWeek", 0));
    const [me, other] = [save.clubs[0]!, save.clubs[1]!];
    const cards = (s: LeagueSave, i: number) => Object.values(s.clubs[i]!.slots);
    const cheap = (c: LeagueSave["clubs"][number]) => slotsFor(save.settings, c).filter((x) => x.group === "bullpen").map((x) => ({ slot: x.id, card: pool.byId.get(c.slots[x.id]!)! })).sort((a, b) => a.card.salary - b.card.salary);
    // The other club lets a reliever go. The first opens a spot and claims him: nobody has to go.
    const gone = cheap(other)[0]!, mine = cheap(me).at(-1)!;
    let s = (release(save, pool, other.id, gone.card.id) as { save: LeagueSave }).save;
    expect(onWaivers(s).map((w) => w.card)).toEqual([gone.card.id]);
    expect(claim(s, pool, other.id, gone.card.id, gone.slot)).toEqual({ error: "You just released him." });
    s = (release(s, pool, me.id, mine.card.id) as { save: LeagueSave }).save;
    const open = claim(s, pool, me.id, gone.card.id, mine.slot);
    expect("save" in open && open.save.tx!.at(-1)!.kind).toBe("claim");
    s = (open as { save: LeagueSave }).save;
    expect(claim(s, pool, me.id, gone.card.id, mine.slot)).toEqual({ error: "You already have a claim in." });
    // The next day is played with a stopgap in the spot; he makes way when the claim wins, and costs nothing.
    const day1 = simulate(s, pool, data, 1).save, stopgap = day1.clubs[0]!.slots[mine.slot]!;
    expect(stopgap && stopgap !== gone.card.id).toBe(true);
    const dead = day1.clubs[0]!.dead ?? 0, used = weekLimit(day1, me.id).used;
    const after = simulate(day1, pool, data, 2).save;
    expect(cards(after, 0)).toContain(gone.card.id);
    expect(cards(after, 0)).not.toContain(stopgap);
    expect(after.clubs[0]!.dead ?? 0).toBe(dead);
    expect(weekLimit(after, me.id).used).toBe(used + 1);
    expect(after.tx!.find((t) => t.kind === "claim")).toMatchObject({ status: "won", drop: stopgap });
    expect(legality(after, 0, pool).filter((c) => c.hard && !c.ok)).toEqual([]);
    // Settling again changes nothing.
    expect(settle(after, pool).clubs[0]!.slots).toEqual(after.clubs[0]!.slots);

    // Both want the next one, each naming who'd go: the worst record gets him, and the other keeps everybody.
    const third = save.clubs[2]!, prize = cheap(third)[0]!;
    let t = (release(save, pool, third.id, prize.card.id) as { save: LeagueSave }).save;
    const out = [me, other].map((c) => cheap(c).at(-1)!);
    expect("error" in claim(t, pool, me.id, prize.card.id, out[0]!.slot)).toBe(true);
    for (const [k, c] of [me, other].entries()) t = (claim(t, pool, c.id, prize.card.id, out[k]!.slot, out[k]!.card.id) as { save: LeagueSave }).save;
    const mark = markOf(t);
    const done = simulate(t, pool, data, 3).save;
    const won = [0, 1].filter((i) => cards(done, i).includes(prize.card.id));
    expect(won).toHaveLength(1);
    const lost = 1 - won[0]!;
    expect(cards(done, won[0]!)).not.toContain(out[won[0]!]!.card.id);
    expect(cards(done, lost)).toContain(out[lost]!.card.id);
    expect(done.tx!.find((x) => x.kind === "claim" && x.club === done.clubs[lost]!.id)).toMatchObject({ status: "lost" });
    // The dropped player goes through waivers himself, and each manager reads how it went (D-195).
    expect(done.tx!.some((x) => x.kind === "release" && x.card === out[won[0]!]!.card.id)).toBe(true);
    const said = (i: number) => missed({ ...done, active: i, clubs: done.clubs.map((c, k) => ({ ...c, human: k === i })) }, null, mark, (id) => pool.byId.get(id)?.name ?? id)!.lines.join(" ");
    expect(said(won[0]!)).toContain("You claimed ");
    expect(said(lost)).toContain("Your claim on ");

    // Taken back: nothing happens.
    const back = unclaim(s, s.tx!.at(-1)!.id);
    const quiet = simulate(back, pool, data, 3).save;
    expect(cards(quiet, 0)).not.toContain(gone.card.id);
  });

  it("what you missed (D-195): the club's games since the last look, where it stands and stood, and the best of it", () => {
    const { save, pool } = setup();
    const me = { ...save, clubs: save.clubs.map((c, i) => ({ ...c, human: i === 0 })), active: 0 } as LeagueSave, id = me.clubs[0]!.id, name = (x: string) => pool.byId.get(x.split("@")[0]!)?.name ?? x;
    const mark = markOf(me);
    expect(missed(me, null, mark, name)).toBeNull();
    const r = simulate(me, pool, data, 5), x = missed(r.save, null, mark, name)!;
    const games = r.save.season!.games.slice(mark.g).filter((g) => g.home === id || g.away === id);
    expect(x.games).toHaveLength(games.length);
    expect(x.w + x.l).toBe(games.length);
    expect(x.w).toBe(games.filter((g) => (g.home === id) === g.homeRuns > g.awayRuns).length);
    expect(x.games.map((g) => g.key)).toEqual(r.games.filter((g) => g.summary.home === id || g.summary.away === id).map((g) => g.key));
    const row = r.save.season!.standings.find((s) => s.club === id)!;
    expect(x.stand).toContain(`${row.w}-${row.l} now, `);
    // Offline there are no friends to compare with; the star is one of the club's own.
    expect(x.friends).toEqual([]);
    const star = starOf(r.games, id)!;
    expect(Object.keys(r.save.season!.standings).length && (r.save.season!.bat[star.id] ?? r.save.season!.pit[star.id])).toBeTruthy();
    expect(star.id.endsWith(`@${id}`)).toBe(true);
    // Looked at again: nothing new. A mark from last season starts at Opening Day.
    expect(missed(r.save, null, markOf(r.save), name)).toBeNull();
    expect(missed(r.save, null, { n: 1, g: 0, p: 0 }, name)!.games.length).toBeGreaterThan(x.games.length);
    // The playoffs speak of the series.
    const end = simulate(r.save, pool, data, 999).save, p0 = markOf(end), post = simPostAll(end, pool, data).save;
    // The season over: where each club finished, and who's next for the ones still in it (D-200).
    end.clubs.forEach((_c, k) => {
      const seen = missed({ ...end, active: k, clubs: end.clubs.map((c, j) => ({ ...c, human: j === k })) }, null, mark, name)!, seed = end.post!.seeds.indexOf(k) + 1;
      expect(seen.stand).toMatch(seed ? new RegExp(`^\\d+-\\d+, the No\\. ${seed} seed\\. The (Semifinal|Championship Series) is next: the .+, first to \\d\\.$`) : /^Finished \d+-\d+, .*\d+(\.5)? back/);
    });
    for (let i = 0; i < 2; i++) {
      const club = post.clubs.findIndex((c, k) => post.post!.series.some((z) => z.a === k || z.b === k) && (i === 0) === (k === post.post!.champion));
      const seen = missed({ ...post, active: club, clubs: post.clubs.map((c, k) => ({ ...c, human: k === club })) }, null, p0, name)!;
      expect(seen.stand).toMatch(i === 0 ? /^Champions! They beat the / : /^Out of the playoffs: the /);
    }
  });

  it("fair trades between two friends built to the cap are nearly always possible (D-191)", () => {
    const { save, pool } = setup();
    let tried = 0, legal = 0, settled = 0;
    // The first club with each of the others in turn, both run by people.
    for (let other = 1; other < save.clubs.length; other++) {
    const s: LeagueSave = { ...save, clubs: save.clubs.map((c, i) => (i === other ? { ...c, human: true, manager: "Friend" } : c)) };
    const [a, b] = [s.clubs[0]!, s.clubs[other]!];
    let done3 = 0;
    for (const x of clubCards(a, pool)) for (const y of clubCards(b, pool)) {
      if ((x.pos === "P") !== (y.pos === "P") || Math.abs(x.salary - y.salary) > 3 || Math.max(x.salary, y.salary) < 3) continue;
      const t = { from: a.id, to: b.id, give: [x.id], get: [y.id] }, cash = evenCash(s, pool, t);
      tried++;
      if (tradeProblem(s, pool, { ...t, cash })) continue;
      legal++;
      // Both clubs end under the cap, and a cent less wouldn't have done it.
      const r = propose(s, pool, { ...t, cash }) as { save: LeagueSave; tx: { id: string } };
      if (++done3 > 2) continue;
      settled++;
      const done = answer(r.save, pool, r.tx.id, true) as { save: LeagueSave };
      const after = settle({ ...done.save, tx: done.save.tx!.map((q) => (q.id === r.tx.id && q.kind === "trade" && q.status === "review" ? { ...q, status: "accepted" as const } : q)) }, pool);
      for (const c of [after.clubs[0]!, after.clubs[other]!]) expect(books(after.settings, c, clubCards(c, pool)).room).toBeGreaterThanOrEqual(-1e-6);
      if (cash) expect(tradeProblem(s, pool, { ...t, cash: cash - Math.sign(cash) * 0.02 })).toMatch(/cap/i);
    }
    }
    expect(settled).toBeGreaterThan(5);
    expect(tried).toBeGreaterThan(40);
    expect(legal / tried).toBeGreaterThan(0.7);
  });

  it("room is made for a newcomer by moving someone who can play elsewhere, and says so when nobody can (D-191)", () => {
    const { save, pool } = setup();
    const club = save.clubs[0]!, spots = slotsFor(save.settings, club);
    const at = (id: string) => pool.byId.get(club.slots[id]!)!;
    // A regular leaves and a hitter who can't play his position comes: somebody else covers it, or it is refused by name.
    let covered = 0, refused = 0;
    const mine = clubCards(club, pool), others = clubCards(save.clubs[1]!, pool).filter((c) => c.pos !== "P" && !mine.some((m) => m.person === c.person));
    for (const sl of spots.filter((x) => x.group === "lineup" && x.pos !== "DH")) for (const c of others) {
      if (fits(c, sl)) continue;
      const r = reslot(save, club, pool, [club.slots[sl.id]!], [c]);
      if ("error" in r) { refused++; expect(r.error).toMatch(/would have nobody to (play|hit)|have no room for/); continue; }
      covered++;
      // Everyone but the man who left is still there, in a spot he can play.
      expect(new Set(Object.values(r.slots))).toEqual(new Set([...Object.values(club.slots).filter((id) => id !== at(sl.id).id), c.id]));
      for (const x of spots) expect(fits(pool.byId.get(r.slots[x.id]!)!, x), x.id).toBe(true);
    }
    expect(covered).toBeGreaterThan(0);
    expect(covered + refused).toBeGreaterThan(20);
    // Two for one: no spot for the second.
    const two = reslot(save, club, pool, [club.slots[spots[0]!.id]!], others.slice(0, 2));
    if ("error" in two) expect(two.error).toMatch(/no room|nobody to/);
  });

  it("in season the real playing-time minimums ease to 90%, and a shortfall a club already had only stops trades that make it worse (D-191)", () => {
    const { save, pool } = setup();
    const need = (s: LeagueSave) => legality(s, 0, pool).find((x) => x.key === "pa")!;
    const min = save.settings.roster.minRealPa;
    expect(need({ ...save, phase: "build" }).label).toContain(`/ ${min.toLocaleString("en-US")}`);
    expect(need(save).label).toContain(`/ ${Math.round(min * 0.9).toLocaleString("en-US")}`);
    // Set the bar above what both clubs carry: every trade starts from a shortfall.
    const high: LeagueSave = { ...save, settings: setPath(save.settings, "roster.minRealPa", 9000), clubs: save.clubs.map((c, i) => (i === 1 ? { ...c, manager: "Friend" } : c)) };
    expect(need(high).ok).toBe(false);
    const swaps = (kind: "bats" | "arms") => {
      const on = (i: number) => clubCards(high.clubs[i]!, pool).filter((c) => (c.pos === "P") === (kind === "arms"));
      return on(0).flatMap((x) => on(1).map((y) => { const t = { from: high.clubs[0]!.id, to: high.clubs[1]!.id, give: [x.id], get: [y.id] }; return tradeProblem(high, pool, { ...t, cash: evenCash(high, pool, t) }); }));
    };
    // What one club gains in real playing time the other loses, so its shortfall grows and the trade is refused for that.
    expect(swaps("bats").some((why) => why && /Real PA/.test(why))).toBe(true);
    // Pitchers don't touch the hitters' shortfall: nobody is refused for a problem the trade has nothing to do with.
    expect(swaps("arms").some((why) => why && /Real PA/.test(why))).toBe(false);
    expect(swaps("arms").some((why) => !why)).toBe(true);
  });

  it("an offer nobody answered is off once the trade deadline has passed (D-191)", () => {
    const { save, pool } = setup();
    const s: LeagueSave = { ...save, clubs: save.clubs.map((c, i) => (i === 1 ? { ...c, manager: "Friend" } : c)) };
    const [x, y] = [0, 1].map((i) => clubCards(s.clubs[i]!, pool).find((c) => c.pos === "P")!);
    const open = { ...s, tx: [{ id: "o", kind: "trade" as const, at: 1, day: 3, from: s.clubs[0]!.id, to: s.clubs[1]!.id, give: [x!.id], get: [y!.id], cash: 0, status: "offered" as const, rev: 1, objections: [] }] };
    expect(settle(open, pool).tx![0]).toMatchObject({ status: "offered" });
    const late = open.season!.schedule.findIndex((g) => g.day > deadlineDay(open));
    const after = settle({ ...open, season: { ...open.season!, next: late } }, pool).tx![0]!;
    expect(after).toMatchObject({ status: "failed", note: "Nobody answered before the trade deadline." });
  });

  it("the deadline is a day with games on it, so playing up to it leaves one more day to trade (D-205)", () => {
    const { save } = setup(), all = save.season!.schedule, raw = Math.floor(save.settings.moves.tradeDeadline * all.at(-1)!.day);
    // The day the setting falls on is a day off in this schedule.
    const off: LeagueSave = { ...save, season: { ...save.season!, schedule: all.filter((g) => g.day !== raw) } }, dl = deadlineDay(off), at = (next: number): LeagueSave => ({ ...off, season: { ...off.season!, next } });
    expect(dl).toBeLessThan(raw);
    expect(off.season!.schedule.some((g) => g.day === dl)).toBe(true);
    const there = at(off.season!.schedule.findIndex((g) => g.day >= dl)), past = at(off.season!.schedule.findIndex((g) => g.day > dl));
    expect([tradeWindow(there).open, tradeDays(there)]).toEqual([true, 1]);
    expect([tradeWindow(past).open, tradeDays(past)]).toEqual([false, 0]);
  });

  it("an offer to a friend waits for their answer; two copies that meet keep the trade and carry it out once", () => {
    const { save, pool } = setup();
    // Club 1 belongs to a friend in this test.
    const base: LeagueSave = { ...save, clubs: save.clubs.map((c, i) => (i === 1 ? { ...c, manager: "Friend" } : c)) };
    const a = base.clubs[0]!, b = base.clubs[1]!;
    const pa = Object.values(a.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos === "P");
    const pb = Object.values(b.slots).map((id) => pool.byId.get(id)!).filter((c) => c.pos === "P");
    let offered: LeagueSave | null = null, id = "";
    for (const x of pa) {
      for (const y of pb) {
        const r = propose(base, pool, { from: a.id, to: b.id, give: [x.id], get: [y.id], cash: 0 });
        if ("tx" in r && r.tx.status === "offered") { offered = r.save; id = r.tx.id; break; }
      }
      if (offered) break;
    }
    expect(offered).not.toBeNull();
    // The friend accepts on their copy; meanwhile the league played a day on the commissioner's copy.
    const friend = answer(offered!, pool, id, true) as { save: LeagueSave };
    const commish = simulate(offered!, pool, data, 1).save;
    const merged = settle(mergeLeague(commish, friend.save, "me"), pool);
    const t = merged.tx!.find((x) => x.id === id)!;
    expect(t.kind === "trade" && t.status).toBe("accepted");
    expect(merged.done).toContain(id);
    expect(merged.season!.next).toBe(commish.season!.next);
    const traded = (t as { give: string[] }).give[0]!;
    expect(Object.values(merged.clubs[1]!.slots)).toContain(traded);
    expect(JSON.stringify(settle(merged, pool).clubs)).toBe(JSON.stringify(merged.clubs));
  });

  it("online: a signing and a new rotation made while someone else plays a day both hold (D-191)", () => {
    const { save, pool } = setup();
    const online: LeagueSave = { ...save, online: { id: save.id, code: "ABC234", owner: "ann", version: 7 }, clubs: save.clubs.map((c, i) => (i === 0 ? { ...c, uid: "ann" } : i === 1 ? { ...c, uid: "bo" } : c)) };
    const bo = online.clubs[1]!, sl = slotsFor(online.settings, bo);
    // Bo lets a bench bat go, signs another, and swaps his first two starters.
    const spot = sl.find((x) => x.group === "bench" && pool.byId.get(bo.slots[x.id]!)?.pos !== "P")!;
    const gone = release(online, pool, bo.id, bo.slots[spot.id]!) as { save: LeagueSave };
    const fa = freeAgents(gone.save, pool, bo.id).filter((c) => c.pos !== "P" && c.salary <= 1 && c.pa && c.pa > 300)[0]!;
    const signed = sign(gone.save, pool, bo.id, fa.id, spot.id) as { save: LeagueSave };
    const [one, two] = sl.filter((x) => x.group === "rotation");
    const bos = applyDepth(swapSlots(signed.save, 1, one!.id, two!.id), 1, pool);
    // Meanwhile Ann's device plays a day and the server has it.
    const anns = simulate(online, pool, data, 1).save;
    const server: LeagueSave = { ...anns, online: { ...online.online!, version: 8 } };
    const edits = editsOf(online, bos);
    const m = reconcile(mergeLeague(bos, server, "bo", edits), bos, "bo", edits, pool);
    expect(m.season!.next).toBe(server.season!.next);
    expect(m.clubs[1]!.slots).toEqual(bos.clubs[1]!.slots);
    expect(Object.values(m.clubs[1]!.slots)).toContain(fa.id);
    expect(m.season!.depth[1]).toEqual(bos.season!.depth[1]);
    expect(m.clubs[0]!.slots).toEqual(server.clubs[0]!.slots);
    // Ann takes it in and carries out the same moves: both devices hold the same clubs.
    const back = { ...m, online: { ...m.online!, version: 9 } };
    const atAnn = reconcile(mergeLeague(server, back, "ann", []), server, "ann", [], pool);
    expect(atAnn.clubs.map((c) => c.slots)).toEqual(m.clubs.map((c) => c.slots));
    expect(atAnn.season!.depth).toEqual(m.season!.depth);
  });

  it("online: two friends sign the same free agent (D-194): the server's comes first, the other keeps the player he'd have dropped and is told", () => {
    const { save, pool } = setup((s) => setPath(setPath(s, "pool.duplicates", "perLeague"), "moves.movesPerWeek", 0));
    const online: LeagueSave = { ...save, online: { id: save.id, code: "ABC234", owner: "ann", version: 7 }, clubs: save.clubs.map((c, i) => (i === 0 ? { ...c, uid: "ann" } : i === 1 ? { ...c, uid: "bo" } : c)) };
    const pen = (i: number) => slotsFor(online.settings, online.clubs[i]!).filter((x) => x.group === "bullpen").map((x) => online.clubs[i]!.slots[x.id]!).sort((a, b) => pool.byId.get(b)!.salary - pool.byId.get(a)!.salary)[0]!;
    const [annsMan, bosMan] = [pen(0), pen(1)], room = Math.min(pool.byId.get(annsMan)!.salary, pool.byId.get(bosMan)!.salary);
    const prize = freeAgents(online, pool, online.clubs[0]!.id).find((c) => c.pos === "P" && c.salary <= room && slotsFor(online.settings, online.clubs[0]!).filter((x) => x.group === "bullpen").every((x) => fits(c, x)))!;
    const anns = (addDrop(online, pool, online.clubs[0]!.id, prize.id, annsMan) as { save: LeagueSave }).save;
    const bos = (addDrop(online, pool, online.clubs[1]!.id, prize.id, bosMan) as { save: LeagueSave }).save;
    const has = (s: LeagueSave, i: number, id: string) => Object.values(s.clubs[i]!.slots).includes(id);
    expect([has(anns, 0, prize.id), has(bos, 1, prize.id)]).toEqual([true, true]);
    // Ann's reached the server first. Bo's phone takes it in with his own still unsent.
    const server: LeagueSave = { ...anns, online: { ...online.online!, version: 8 } }, edits = editsOf(online, bos);
    const m = reconcile(mergeLeague(bos, server, "bo", edits), bos, "bo", edits, pool);
    expect([has(m, 0, prize.id), has(m, 1, prize.id), has(m, 1, bosMan), has(m, 0, annsMan)]).toEqual([true, false, true, false]);
    expect(onWaivers(m).map((w) => w.card)).toEqual([annsMan]);
    expect(m.tx!.filter((t) => t.kind === "release").map((t) => t.kind === "release" && t.card)).toEqual([annsMan]);
    expect(arrivals(bos, m, "bo")).toEqual([`A signing of yours didn't go through. ${prize.name} plays for the ${online.clubs[0]!.name}.`]);
    // Ann takes in what Bo's phone sent: the same clubs, and nothing to tell her.
    const back = { ...m, online: { ...m.online!, version: 9 } }, atAnn = reconcile(mergeLeague(server, back, "ann", []), server, "ann", [], pool);
    expect(atAnn.clubs.map((c) => c.slots)).toEqual(m.clubs.map((c) => c.slots));
    expect(arrivals(server, atAnn, "ann")).toEqual([]);
    // Told once: the next copy says nothing new.
    expect(arrivals(m, back, "bo")).toEqual([]);
  });

  it("online: waiver claims from two devices are settled once, the same way for both (D-194)", () => {
    const { save, pool } = setup((s) => setPath(setPath(s, "pool.duplicates", "perLeague"), "moves.movesPerWeek", 0));
    const online: LeagueSave = { ...save, online: { id: save.id, code: "ABC234", owner: "ann", version: 7 }, clubs: save.clubs.map((c, i) => (i === 0 ? { ...c, uid: "ann" } : i === 1 ? { ...c, uid: "bo" } : c)) };
    const pen = (s: LeagueSave, i: number) => slotsFor(s.settings, s.clubs[i]!).filter((x) => x.group === "bullpen").map((x) => ({ slot: x.id, card: pool.byId.get(s.clubs[i]!.slots[x.id]!)! })).sort((a, b) => a.card.salary - b.card.salary);
    const third = online.clubs[2]!, prize = pen(online, 2)[0]!;
    const start = (release(online, pool, third.id, prize.card.id) as { save: LeagueSave }).save;
    const out = [0, 1].map((i) => pen(start, i).at(-1)!);
    const [anns, bos] = [0, 1].map((i) => (claim(start, pool, start.clubs[i]!.id, prize.card.id, out[i]!.slot, out[i]!.card.id) as { save: LeagueSave }).save);
    // Ann's phone has both claims and plays three days; Bo's plays them too, before he hears from her.
    const both = (mine: LeagueSave, other: LeagueSave, uid: string) => { const e = editsOf(start, mine); return reconcile(mergeLeague(mine, { ...other, online: { ...online.online!, version: 8 } }, uid, e), mine, uid, e, pool); };
    const atAnn = simulate(both(anns!, bos!, "ann"), pool, data, 3).save, atBo = simulate(both(bos!, anns!, "bo"), pool, data, 3).save;
    expect(atAnn.clubs.map((c) => c.slots)).toEqual(atBo.clubs.map((c) => c.slots));
    expect(atAnn.tx!.filter((t) => t.kind === "claim").map((t) => "status" in t && t.status).sort()).toEqual(["lost", "won"]);
    // Bo's copy meets the server's, played on his phone alone and further along: his claim is carried out there, both halves of it.
    const ahead = simulate(start, pool, data, 3).save, server: LeagueSave = { ...ahead, online: { ...online.online!, version: 9 } }, e = editsOf(start, bos!);
    const late = reconcile(mergeLeague(bos!, server, "bo", e), bos!, "bo", e, pool);
    expect(late.season!.next).toBe(server.season!.next);
    expect(Object.values(late.clubs[1]!.slots)).toContain(prize.card.id);
    expect(Object.values(late.clubs[1]!.slots)).not.toContain(out[1]!.card.id);
  });

  it("online: a phone that last looked in season 1 doesn't make its moves again in season 2 (D-194)", () => {
    const { save, pool } = setup((s) => setPath(s, "moves.movesPerWeek", 0));
    const online: LeagueSave = { ...save, online: { id: save.id, code: "ABC234", owner: "ann", version: 7 }, clubs: save.clubs.map((c, i) => (i === 0 ? { ...c, uid: "ann" } : i === 1 ? { ...c, uid: "bo" } : c)) };
    const ann = online.clubs[0]!, pen = slotsFor(online.settings, ann).filter((x) => x.group === "bullpen");
    const old = pen.map((x) => pool.byId.get(ann.slots[x.id]!)!).sort((a, b) => b.salary - a.salary)[0]!;
    const fresh = freeAgents(online, pool, ann.id).find((c) => c.pos === "P" && c.salary <= old.salary && pen.every((x) => fits(c, x)))!;
    // Season 1: Ann swaps a reliever, and it's played to the end.
    const swapped = (addDrop(online, pool, ann.id, fresh.id, old.id) as { save: LeagueSave }).save;
    expect(Object.values(swapped.clubs[0]!.slots)).not.toContain(old.id);
    const over = simPostAll(simulate(swapped, pool, data, 200).save, pool, data).save;
    expect(over.phase).toBe("done");
    // Season 2: she builds with the first one again. The log starts empty.
    const s2 = nextSeason(over, pool, { rebuildCpu: false });
    expect([s2.tx, s2.done]).toEqual([undefined, undefined]);
    const on = startSeason({ ...s2, clubs: s2.clubs.map((c, i) => (i === 0 ? { ...c, slots: ann.slots } : c)) }, pool, data);
    const server: LeagueSave = { ...on, online: { ...online.online!, version: 30 } };
    // Bo's phone last looked when season 1 was on, with nothing unsent, with something, or not knowing.
    for (const mine of [over, swapped, { ...s2, tx: over.tx, done: over.done }]) for (const edits of [[], ["@", "@settings", "@clock"], ["*"]]) {
      const m = reconcile(mergeLeague(mine, server, "bo", edits), mine, "bo", edits, pool);
      expect(m.tx).toEqual([]);
      expect(m.clubs.map((c) => c.slots)).toEqual(server.clubs.map((c) => c.slots));
      expect(m.clock).toEqual(server.clock);
      expect(m.settings).toBe(server.settings);
    }
  });

  it("injuries on: players get hurt and it makes the news; the season still finishes", () => {
    const { save, pool } = setup((s) => setPath(s, "rules.injuries", true));
    const done = simulate(save, pool, data, Infinity).save;
    expect(done.phase).toBe("post");
    expect((done.season!.injuries ?? []).length).toBeGreaterThan(0);
    expect(done.news.some((n) => / out | day to day/.test(n.text))).toBe(true);
  });

  it("the seven-game series: two clubs, straight to a best-of-seven, a champion", () => {
    let settings = fromPreset("series", "Series Night");
    const pool = leaguePool(data.season, settings, environment(settings, data.envs), data.teams, data.spread);
    let save = newLeague({ settings, presetId: "series", people: [{ manager: "Me", club: "Harbor City Lamplighters" }], data, seed: "s7" });
    expect(save.clubs).toHaveLength(2);
    save = cpuBuild({ ...save, clubs: save.clubs.map((c) => ({ ...c, human: false })) }, pool, data.teams);
    expect(save.clubs.map((c) => Object.keys(c.slots).length), String(pool.cards.length)).toEqual([26, 26]);
    save = startSeason(save, pool, data);
    expect(save.phase).toBe("post");
    expect(save.post!.series).toHaveLength(1);
    expect(save.post!.series[0]!.bestOf).toBe(7);
    save = simPostAll(save, pool, data).save;
    expect(save.phase).toBe("done");
    const x = save.post!.series[0]!;
    expect(Math.max(x.winsA, x.winsB)).toBe(4);
    settings = save.settings;
    expect(settings.season.games).toBe(0);
  });
});
