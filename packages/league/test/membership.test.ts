import { describe, expect, it } from "vitest";
import { approve, createInvite, createLeague, fromPreset, join, leave, makeCode, normalizeCode, preview, readiness, setPath, startDraft, type LeagueState } from "../src/index.js";

const T0 = Date.UTC(2027, 2, 1);
const commish = { userId: "u0", name: "Sam" };

function league(over: (s: ReturnType<typeof fromPreset>) => ReturnType<typeof fromPreset> = (s) => s): LeagueState {
  const r = createLeague({ id: "L1", settings: over(fromPreset("quick", "Sunday Sandlot")), commissioner: commish, clubName: "Harbor City Lamplighters", now: T0 });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}
const must = <T>(r: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

describe("create, invite, join", () => {
  it("a new league has the commissioner's club, open seats and one shareable code", () => {
    const s = league();
    expect(s.clubs).toHaveLength(8);
    expect(s.clubs[0]!.managerId).toBe("u0");
    expect(s.clubs.filter((c) => !c.managerId && !c.cpu)).toHaveLength(7);
    expect(s.invites[0]!.code).toMatch(/^[A-Z]+-[2-9]{4}$/);
  });

  it("codes forgive case, spaces and a missing dash", () => {
    const code = makeCode("x");
    expect(normalizeCode(code.toLowerCase().replace("-", " "))).toBe(code);
    expect(normalizeCode(code.replace("-", ""))).toBe(code);
  });

  it("joining takes one step: name a club and you have a seat", () => {
    let s = league();
    const code = s.invites[0]!.code;
    const p = preview(s, code, T0);
    expect(p.problem).toBeNull();
    expect(p.openSeats).toBe(7);
    expect(p.suggestions).toHaveLength(4);
    const r = must(join(s, { userId: "u1", name: "Ana", code: code.toLowerCase(), clubName: p.suggestions[0]!, now: T0 + 1 }));
    expect(r.status).toBe("joined");
    s = r.state;
    expect(s.clubs.find((c) => c.managerId === "u1")?.name).toBe(p.suggestions[0]);
    expect(must(join(s, { userId: "u1", name: "Ana", code, clubName: "Anything", now: T0 + 2 })).status).toBe("already");
  });

  it("real club names and duplicates are refused with a reason", () => {
    const s = league();
    const code = s.invites[0]!.code;
    const r = join(s, { userId: "u1", name: "Ana", code, clubName: "New York Yankees", now: T0 });
    expect(r.ok).toBe(false);
    const d = join(s, { userId: "u1", name: "Ana", code, clubName: "harbor city lamplighters", now: T0 });
    expect(d.ok || d.reason).toMatch(/already has that name/);
  });

  it("a seat held for one person can't be taken by anyone else", () => {
    let s = league();
    const held = must(createInvite(s, "u0", { now: T0, clubId: "c2" }));
    s = held.state;
    // Seven open seats, one held: the general code fills c3 first.
    const a = must(join(s, { userId: "u1", name: "Ana", code: s.invites[0]!.code, clubName: "Riverbend Ironmen", now: T0 }));
    expect(a.state.clubs.find((c) => c.managerId === "u1")!.id).toBe("c3");
    const b = must(join(a.state, { userId: "u2", name: "Bo", code: held.invite.code, clubName: "Granite Fungo Kings", now: T0 }));
    expect(b.state.clubs.find((c) => c.managerId === "u2")!.id).toBe("c2");
    const again = join(b.state, { userId: "u3", name: "Cy", code: held.invite.code, clubName: "Prairie Night Owls", now: T0 });
    expect(again.ok).toBe(false);
  });

  it("expired and cancelled invites explain themselves", () => {
    let s = league();
    const inv = must(createInvite(s, "u0", { now: T0, expiresInHours: 1 }));
    s = inv.state;
    const r = join(s, { userId: "u1", name: "Ana", code: inv.invite.code, clubName: "Westfield Steamers", now: T0 + 2 * 3600_000 });
    expect(r.ok || r.reason).toMatch(/expired/);
  });

  it("approval mode queues requests; the commissioner approves", () => {
    let s = league((x) => setPath(x, "basics.autoApprove", false));
    const r = must(join(s, { userId: "u1", name: "Ana", code: s.invites[0]!.code, clubName: "Foundry Grinders", now: T0 }));
    expect(r.status).toBe("pending");
    s = r.state;
    expect(approve(s, "u1", "u1", T0).ok).toBe(false);
    s = must(approve(s, "u0", "u1", T0));
    expect(s.clubs.find((c) => c.managerId === "u1")?.name).toBe("Foundry Grinders");
    expect(s.requests).toHaveLength(0);
  });

  it("before the draft a full league grows into its CPU seats", () => {
    let s = league((x) => setPath(x, "basics.humanSeats", 2));
    const code = s.invites[0]!.code;
    s = must(join(s, { userId: "u1", name: "Ana", code, clubName: "Lakeshore Railbirds", now: T0 })).state;
    s = must(join(s, { userId: "u2", name: "Bo", code, clubName: "Copper Falls Foghorns", now: T0 })).state;
    expect(s.settings.basics.humanSeats).toBe(3);
  });

  it("CPU fill starts the draft with everyone seated; leaving after the draft puts the club on autopilot", () => {
    let s = league();
    s = must(join(s, { userId: "u1", name: "Ana", code: s.invites[0]!.code, clubName: "Signal Hill Haymakers", now: T0 })).state;
    expect(readiness(s).ready).toBe(true);
    expect(readiness(s).lines.join(" ")).toMatch(/6 open seats will become CPU clubs/);
    expect(startDraft(s, "u1", T0).ok).toBe(false);
    s = must(startDraft(s, "u0", T0));
    expect(s.phase).toBe("drafting");
    expect(s.clubs.filter((c) => c.cpu)).toHaveLength(6);
    s = must(leave(s, "u1", T0));
    expect(s.clubs.find((c) => c.name === "Signal Hill Haymakers")?.autopilot).toBe(true);
    // A newcomer can take over the abandoned club mid-season.
    const t = must(join(s, { userId: "u9", name: "Dee", code: s.invites[0]!.code, clubName: "Kettle Hill Sandlotters", now: T0 }));
    expect(t.status).toBe("joined");
  });

  it("CPU fill off: the draft waits for every seat", () => {
    const s = league((x) => setPath(x, "basics.cpuFill", false));
    expect(readiness(s).ready).toBe(false);
    expect(startDraft(s, "u0", T0).ok).toBe(false);
  });
});

describe("club name suggestions", () => {
  it("gives a 16-club league distinct towns and nicknames", async () => {
    const { suggestClubNames } = await import("../src/names.js");
    for (const seed of ["a", "b", "c"]) {
      const names = suggestClubNames(seed, 16);
      expect(names).toHaveLength(16);
      const nick = (n: string) => n.split(" ").slice(-1)[0];
      expect(new Set(names.map(nick)).size).toBeGreaterThanOrEqual(15);
    }
  });
});
