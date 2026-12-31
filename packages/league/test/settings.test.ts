import { describe, expect, it } from "vitest";
import { applyFix, bracketFor, change, changedFrom, consequences, DEFAULTS, FIELD_BY_PATH, FIELDS, forNewLeague, fromPreset, isRealClubName, lengthLine, type LeagueSettings, isValid, leaves, paceLine, PRESETS, say, scoutSees, SCOUTING, seasonDays, setPath, SECTIONS, shown, spreadHours, validate } from "../src/index.js";

describe("settings schema", () => {
  it("every setting has a field with help text, and every field is a setting", () => {
    const paths = leaves(DEFAULTS).map(([p]) => p);
    for (const p of paths) expect(FIELD_BY_PATH.get(p), p).toBeDefined();
    for (const f of FIELDS) {
      expect(paths, f.path).toContain(f.path);
      expect(f.help.length, f.path).toBeGreaterThan(15);
    }
    for (const s of SECTIONS) expect(FIELDS.some((f) => f.path.startsWith(`${s.key}.`))).toBe(true);
  });

  it("every preset is valid once named", () => {
    for (const p of PRESETS) {
      const s = fromPreset(p.id, "Sunday Sandlot League");
      const errors = validate(s).filter((i) => i.level === "error");
      expect(errors, `${p.id}: ${errors.map((e) => e.message).join("; ")}`).toEqual([]);
    }
  });

  it("the Standard preset mirrors the familiar open-league format", () => {
    const s = fromPreset("standard", "x");
    expect(s.pool.mode).toBe("season");
    // MLB's rule since 2022: 26 players, at most 13 pitchers (D-100).
    expect(s.roster.active).toBe(26);
    expect([s.roster.minPositionPlayers, s.roster.minPitchers, s.roster.maxPitchers]).toEqual([13, 6, 13]);
    expect(s.rules.dh).toBe(true);
    // Real stats only: no grades or projected value in the draft room (D-100).
    expect(s.draft.scouting).toBe("stats");
    expect(s.season.advance).toBe("scheduled");
    expect([s.roster.minRealPa, s.roster.minRealIp]).toEqual([4800, 1200]);
    expect([s.pool.minSeasonAb, s.pool.minSeasonIp]).toEqual([50, 25]);
    expect(changedFrom(s, "standard")).toEqual([]);
  });

  it("Standard: no draft clock, no deadline, and rivals may share a player (D-096)", () => {
    const s = fromPreset("standard", "x");
    expect(s.pool.duplicates).toBe("perClub");
    const text = consequences(s).join(" ");
    expect(text).toContain("until the season starts");
    expect(text).toContain("can't carry him twice");
    // One-club-per-player is a league option, and Peak uses it.
    const peak = fromPreset("peak", "x");
    expect(peak.pool.duplicates).toBe("perLeague");
    expect(consequences(peak).join(" ")).toContain("first come, first served; CPU clubs pick after the people");
  });

  it("an old league's settings that never did anything are left behind, not carried or counted (D-200)", () => {
    const now = fromPreset("standard", "Old Timers");
    const old = {
      ...now, basics: { ...now.basics, humanSeats: 12, visibility: "private", autoApprove: true, divisionsBy: undefined }, draft: { ...now.draft, type: "snake", pickClock: 60 },
      rules: { ...now.rules, chaos: 1.5, eraBlend: 0.8, threeBatterMin: undefined, platoon: false }, playoffs: { ...now.playoffs, tiebreak: "runDiff" },
      real: { ...now.real, more: ["BOS"] }, social: { ...now.social, awards: false }, activity: { autopilotAfterDays: 3 },
    } as unknown as LeagueSettings;
    // Only what still exists and differs is a change.
    expect(changedFrom(old, "standard").map(([p]) => p).sort()).toEqual(["basics.visibility", "playoffs.tiebreak", "rules.platoon"]);
    const like = forNewLeague(old);
    expect(leaves(like).map(([p]) => p).sort()).toEqual([...leaves(DEFAULTS).map(([p]) => p), "real.more"].sort());
    expect([like.basics.visibility, like.playoffs.tiebreak, like.rules.platoon, like.rules.threeBatterMin, like.basics.divisionsBy]).toEqual(["link", "runDiff", false, false, "order"]);
    expect(validate(like).filter((i) => i.level === "error")).toEqual([]);
    expect(forNewLeague(now)).toEqual(now);
  });

  it("pool depth only binds when each player goes to one club", () => {
    let s = fromPreset("standard", "x");
    s = setPath(s, "basics.teams", 32);
    s = setPath(s, "pool.minCareerGames", 2900);
    expect(validate(s).some((i) => i.path === "pool.minCareerGames" && i.level === "error")).toBe(false);
    s = setPath(s, "pool.duplicates", "perLeague");
    expect(validate(s).some((i) => i.path === "pool.minCareerGames" && i.level === "error")).toBe(true);
  });

  it("Standard is the default league and the first preset; every preset is valid", () => {
    expect(PRESETS[0]!.id).toBe("standard");
    expect(changedFrom(DEFAULTS, "standard")).toEqual([]);
    for (const p of PRESETS) {
      const bad = validate(fromPreset(p.id, "Harbor Lights")).filter((i) => i.level !== "info");
      expect(bad, p.id).toEqual([]);
    }
    const peak = fromPreset("peak", "x");
    expect([peak.pool.mode, peak.roster.minRealPa]).toEqual(["prime", 0]);
  });

  it("problems come with fixes that make them go away", () => {
    let s = fromPreset("peak", "Test");
    s = setPath(s, "playoffs.teams", 6);
    s = setPath(s, "playoffs.byes", 1);
    s = setPath(s, "roster.maxPitchers", 5);
    s = setPath(s, "season.simHours", [9]);
    const issues = validate(s).filter((i) => i.fix);
    expect(issues.length).toBeGreaterThanOrEqual(3);
    for (const i of issues) s = applyFix(s, i.fix!);
    expect(isValid(s), JSON.stringify(validate(s).filter((i) => i.level === "error"))).toBe(true);
  });

  it("a fix always fixes: more players than the biggest roster holds, and a pool too small for one club per player (D-199)", () => {
    // 30 hitters and 13 pitchers need 43 spots and a roster stops at 40: a bigger roster can't be the answer.
    let s = setPath(setPath(fromPreset("standard", "Test"), "roster.minPositionPlayers", 30), "roster.minPitchers", 13);
    s = applyFix(s, validate(s).find((i) => i.path === "roster.active")!.fix!);
    expect(validate(s).filter((i) => i.level === "error")).toEqual([]);
    expect(s.roster.active).toBe(40);
    for (const preset of ["peak", "dynasty"]) {
      let t = setPath(fromPreset(preset, "Test"), "pool.yearTo", 1871);
      t = setPath(setPath(t, "pool.minCareerGames", 0), "basics.teams", 32);
      const issue = validate(t).find((i) => i.path === "pool.minCareerGames" && i.level === "error");
      expect(issue, preset).toBeTruthy();
      t = applyFix(t, issue!.fix!);
      expect(validate(t).filter((i) => i.level === "error"), preset).toEqual([]);
    }
  });

  it("playing-time cap: the minimums must cover a season, and the fix makes them", () => {
    let s = fromPreset("standard", "Test");
    expect(s.season.usageCap).toBe(1.25);
    s = setPath(s, "season.usageCap", 1.0);
    const issue = validate(s).find((i) => i.path === "roster.minRealPa" && i.level === "warning");
    expect(issue?.message).toMatch(/runs out of rested hitters/);
    s = applyFix(s, issue!.fix!);
    expect(s.season.usageCap).toBeGreaterThan(1.1);
    expect(validate(s).filter((i) => i.path.startsWith("roster.minReal"))).toEqual([]);
    // No cap, no warning.
    expect(validate(setPath(s, "season.usageCap", 0)).filter((i) => i.path.startsWith("roster.minReal"))).toEqual([]);
  });

  it("brackets: the clubs that get in decide the byes and the rounds, and the final keeps its length", () => {
    expect(bracketFor(6, [3, 5, 7])).toEqual({ byes: 2, rounds: [3, 5, 7] });
    expect(bracketFor(4, [3, 5, 7])).toEqual({ byes: 0, rounds: [5, 7] });
    expect(bracketFor(12, [5, 7])).toEqual({ byes: 4, rounds: [3, 3, 5, 7] });
    expect(bracketFor(8, [7, 7])).toEqual({ byes: 0, rounds: [5, 7, 7] });
    expect(bracketFor(2, [])).toEqual({ byes: 0, rounds: [7] });
    // Every number of clubs the setting offers leaves a clean bracket after the first round.
    for (let n = 2; n <= 16; n++) {
      const b = bracketFor(n, [5, 7]), after = b.byes + (n - b.byes) / 2;
      expect([Number.isInteger(after), Math.log2(after) % 1, 2 ** (b.rounds.length - 1)], `${n}`).toEqual([true, 0, after]);
    }
  });

  it("an oversized league in a small pool is caught", () => {
    let s = fromPreset("peak", "Big");
    s = setPath(s, "basics.teams", 32);
    s = setPath(s, "pool.minCareerGames", 2500);
    const e = validate(s).find((i) => i.path === "pool.minCareerGames" && i.level === "error");
    expect(e?.fix?.set).toEqual([["pool.minCareerGames", 0]]);
  });

  it("refuses real club and league names", () => {
    for (const n of ["Boston Red Sox", "the Yankees", "Homestead Grays", "Major League Baseball", "Kansas City Monarchs"]) expect(isRealClubName(n), n).toBe(true);
    for (const n of ["Harbor City Lamplighters", "Stars", "Sunday Sandlot League", "Red Socks Knitting Club"]) expect(isRealClubName(n), n).toBe(false);
    expect(validate(fromPreset("peak", "National League")).some((i) => i.path === "basics.name")).toBe(true);
  });

  it("consequences read as plain English", () => {
    const text = consequences(fromPreset("peak", "x")).join("\n");
    expect(text).toMatch(/12 clubs/);
    expect(text).toMatch(/\$200M cap/);
    expect(text).toMatch(/The league plays 3 days of games every day by itself. 162 games take about 8 weeks, and the playoffs up to 5 days more\./);
    expect(text).toMatch(/best of 3, then best of 5/);
    // A real club's league has no draft, no cap and no pool, so none of them is mentioned.
    const real = consequences({ ...fromPreset("manager", "x"), real: { mode: "manage", year: 1927, lg: "AL", team: "" } }).join("\n");
    expect(real).toMatch(/^Every club is a real club of the 1927 AL with the players it really had\. You run one of them\./);
    expect(real).not.toMatch(/cap is|draft clock|player-seasons/);
  });
});

describe("MLB roster rules (D-100)", () => {
  it("flags a pitcher limit below the minimum or the rotation, with fixes", () => {
    const s = setPath(fromPreset("standard", "x"), "roster.maxPitchers", 5);
    const issues = validate(s).filter((i) => i.path === "roster.maxPitchers" && i.level === "error");
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((i) => i.fix)).toBe(true);
  });
  it("explains scouting, the pitcher limit, DH and a manual season", () => {
    let s = fromPreset("standard", "x");
    s = setPath(setPath(s, "rules.dh", false), "season.advance", "manual");
    const text = consequences(s).join(" ");
    expect(text).toContain("Managers see real season lines and league-adjusted stats like OPS+, ERA+ and FIP. Grades and projections stay hidden.");
    expect(text).toContain("At most 13 of the 26 are pitchers.");
    expect(text).toContain("with no designated hitter: pitchers bat");
    expect(text).toContain("when the commissioner presses play");
  });
});

describe("the scouting ladder (D-129)", () => {
  it("each level sees everything below it and nothing above", () => {
    expect(SCOUTING.map((x) => x.value)).toEqual(["box", "stats", "grades", "full"]);
    expect(scoutSees("box", "stats")).toBe(false);
    expect(scoutSees("stats", "stats")).toBe(true);
    expect(scoutSees("stats", "grades")).toBe(false);
    expect(scoutSees("full", "box")).toBe(true);
    const f = FIELDS.find((x) => x.path === "draft.scouting")!;
    expect(f.choices!.map((c) => c.value)).toEqual(SCOUTING.map((x) => x.value));
  });
});

describe("multi-club managers and the series mode (D-112)", () => {
  it("one person runs one club and can't trade with themselves, by default", () => {
    const s = fromPreset("standard", "x");
    expect(s.basics.multiClub).toBe(false);
    expect(s.moves.selfTrades).toBe(false);
    for (const p of PRESETS) expect(fromPreset(p.id, "x").basics.multiClub, p.id).toBe(false);
  });

  it("self-trades are offered only where one person may run several clubs, and the summary says so", () => {
    const s = setPath(fromPreset("standard", "x"), "moves.selfTrades", true), field = FIELD_BY_PATH.get("moves.selfTrades")!;
    expect(shown(field, s)).toBe(false);
    const both = setPath(s, "basics.multiClub", true);
    expect(shown(field, both)).toBe(true);
    expect(consequences(both).join(" ")).toContain("trade between their own clubs");
    expect(consequences(setPath(fromPreset("standard", "x"), "basics.multiClub", true)).join(" ")).toContain("can't trade with each other");
  });

  it("the seven-game series: two clubs, no regular season, one best-of-7", () => {
    const s = fromPreset("series", "x");
    expect([s.basics.teams, s.season.games, s.playoffs.teams, s.playoffs.rounds]).toEqual([2, 0, 2, [7]]);
    expect(isValid(s)).toBe(true);
    expect(validate(s).filter((i) => i.level === "warning")).toEqual([]);
    expect(consequences(s).join(" ")).toContain("straight to the series");
    // No regular season needs a playoff; the fix sets one up.
    const bad = setPath(setPath(fromPreset("standard", "x"), "season.games", 0), "playoffs.teams", 0);
    const issue = validate(bad).find((i) => i.path === "season.games" && i.level === "error")!;
    expect(issue).toBeDefined();
    expect(validate(applyFix(bad, issue.fix!)).filter((i) => i.level === "error" && i.path.startsWith("playoffs"))).toEqual([]);
  });
});

describe("settings that follow each other (D-200)", () => {
  const std = fromPreset("standard", "x");
  const clean = (s: LeagueSettings) => validate(s).filter((i) => i.level === "error").map((i) => i.message);

  it("the pace sets the game times, and the game times set the pace", () => {
    const four = change(std, "season.simsPerDay", 4);
    expect(four.season.simHours).toEqual(spreadHours(4));
    const evening = change(change(four, "season.simHours", [20, 21, 20]), "season.simHours", [21]);
    expect([evening.season.simsPerDay, evening.season.simHours]).toEqual([1, [21]]);
    // Somebody has to play the games: the last time left stays.
    expect(change(evening, "season.simHours", [])).toEqual(evening);
  });

  it("the playoff clubs set the byes and the rounds", () => {
    for (let n = 0; n <= 16; n++) {
      const s = change({ ...std, basics: { ...std.basics, teams: 32 } }, "playoffs.teams", n);
      expect(clean(s).filter((m) => !m.startsWith("One playoff club")), `${n}`).toEqual([]);
    }
    expect(change(std, "playoffs.teams", 6).playoffs).toMatchObject({ byes: 2, rounds: [5, 7, 7] });
  });

  it("the season to play in: the league stays where it played that year, and gives way where it didn't (D-201)", () => {
    const at = (s: LeagueSettings) => [s.rules.environmentYear, s.rules.environmentLeague];
    let s = change(change(fromPreset("standard", "x"), "rules.environment", "season"), "rules.environmentYear", 1943);
    expect(at(s)).toEqual([1943, "AL"]);
    s = change(s, "rules.environmentLeague", "NN2");
    expect(at((s = change(s, "rules.environmentYear", 1946)))).toEqual([1946, "NN2"]);
    expect(at((s = change(s, "rules.environmentYear", 1955)))).toEqual([1955, "AL"]);
    expect(at(change(s, "rules.environmentYear", 1884))).toEqual([1884, "NL"]);
    expect(at(change(s, "rules.environmentYear", 1871))).toEqual([1871, "NA"]);
    // Shown only where a league picks its own world: a real league plays in its season's.
    const f = FIELD_BY_PATH.get("rules.environmentYear")!;
    expect([shown(f, s), shown(f, fromPreset("standard", "x")), shown(f, { ...s, real: { ...s.real, mode: "join" } })]).toEqual([true, false, false]);
    expect(shown(FIELD_BY_PATH.get("rules.environmentLeague")!, s)).toBe(false);
  });

  it("a league can shrink and grow again: divisions and playoff places follow, and choices made by hand stay", () => {
    let s = std;
    for (let n = 11; n >= 2; n--) { s = change(s, "basics.teams", n); expect(clean(s), `${n} clubs`).toEqual([]); }
    expect([s.basics.divisions, s.playoffs.teams, s.playoffs.rounds.length]).toEqual([0, 2, 1]);
    for (let n = 3; n <= 12; n++) { s = change(s, "basics.teams", n); expect(clean(s), `${n} clubs again`).toEqual([]); }
    expect(s).toEqual(std);
    for (let n = 13; n <= 32; n++) { s = change(s, "basics.teams", n); expect(clean(s), `${n} clubs`).toEqual([]); }
    const mine = change(change(std, "basics.divisions", 0), "playoffs.teams", 2);
    expect([change(mine, "basics.teams", 20).basics.divisions, change(mine, "basics.teams", 20).playoffs.teams]).toEqual([0, 2]);
  });

  it("a dynasty comes with everything it needs, and goes away without a trace", () => {
    const d = change(std, "dynasty.on", true);
    expect([d.dynasty.carry, d.dynasty.rookieRounds > 0, d.roster.reserve, d.pool.duplicates]).toEqual(["all", true, 8, "perLeague"]);
    expect(clean(d)).toEqual([]);
    const back = change(d, "dynasty.on", false);
    expect([back.roster.reserve, back.pool.duplicates, clean(back)]).toEqual([0, "perClub", []]);
    const made = change(setPath(d, "pool.mode", "prime"), "dynasty.world", "created");
    expect([made.pool.mode, made.dynasty.agingCards, clean(made)]).toEqual(["season", true, []]);
  });

  it("every setting can go to either end of its range, one at a time, and every problem it makes has a fix that works", () => {
    for (const p of PRESETS) {
      const base = fromPreset(p.id, "Test");
      for (const f of FIELDS) {
        if (!shown(f, base) || f.path.startsWith("real.")) continue;
        const values: unknown[] = f.kind === "bool" ? [true, false] : f.choices ? f.choices.map((c) => c.value) : f.min !== undefined && f.max !== undefined ? [f.min, f.max] : [];
        for (const v of values) {
          let s = change(base, f.path, v, base);
          for (let k = 0; k < 6 && clean(s).length; k++) {
            const e = validate(s).find((i) => i.level === "error" && i.fix);
            expect(e, `${p.id} ${f.path} = ${String(v)}: ${clean(s).join(" ")}`).toBeTruthy();
            s = applyFix(s, e!.fix!);
          }
          expect(clean(s), `${p.id} ${f.path} = ${String(v)}`).toEqual([]);
        }
      }
    }
  });
});

describe("what a setting comes to, in words (D-200)", () => {
  it("shares read as percent, money as dollars, choices by their name", () => {
    expect(say(FIELD_BY_PATH.get("season.usageCap")!, 1.25)).toBe("125%");
    expect(say(FIELD_BY_PATH.get("economy.cap")!, 200)).toBe("$200M");
    expect(say(FIELD_BY_PATH.get("draft.scouting")!, "grades")).toBe("Scout's grades");
  });

  it("the length of a season counts its days off", () => {
    const s = fromPreset("standard", "x");
    // 162 games are 170 game days: 57 real days at three a day, not 54.
    expect(seasonDays(s)).toEqual({ season: 57, playoffs: 5 });
    expect(paceLine(s)).toBe("162 games take about 8 weeks, and the playoffs up to 5 days more.");
    expect(paceLine(s, 1)).toBe("162 games take about 6 months, and the playoffs up to 2 weeks more.");
    expect(lengthLine(s)).toBe("About 9 weeks");
    expect(lengthLine(fromPreset("quick", "x"))).toBe("About 2 weeks");
    expect(lengthLine(fromPreset("dynasty", "x"))).toBe("About 9 weeks a season");
    expect(lengthLine(fromPreset("solo", "x"))).toBe("As fast as you like");
    expect(lengthLine(fromPreset("series", "x"))).toBe("One evening");
  });

  it("every setting shown says what it is, and what its own value comes to never breaks", () => {
    for (const p of PRESETS) {
      const s = fromPreset(p.id, "x");
      for (const f of FIELDS) if (f.now) expect(typeof (f.now(s) ?? ""), `${p.id} ${f.path}`).toBe("string");
    }
    // Every club a real one: no draft, so no pool, cap or park to set.
    const manager = fromPreset("manager", "x");
    for (const key of ["pool", "economy", "parks"]) expect(FIELDS.filter((f) => f.path.startsWith(`${key}.`) && shown(f, manager)).map((f) => f.path), key).toEqual([]);
  });
});
