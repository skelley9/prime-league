# Online play: setup and how it works (D-106)

The game is a static site (GitHub Pages). Online leagues use
[Supabase](https://supabase.com) (free tier) for accounts and a shared copy
of each league. Without Supabase the site still works fully on one device;
the Join and Invite screens explain that online play is off.

## Put the game online (GitHub Pages), about 3 minutes

1. Merge the pull request into `main`.
2. In the repository on GitHub: **Settings > Pages > Build and deployment >
   Source: GitHub Actions**.
3. **Actions > Deploy the game > Run workflow** (it also runs on every push
   to `main`). The first run takes about 10 minutes: it downloads the open
   data and builds the player pool.
4. The game is at **https://skelley9.github.io/prime-league/**. Share that
   link with anyone.

Pages sites are public even when the repository is private only on paid
plans; this repository is public, so the free plan works.

## Accounts and online leagues: already set up (D-111)

The game's Supabase project is **Pennant Chase** (`yflmmcujxekfbyjyfrwp`,
East US). It was configured through Supabase's Management API on 2026-12-12:

- `supabase/schema.sql` loaded (tables, row-level security, invite RPCs,
  realtime), then tested end to end with two throwaway accounts (sign up,
  create, peek by code, join, sync, outsider sees nothing, member can't
  delete). The test accounts were deleted. The `chat` and `boxes` tables
  (D-116, D-117) were added the same way the same day.
- Email sign-in on, **Confirm email off** (an account works the moment it is
  made; Supabase's built-in mailer only reaches the project team, about two
  emails an hour).
- Site URL `https://skelley9.github.io/prime-league/`, redirect allow list
  that site plus `http://localhost:5173/**` for development.
- The project URL and its **publishable** key are in
  `apps/web/src/online/config.ts`. Both are public by design; row-level
  security decides who reads and writes what. The secret and service_role
  keys are never in this repository. No GitHub variables are needed.

**To change the database later,** edit `supabase/schema.sql` (it is
idempotent) and run it again: Supabase dashboard > SQL Editor > paste > Run,
or the Management API's `database/query` endpoint with an access token.

**To use a different project,** build with `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` (the deploy workflow passes the repository variables
`SUPABASE_URL` and `SUPABASE_ANON_KEY` when they are set), or set
`VITE_SUPABASE_URL=off` to build a one-device-only site.

Try it: make an account, open a league, **Invite friends > Put this league
online**, and open the invite link in a private window to join as a second
person.

### Optional

- **Password resets and confirmation emails** need your own mail sender:
  **Authentication > Emails > SMTP Settings** with any SMTP provider (Resend,
  Brevo and others have free tiers). Until then, a forgotten password means
  making a new account: the commissioner opens the old club's seat, and it
  can be taken again with the invite code.
- **Free tier limits:** 500 MB of database (a 12-club league is about 13 KB
  while it drafts and 0.9 MB at the end of a season, plus its box scores and
  replays), 50,000 monthly active users. A free project pauses after a week with no
  visits; open the Supabase dashboard to wake it.

## Your leagues are backed up to your account (D-140)

Without an account, leagues live in the browser (IndexedDB) and clearing
history or site data deletes them. Signed in, every league is also kept in the
account:

- A solo (offline) league is a private row in `leagues` with id `bk:<league id>`,
  owned by you and readable only by you (row-level security; you are its only
  member). Its code is 32 lowercase characters, which no invite lookup can
  match. Its box scores go to `boxes` under the same id.
- Each change is sent a few seconds later. Every app start and every sign-in
  syncs: what this device lacks (or has older) comes down, what is newer here
  goes up. Online leagues you belong to come back to My leagues the same way.
- Putting a league online moves its box scores to the online row and removes
  the backup. Deleting a league removes its backup.
- The trophy room is one private row per account, `bk:~room:<your id>`.

Hosting has nothing to do with it: GitHub Pages only serves the game's files.

## How online leagues work

- **Accounts:** email and password (Supabase Auth). Your manager name lives
  in `profiles`; your email is never shown to other players.
- **A league online** is one row in `leagues`: the whole league save as JSON,
  a `version` number and a 6-character invite code with no look-alike
  characters. `members` lists who is in it. The creator is the
  **commissioner** and a member automatically (a database trigger).
- **Invites:** a link `.../prime-league/?join=CODE` or the code alone. Anyone
  can see a league's name, commissioner and which clubs are open from the
  code (the `peek_league` function), nothing more. Joining (`join_league`)
  needs an account. An invite somebody looks at and leaves waits on their main
  menu ("Join ..."); signing in from the menu goes straight to it (D-196).
- **Seats (D-190, D-191):** a manager can give their club back and the
  commissioner can open a friend's seat (Invite friends or the draft room's
  club list), before the season or during it; the CPU runs the club until
  somebody with the code takes it, record and roster included. Seat changes
  carry a time, and the latest wins when copies merge; when two people take
  one seat at once, the one the server heard first keeps it.
- **Leaving, handing over, deleting (D-191):** My leagues > More has "Leave
  the league" for a member (their club goes back to the CPU) and "Delete for
  everyone" for the commissioner. In Invite friends the commissioner can make
  another manager the commissioner. Only the commissioner renames a league.
  A league's save code brings in an offline copy of your own: your club
  against the CPU if you run one in it, every manager's club if you don't.
- **When a league is gone (D-196):** somebody who has it open when it's
  deleted hears about it within half a minute. The page says so and offers to
  keep playing alone from where the season stands (their club stays theirs,
  the CPU runs the rest, box scores come along) or to take it off the device.
  The same note, with "Join it again", shows on a device whose owner left the
  league on another one.
- **Who does what:** each person runs one club (several, if the league turns
  on "One person, several clubs", D-112): roster, lineups, platoons, rest,
  bullpen and manager settings. The commissioner starts the season, can play
  days by hand and starts the next season. When the commissioner starts the
  season, auto-fill finishes any open spots on friends' clubs and the league
  paper says who came; before that, "Remind them" sends the ones who aren't
  done a message with the link (D-193).
- **Scheduled play (D-118):** on a league calendar, any member's device plays
  the game days that are due when they open the league, read on the
  league's own clock so time zones agree. Days are played from their seeds,
  so every device plays them the same way. When nobody has the league
  open, the clock server plays them (below).
- **Moves (D-114):** trades, releases, signings and waiver claims go in the
  league's moves log. Before each game day every device carries out what's
  ready, in the same order, so a trade accepted on one phone while another
  plays days happens once, the same way everywhere. When copies meet, the copy
  further along decides a signing or claim the other hasn't carried out, a
  swap's release goes with it, and a manager whose signing lost out is told
  why (D-194). When the copies are from two different seasons, or one is still
  building and the other is playing, the later one's moves, settings and
  calendar stand. A league saved by a newer version of the rules makes older pages
  reload first (`SAVE_VERSION`), so no two devices carry out moves differently.
- **What you missed (D-195):** opening a league after games were played shows
  a card on the Season page: your record over the stretch, where that leaves
  you, every score, the star, how your friends did, and the headlines and
  moves about your club. "Got it" puts it away; each device remembers for
  itself what it has shown (`apps/web/src/game/since.ts`).
- **Chat (D-116):** the `chat` table. Members read and post as themselves
  (20 messages a minute, 1,000 characters each), delete their own messages,
  and the commissioner can delete any. Live through Realtime.
- **Box scores (D-117):** each game a device plays uploads a compact box to
  `boxes` (members only) once the server has that day, so every member can
  read any player's game log.
- **Replays (D-191):** games with a person's club in them, and every playoff
  game, are also stored whole with their play-by-play, about 3 KB each,
  under `replay:` keys that are reused (at least 72 rows a league, twelve
  game days), so anyone in the league can watch the recent ones.
- **Saving and syncing (D-191):** every move saves on the device first
  (IndexedDB, works offline), then goes to the server about a second later. A
  save only lands if the version hasn't moved. The device keeps a list of
  what it changed and hasn't sent; if someone else saved first, the league is
  taken from the server and only those changes go on top
  (`apps/web/src/online/merge.ts`). The copy further along the schedule is
  the base, and another person's club is always theirs, so nobody's work is
  lost. Unsent changes survive closing the app and go out the next time.
- **Staying up to date:** a change tells everyone watching the league its new
  version number (a few hundred bytes, Supabase Realtime), and they fetch it.
  Devices also look every half minute, when the app comes back to the front
  and when a connection returns. The light in the header says live, sending,
  waiting, or not in this league. My leagues and the title screen check for
  newer copies too.
- **Trust:** league members can write the league row, so the game's rules
  run in each browser. That is the right trade for friends' leagues; a
  public, competitive mode would move the sim to a server job (see
  `docs/PLAN.md`).

## If online play stops working: the server is asleep (D-190)

A free Supabase project pauses after a week without use. The game then says
"The league server isn't answering right now" on every sign-in form, and
leagues on each device keep working. To wake it (only the project's owner can):

1. Go to **supabase.com** and sign in.
2. Click the project **Pennant Chase**.
3. Click **Restore project** and wait a few minutes until it says it is healthy.

The League clock workflow sends one tiny public query every run, so the
project counts as in use and doesn't pause again (no secret needed).

## Public leagues and the clock server (D-189)

- **The lobby:** a league whose Who can join is Public (the new-league
  settings, or the commissioner's "List it in the public lobby" switch on the
  invite sheet) appears on the Join page while it builds and has an open club.
  The list comes from `public_leagues()`, a security-definer function that
  returns only summary fields and the invite code of public leagues. After
  changing `supabase/schema.sql`, run it again (SQL Editor > paste > Run): the
  lobby stays hidden until the function exists.
- **The clock server:** `.github/workflows/clock.yml` runs
  `apps/web/scripts/run-clock.ts`. It is set for every half hour, but GitHub
  starts scheduled jobs when it has room: on this repository about every 4 to
  12 hours. A league also catches up the moment any member opens it. The job
  plays the due game days of every scheduled league in
  season or the playoffs, and starts the season of a league whose Opening Day
  has come (D-209), with the game's own code and the deployed site's data, saves with the same version check devices use, and stores the box
  scores and replays. To switch it on, add the project's service-role key (Supabase
  dashboard > Project Settings > API keys > service_role or a secret key) as
  the repository secret **`SUPABASE_SERVICE_ROLE_KEY`** (GitHub > Settings >
  Secrets and variables > Actions > New repository secret). Without it the
  job logs that it is off. Run it by hand with **Actions > League clock > Run
  workflow**. The key bypasses row-level security: keep it only in that
  secret, never in the code or a variable.

## Security checklist

- Row-level security is on for every table. Visitors (the anon role) reach
  no table at all, only `peek_league` and `public_leagues`.
- You can read only leagues you belong to, change only leagues you belong
  to, and delete only leagues you made. You can add only yourself to a
  league, and only with its code.
- Tested on every run of `pnpm test` (`apps/web/test/schema.test.ts`, D-192):
  the file runs twice on an in-process Postgres with Supabase's roles
  stubbed, and each rule above is tried from both sides. Change the file and
  the test together.
