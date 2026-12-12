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

## Turn on accounts and online leagues, about 10 minutes

1. **Make a Supabase project.** Sign up at supabase.com (free), **New
   project**, any name (for example `pennant-chase`), a database password
   (save it somewhere; the game doesn't need it), the region nearest you.
   Wait about a minute while it starts.
2. **Create the tables.** In the project: **SQL Editor > New query**, paste
   all of [`supabase/schema.sql`](../supabase/schema.sql), **Run**. It should
   say "Success. No rows returned". It is safe to run again later.
3. **Let people sign up with no email round trip.** **Authentication > Sign
   In / Providers > Email**: keep **Email** on, turn **Confirm email** off,
   **Save**. (Supabase's built-in mailer only sends to your own team at about
   2 emails an hour, so confirmation emails would never reach your friends.
   With confirmation off, an account works the moment it is made.)
4. **Tell Supabase where the game lives.** **Authentication > URL
   Configuration**: Site URL `https://skelley9.github.io/prime-league/`;
   under Redirect URLs add `https://skelley9.github.io/prime-league/**`.
5. **Copy two values.** **Project Settings > API** (or the **Connect**
   button): the **Project URL** (`https://xxxx.supabase.co`) and the
   **anon public** key (a long `eyJ...` string, or `sb_publishable_...`).
   Both are meant to be public: the database's row-level security decides
   who can read and change what. Never copy the `service_role` / secret key
   anywhere.
6. **Give them to the site build.** On GitHub: **Settings > Secrets and
   variables > Actions > Variables tab > New repository variable**, twice:
   - `SUPABASE_URL` = the Project URL
   - `SUPABASE_ANON_KEY` = the anon public key
7. **Rebuild.** **Actions > Deploy the game > Run workflow**. When it
   finishes, the top bar shows **Sign in**, and every league shows **Invite
   friends**.

Try it: make an account, open a league, **Invite friends > Put this league
online**, and open the invite link in a private window to join as a second
person.

### Optional

- **Password resets and confirmation emails** need your own mail sender:
  **Authentication > Emails > SMTP Settings** with any SMTP provider (Resend,
  Brevo and others have free tiers). Until then, a forgotten password means
  making a new account.
- **Free tier limits:** 500 MB of database (a league is about 0.2-1 MB),
  50,000 monthly active users. A free project pauses after a week with no
  visits; open the Supabase dashboard to wake it.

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
  needs an account.
- **Who does what:** each person runs one club: roster (until Opening Day),
  lineups, platoons, rest, bullpen and manager settings. The commissioner
  starts the season, plays the days (by hand or on the league calendar, on
  their device) and starts the next season. When the commissioner starts the
  season, auto-fill finishes any open spots on friends' clubs.
- **Saving and syncing:** every move saves on the device first (IndexedDB,
  works offline), then goes to the server about a second later. A save only
  lands if the version hasn't moved; if someone else saved first, the two
  copies merge (`apps/web/src/online/merge.ts`): the copy further along the
  schedule is the base, and each person's club comes from their own copy, so
  nobody's work is lost. Everyone in an open league gets changes live
  (Supabase Realtime).
- **Trust:** league members can write the league row, so the game's rules
  run in each browser. That is the right trade for friends' leagues; a
  public, competitive mode would move the sim to a server job (see
  `docs/PLAN.md`).

## Security checklist

- Row-level security is on for every table. Visitors (the anon role) reach
  no table at all, only `peek_league`.
- You can read only leagues you belong to, change only leagues you belong
  to, and delete only leagues you made. You can add only yourself to a
  league, and only with its code.
- Tested against Postgres 16 with Supabase's roles stubbed: the owner sees
  their league; an outsider sees and changes nothing; a member can update
  but not delete; anon reads nothing; join needs a sign-in.
