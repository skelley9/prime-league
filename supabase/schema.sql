-- Pennant Chase: online accounts and leagues (D-106).
-- Paste this whole file into Supabase: SQL Editor > New query > Run.
-- Safe to run again: it only creates what is missing and replaces functions and policies.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default 'Manager' check (char_length(name) between 1 and 40),
  color int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.leagues (
  id text primary key,
  name text not null check (char_length(name) between 1 and 80),
  code text not null unique,
  owner uuid not null references auth.users on delete cascade,
  save jsonb not null,
  version int not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.members (
  league_id text not null references public.leagues on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

alter table public.profiles enable row level security;
alter table public.leagues enable row level security;
alter table public.members enable row level security;

-- Membership check that policies can use without recursion.
create or replace function public.is_member(l text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where league_id = l and user_id = auth.uid());
$$;

create or replace function public.owns_league(l text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leagues where id = l and owner = auth.uid());
$$;

-- The commissioner is a member of their league from the moment it exists.
create or replace function public.add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (league_id, user_id) values (new.id, new.owner) on conflict do nothing;
  return new;
end $$;
drop trigger if exists league_owner_member on public.leagues;
create trigger league_owner_member after insert on public.leagues for each row execute function public.add_owner_member();

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (true);
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "members read leagues" on public.leagues;
create policy "members read leagues" on public.leagues for select to authenticated using (owner = auth.uid() or public.is_member(id));
drop policy if exists "create own league" on public.leagues;
create policy "create own league" on public.leagues for insert to authenticated with check (owner = auth.uid());
drop policy if exists "members update leagues" on public.leagues;
create policy "members update leagues" on public.leagues for update to authenticated using (public.is_member(id)) with check (public.is_member(id));
drop policy if exists "owner deletes league" on public.leagues;
create policy "owner deletes league" on public.leagues for delete to authenticated using (owner = auth.uid());

drop policy if exists "see league members" on public.members;
create policy "see league members" on public.members for select to authenticated using (public.is_member(league_id));
drop policy if exists "owner joins own league" on public.members;
create policy "owner joins own league" on public.members for insert to authenticated
  with check (user_id = auth.uid() and public.owns_league(league_id));
drop policy if exists "leave a league" on public.members;
create policy "leave a league" on public.members for delete to authenticated
  using (user_id = auth.uid() or public.owns_league(league_id));

-- What an invite shows before you join: the league's name, commissioner and open clubs. Nothing else.
create or replace function public.peek_league(p_code text)
returns table (id text, name text, commissioner text, phase text, clubs jsonb)
language sql stable security definer set search_path = public as $$
  select l.id, l.name, coalesce(p.name, 'The commissioner'), l.save->>'phase',
    (select coalesce(jsonb_agg(jsonb_build_object('id', c->>'id', 'name', c->>'name', 'taken', (c ? 'uid'))), '[]'::jsonb)
       from jsonb_array_elements(l.save->'clubs') c)
  from public.leagues l left join public.profiles p on p.id = l.owner
  where l.code = upper(trim(p_code));
$$;

-- Join by invite code. Returns the league id.
create or replace function public.join_league(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare lid text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select id into lid from public.leagues where code = upper(trim(p_code));
  if lid is null then raise exception 'No league has that code'; end if;
  insert into public.members (league_id, user_id) values (lid, auth.uid()) on conflict do nothing;
  return lid;
end $$;

-- The lobby (D-189): public leagues still building, with open clubs. Only what a stranger needs to decide to join.
create or replace function public.public_leagues()
returns table (id text, name text, code text, commissioner text, preset text, dynasty boolean, real_mode text,
  clubs int, open int, games int, cap numeric, advance text, per_day numeric, season int, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.name, l.code, coalesce(p.name, 'The commissioner'), l.save->>'presetId',
    coalesce((l.save->'settings'->'dynasty'->>'on')::boolean, false), coalesce(l.save->'settings'->'real'->>'mode', 'off'),
    jsonb_array_length(l.save->'clubs'),
    (select count(*)::int from jsonb_array_elements(l.save->'clubs') c where not (c ? 'uid')),
    (l.save->'settings'->'season'->>'games')::int, (l.save->'settings'->'economy'->>'cap')::numeric,
    l.save->'settings'->'season'->>'advance', (l.save->'settings'->'season'->>'simsPerDay')::numeric,
    coalesce((l.save->>'seasonNo')::int, 1), l.updated_at
  from public.leagues l left join public.profiles p on p.id = l.owner
  where l.save->'settings'->'basics'->>'visibility' = 'public' and l.save->>'phase' = 'build'
    and exists (select 1 from jsonb_array_elements(l.save->'clubs') c where not (c ? 'uid'))
  order by l.updated_at desc
  limit 60;
$$;

-- Signed-in players reach the tables (row-level security above decides which rows); visitors reach none.
grant select, insert, update, delete on public.profiles, public.leagues, public.members to authenticated;
revoke all on public.profiles, public.leagues, public.members from anon;
grant execute on function public.peek_league(text) to anon, authenticated;
grant execute on function public.join_league(text) to authenticated;
grant execute on function public.public_leagues() to anon, authenticated;

-- Live updates: everyone in a league sees new days and moves as they happen.
do $$ begin
  alter publication supabase_realtime add table public.leagues;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- League chat (D-116): members read and post; you can delete your own message; the commissioner can delete any.
create table if not exists public.chat (
  id bigint generated always as identity primary key,
  league_id text not null references public.leagues on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists chat_league_recent on public.chat (league_id, id desc);
alter table public.chat enable row level security;

drop policy if exists "members read chat" on public.chat;
create policy "members read chat" on public.chat for select to authenticated using (public.is_member(league_id));
drop policy if exists "members post chat" on public.chat;
create policy "members post chat" on public.chat for insert to authenticated with check (user_id = auth.uid() and public.is_member(league_id));
drop policy if exists "delete own chat" on public.chat;
create policy "delete own chat" on public.chat for delete to authenticated using (user_id = auth.uid() or public.owns_league(league_id));

-- At most 20 messages a minute from one person in one league.
create or replace function public.chat_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.chat where user_id = new.user_id and league_id = new.league_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down: 20 messages a minute at most.';
  end if;
  return new;
end $$;
drop trigger if exists chat_rate on public.chat;
create trigger chat_rate before insert on public.chat for each row execute function public.chat_rate_limit();

-- Box scores for game logs (D-117): the device that plays a day stores each game's lines here so every member can read them.
create table if not exists public.boxes (
  league_id text not null references public.leagues on delete cascade,
  key text not null,
  day int not null,
  box jsonb not null,
  primary key (league_id, key)
);
alter table public.boxes enable row level security;
drop policy if exists "members read boxes" on public.boxes;
create policy "members read boxes" on public.boxes for select to authenticated using (public.is_member(league_id));
drop policy if exists "members write boxes" on public.boxes;
create policy "members write boxes" on public.boxes for insert to authenticated with check (public.is_member(league_id));
drop policy if exists "members update boxes" on public.boxes;
create policy "members update boxes" on public.boxes for update to authenticated using (public.is_member(league_id)) with check (public.is_member(league_id));

grant select, insert, delete on public.chat to authenticated;
grant select, insert, update on public.boxes to authenticated;
revoke all on public.chat, public.boxes from anon;

do $$ begin
  alter publication supabase_realtime add table public.chat;
exception when duplicate_object then null; when undefined_object then null; end $$;
