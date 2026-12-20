import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath, type LeagueSettings } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { cpuBuild, newLeague, simPostAll, simulate, startSeason } from "../src/game/league.js";
import { addDrop, answer, cpuView, freeAgents, propose, release, settle, sign, suggestDeal, tradeProblem } from "../src/game/moves.js";
import { clubCards, environment, fits, isLegal, leaguePool, slotsFor } from "../src/game/rules.js";
import { books } from "../src/game/money.js";
import { mergeLeague } from "../src/online/merge.js";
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
