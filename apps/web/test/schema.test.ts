/**
 * The league server's database, for real (D-192): supabase/schema.sql runs on
 * an in-process Postgres (PGlite) with Supabase's roles and auth stubbed, and
 * every rule docs/ONLINE.md promises is tried from both sides: who can see,
 * change, join, leave and delete what. A typo in the file, like the reserved
 * word that kept the lobby from ever loading (D-191), fails here.
 */
import { readFileSync } from "node:fs";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const SCHEMA = readFileSync(new URL("../../../supabase/schema.sql", import.meta.url), "utf8");
/** What a new Supabase project has before the file runs. */
const SUPABASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create publication supabase_realtime;
`;
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ANN = id(1), BO = id(2), CY = id(3), OUT = id(4);

let db: PGlite;
/** Run something the way the server would for this person (null: a visitor who isn't signed in). */
async function as<T>(who: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
    await tx.exec(`set local role ${who ? "authenticated" : "anon"}`);
    return fn(tx);
  }) as Promise<T>;
}
const rows = async (who: string | null, sql: string, args: unknown[] = []) => (await as(who, (tx) => tx.query<Record<string, unknown>>(sql, args))).rows;
const changed = async (who: string | null, sql: string, args: unknown[] = []) => (await as(who, (tx) => tx.query(sql, args))).affectedRows ?? 0;

const save = (over: Record<string, unknown> = {}) => ({
  phase: "build", presetId: "standard", name: "Thursday Night",
  settings: { basics: { visibility: "private" }, season: { games: 162, advance: "scheduled", simsPerDay: 3 }, economy: { cap: 200 }, dynasty: { on: false }, real: { mode: "off" } },
  clubs: [{ id: "c0", name: "Woodchoppers", uid: ANN, secret: "roster" }, { id: "c1", name: "Harvesters", uid: BO }, { id: "c2", name: "Foghorns" }], ...over,
});
const make = (who: string, league: string, code: string, s: object = save(), name = "Thursday Night") =>
  changed(who, "insert into public.leagues (id, name, code, owner, save) values ($1, $2, $3, $4, $5)", [league, name, code, who, JSON.stringify(s)]);

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE);
  await db.exec(SCHEMA);
  for (const u of [ANN, BO, CY, OUT]) await db.query("insert into auth.users (id) values ($1)", [u]);
  for (const [u, n] of [[ANN, "Ann"], [BO, "Bo"], [CY, "Cy"]] as const) await changed(u, "insert into public.profiles (id, name) values ($1, $2)", [u, n]);
  await make(ANN, "lg1", "ABC234");
}, 60_000);

describe("supabase/schema.sql", () => {
  it("runs again on a live database without an error or a lost row", async () => {
    await db.exec(SCHEMA);
    expect((await db.query("select id from public.leagues")).rows).toHaveLength(1);
  });

  it("guards every table with row-level security, and sends changes live", async () => {
    const t = await db.query<{ relname: string; relrowsecurity: boolean }>("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1");
    expect(t.rows).toEqual(["boxes", "chat", "leagues", "members", "profiles"].map((relname) => ({ relname, relrowsecurity: true })));
    const live = await db.query<{ tablename: string }>("select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1");
    expect(live.rows.map((r) => r.tablename)).toEqual(["chat", "leagues"]);
  });

  it("gives visitors no table at all, only the two public lookups", async () => {
    for (const t of ["profiles", "leagues", "members", "chat", "boxes"]) await expect(rows(null, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    expect(await rows(null, "select name from public.peek_league('ABC234')")).toEqual([{ name: "Thursday Night" }]);
    expect(await rows(null, "select * from public.public_leagues()")).toEqual([]);
    await expect(rows(null, "select public.join_league('ABC234')")).rejects.toThrow(/Sign in first|permission denied/);
  });

  it("shows an invite the league, its commissioner and which clubs are taken, nothing else", async () => {
    const [p] = await rows(null, "select * from public.peek_league($1)", ["  abc234 "]);
    expect(p).toEqual({ id: "lg1", name: "Thursday Night", commissioner: "Ann", phase: "build", clubs: [{ id: "c0", name: "Woodchoppers", taken: true }, { id: "c1", name: "Harvesters", taken: true }, { id: "c2", name: "Foghorns", taken: false }] });
    expect(await rows(null, "select * from public.peek_league('NOPE22')")).toEqual([]);
  });

  it("keeps a private backup out of reach of any code", async () => {
    const code = "a".repeat(32);
    await make(ANN, "bk:solo", code);
    expect(await rows(BO, "select * from public.peek_league($1)", [code])).toEqual([]);
    await expect(rows(BO, "select public.join_league($1)", [code])).rejects.toThrow("No league has that code");
    expect(await rows(BO, "select id from public.leagues where id = 'bk:solo'")).toEqual([]);
  });

  it("lets people in by code only, and only as themselves", async () => {
    expect(await rows(BO, "select id from public.leagues")).toEqual([]);
    await expect(changed(BO, "insert into public.members (league_id, user_id) values ('lg1', $1)", [BO])).rejects.toThrow(/row-level security/);
    await expect(rows(BO, "select public.join_league('WRONG2')")).rejects.toThrow("No league has that code");
    expect(await rows(BO, "select public.join_league('abc234') as lid")).toEqual([{ lid: "lg1" }]);
    expect(await rows(BO, "select public.join_league('ABC234') as lid")).toEqual([{ lid: "lg1" }]); // twice is fine
    expect(await rows(BO, "select id from public.leagues")).toEqual([{ id: "lg1" }]);
    await expect(changed(BO, "insert into public.members (league_id, user_id) values ('lg1', $1)", [CY])).rejects.toThrow(/row-level security/);
    expect(await rows(OUT, "select * from public.members")).toEqual([]);
  });

  it("lets members save, only onto the version they saw, and strangers never", async () => {
    const put = (who: string, v: number) => changed(who, "update public.leagues set version = $1 + 1 where id = 'lg1' and version = $1", [v]);
    expect(await put(OUT, 1)).toBe(0);
    expect(await put(BO, 1)).toBe(1);
    expect(await put(ANN, 1)).toBe(0); // Bo was quicker: Ann reads again and merges
    expect(await put(ANN, 2)).toBe(1);
    // With no filter Postgres asks only the update rule, so it has to hold on its own.
    expect(await changed(OUT, "update public.leagues set name = 'Mine now'")).toBe(0);
    expect(await changed(OUT, "delete from public.leagues")).toBe(0);
    expect(await changed(OUT, "update public.profiles set name = 'Nobody'")).toBe(0);
  });

  it("lets nobody open a league in another person's name", async () => {
    await expect(changed(BO, "insert into public.leagues (id, name, code, owner, save) values ('lg9', 'Fake', 'FAKE22', $1, '{}')", [ANN])).rejects.toThrow(/row-level security/);
  });

  it("runs the chat: members post as themselves, delete their own, the commissioner any", async () => {
    const say = (who: string, user: string, body: string) => changed(who, "insert into public.chat (league_id, user_id, name, body) values ('lg1', $1, 'Someone', $2)", [user, body]);
    expect(await say(BO, BO, "Good luck")).toBe(1);
    expect(await say(ANN, ANN, "You too")).toBe(1);
    await expect(say(BO, ANN, "I quit")).rejects.toThrow(/row-level security/);
    await expect(say(OUT, OUT, "Hello?")).rejects.toThrow(/row-level security/);
    await expect(say(BO, BO, "")).rejects.toThrow(/check constraint/);
    expect(await rows(OUT, "select * from public.chat")).toEqual([]);
    expect(await changed(BO, "delete from public.chat where body = 'You too'")).toBe(0);
    expect(await changed(ANN, "delete from public.chat where body = 'Good luck'")).toBe(1);
    for (let i = 0; i < 19; i++) await say(BO, BO, `spam ${i}`);
    await say(BO, BO, "spam 19");
    await expect(say(BO, BO, "one too many")).rejects.toThrow("Slow down");
  });

  it("shares box scores with members and nobody else", async () => {
    const box = (who: string) => changed(who, "insert into public.boxes (league_id, key, day, box) values ('lg1', 'r0', 0, '{}') on conflict (league_id, key) do update set day = excluded.day");
    expect(await box(BO)).toBe(1);
    expect(await box(ANN)).toBe(1); // the ring reuses rows (D-191)
    await expect(box(OUT)).rejects.toThrow(/row-level security/);
    expect(await rows(OUT, "select * from public.boxes")).toEqual([]);
    expect(await changed(OUT, "update public.boxes set day = 9")).toBe(0);
    expect(await rows(BO, "select key from public.boxes")).toEqual([{ key: "r0" }]);
  });

  it("lists public leagues that are still building and have an open club", async () => {
    const open = save({ name: "Open Door", settings: { ...save().settings, basics: { visibility: "public" } } });
    await make(ANN, "pub1", "PUBK22", open, "Open Door");
    await make(ANN, "pub2", "PUBK23", { ...open, phase: "season" }, "Started");
    await make(ANN, "pub3", "PUBK24", { ...open, clubs: open.clubs.slice(0, 2) }, "Full");
    const list = await rows(null, "select * from public.public_leagues()");
    expect(list).toHaveLength(1);
    // Exactly what online/cloud.ts reads (LobbyLeague).
    expect(list[0]).toMatchObject({ id: "pub1", name: "Open Door", code: "PUBK22", commissioner: "Ann", preset: "standard", dynasty: false, real_mode: "off", clubs: 3, open: 1, games: 162, cap: "200", advance: "scheduled", per_day: "3", season: 1 });
  });

  it("hands a league over: the new commissioner can delete it, the old one can't", async () => {
    await make(ANN, "lg2", "HAND22");
    await rows(BO, "select public.join_league('HAND22')");
    expect(await changed(ANN, "update public.leagues set owner = $1 where id = 'lg2'", [BO])).toBe(1);
    expect(await changed(ANN, "delete from public.leagues where id = 'lg2'")).toBe(0);
    expect(await changed(BO, "delete from public.leagues where id = 'lg2'")).toBe(1);
  });

  it("lets a member leave, the commissioner show someone out, and only the commissioner delete it all", async () => {
    await rows(CY, "select public.join_league('ABC234')");
    expect(await changed(BO, "delete from public.members where league_id = 'lg1' and user_id = $1", [CY])).toBe(0);
    expect(await changed(ANN, "delete from public.members where league_id = 'lg1' and user_id = $1", [CY])).toBe(1);
    expect(await rows(CY, "select id from public.leagues where id = 'lg1'")).toEqual([]);
    expect(await changed(BO, "delete from public.members where league_id = 'lg1' and user_id = $1", [BO])).toBe(1);
    expect(await rows(BO, "select id from public.leagues where id = 'lg1'")).toEqual([]);
    await rows(BO, "select public.join_league('ABC234')");
    expect(await changed(BO, "delete from public.leagues where id = 'lg1'")).toBe(0);
    expect(await changed(ANN, "delete from public.leagues where id = 'lg1'")).toBe(1);
    // Members, chat and boxes go with it.
    for (const t of ["members", "chat", "boxes"]) expect((await db.query(`select * from public.${t} where league_id = 'lg1'`)).rows).toEqual([]);
  });
});
