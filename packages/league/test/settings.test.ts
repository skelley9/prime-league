import { describe, expect, it } from "vitest";
import { applyFix, bracketRounds, changedFrom, consequences, DEFAULTS, FIELD_BY_PATH, FIELDS, fromPreset, isRealClubName, isValid, leaves, PRESETS, scoutSees, SCOUTING, setPath, SECTIONS, validate } from "../src/index.js";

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
    expect(s.draft.type).toBe("open");
    expect(changedFrom(s, "standard")).toEqual([]);
  });

  it("Standard: no draft clock, no deadline, and rivals may share a player (D-096)", () => {
    const s = fromPreset("standard", "x");
    expect([s.draft.type, s.draft.openHours, s.draft.lockDate, s.draft.pickClock]).toEqual(["open", 0, "", 0]);
    expect(s.pool.duplicates).toBe("perClub");
    const text = consequences(s).join(" ");
    expect(text).toContain("until the season starts");
    expect(text).toContain("can't carry him twice");
    // No preset runs a timed snake.
    for (const p of PRESETS) {
      const ps = fromPreset(p.id, "x");
      if (ps.draft.type === "snake") expect(ps.draft.pickClock, p.id).toBe(0);
    }
    // One-club-per-player is a league option, and Peak uses it.
    expect(fromPreset("peak", "x").pool.duplicates).toBe("perLeague");
    // A bad lock date is caught and fixed.
    let bad = setPath(s, "draft.lockDate", "next tuesday");
    const issue = validate(bad).find((i) => i.path === "draft.lockDate")!;
    expect(issue.level).toBe("error");
    bad = applyFix(bad, issue.fix!);
    expect(isValid(bad)).toBe(true);
    expect(consequences(setPath(s, "draft.lockDate", "2027-04-01")).join(" ")).toContain("until 2027-04-01");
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
    expect([peak.pool.mode, peak.roster.minRealPa, peak.draft.type]).toEqual(["prime", 0, "snake"]);
  });

  it("problems come with fixes that make them go away", () => {
    let s = fromPreset("peak", "Test");
    s = setPath(s, "playoffs.teams", 6);
    s = setPath(s, "playoffs.byes", 1);
    s = setPath(s, "basics.humanSeats", 40);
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

  it("brackets: 6 clubs with 2 byes is 3 rounds; 6 with 1 is not a bracket", () => {
    expect(bracketRounds(6, 2)).toBe(3);
    expect(bracketRounds(6, 1)).toBeNull();
    expect(bracketRounds(8, 0)).toBe(3);
    expect(bracketRounds(12, 4)).toBe(4);
  });

  it("an oversized league in a small pool is caught", () => {
    let s = fromPreset("peak", "Big");
    s = setPath(s, "basics.teams", 32);
    s = setPath(s, "basics.humanSeats", 32);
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
    const lines = consequences(fromPreset("peak", "x"), undefined, new Date("2027-03-01T12:00:00Z"));
    expect(lines.join("\n")).toMatch(/12 clubs/);
    expect(lines.join("\n")).toMatch(/\$200M cap/);
    expect(lines.join("\n")).toMatch(/162 games at 3 a day/);
    expect(lines.join("\n")).toMatch(/best of 3, then best of 5/);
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
    expect(text).toContain("Scouting: Stat sheet. Real season lines; League-adjusted and rate stats. Hidden: 20-80 grades; the sim's own numbers.");
    expect(text).toContain("at most 13 pitchers and no DH");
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

  it("self-trades without multi-club say they do nothing; with it, the summary says so", () => {
    const s = setPath(fromPreset("standard", "x"), "moves.selfTrades", true);
    expect(validate(s).some((i) => i.path === "moves.selfTrades" && i.level === "info")).toBe(true);
    const both = setPath(s, "basics.multiClub", true);
    expect(validate(both).some((i) => i.path === "moves.selfTrades")).toBe(false);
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
