# Dayloop

A small self-hosted scheduler. You give it tasks; it places them into your working hours by priority, writes them to your Google or Outlook calendar, and puts anything you miss back in the queue.

Each task has:

- a priority from 1 (critical) to 4 (low)
- a total length
- a smallest piece, the shortest block it may be split into
- optionally the named blocks of hours it may go in
- optionally a deadline: a date it must be done by the end of
- optionally a start date: the first day it may be planned on

You set working hours per weekday, with one-off changes for single dates.

The Hours tab opens with a picture of the current week: one column per day, each block of hours drawn at its time of day and colored by name, with a filled block meaning it is reserved. It reflects one-off days and updates as you edit, before you save. It is read-only; the lists below it are where you change things.

## Named blocks

Each block of hours can be given a name, such as `focus`, `home` or `review`. A task or habit can then be limited to the blocks you pick for it, any number of them:

- Picked `focus`: only planned into focus blocks.
- Picked `focus` and `home`: planned into either, whichever comes first.
- Nothing picked: planned anywhere in your hours, except strict blocks.

A named block has a switch, **Only for work that picks it**. With it on, the block is strict: work with nothing picked stays out, and only tasks and habits that pick the block's name are planned into it. Use it to keep a block for particular work, such as an end-of-day review hour, without having to pick blocks on everything else.

A block with no name takes only work that has nothing picked, and cannot be strict.

Names are yours to choose. They can describe a place, a kind of attention or a time of day.

## Tags

Tasks and habits can carry any number of tags, such as `job hunt` or `breakdown`. Add them when you create something or later from its sheet: tick tags you have used before, or type a new one and press Enter. A habit's tags show on its planned blocks too.

The Tasks and Habits tabs get a row of tag buttons once any tag exists; tap one to see only the work with that tag. A new task or habit added while a tag is selected starts with that tag.

Tags are for organizing and filtering only. They have no effect on what is planned or when. They are lower-cased, so `Job hunt` and `job hunt` are the same tag, and they appear in the description of the calendar event.

## Start dates

A task with a start date is not planned on any day before it. Until then it sits in the Tasks tab marked "Starts" with the date, and takes no room on the plan. Once the day arrives it is planned by priority like anything else. A start date further out than the planning period simply waits; it is not reported as having no room. The start date cannot be after the deadline.

Every date field has a Clear button, and times are chosen from menus in 15-minute steps with a "No set time" choice where a time is optional, because phone browsers give no dependable way to empty their built-in date and time fields.

## Deadlines

Priority decides the order until a deadline is at risk. Dayloop first plans by priority, then checks every task that has a deadline. Any that would not be finished in time is running out of time: it moves ahead of everything else, including priority 1 work and habits, and the plan is rebuilt. Several such tasks go earliest deadline first.

"In time" means the deadline minus a cushion, 24 hours by default (Settings, "Finish deadline work early by"). The cushion leaves room for a missed block; set it to 0 to plan right up to the deadline.

A task that cannot be finished by its deadline even at the front is still planned first, and the Plan and Tasks tabs say it won't be finished in time. An overdue task stays at the front until it is done. A deadline further away than the planning period (14 days by default) has no effect yet.

## Habits

A habit is work that repeats. It is planned into your hours like a task and ranks against tasks by the same priority. There are three kinds:

| Kind | You set | How it is planned |
| --- | --- | --- |
| Every day | time each day | One sitting a day |
| Days a week | number of days, time each day | One sitting a day, on that many different days from Monday to Sunday |
| Hours a week | weekly total, smallest piece, optional most-in-one-day | Pieces across Monday to Sunday, earliest first, up to the daily limit |

A missed sitting is planned again later in the same day or week, like any missed block. What is still undone when the day or week ends lapses; it does not carry over, so a bad week does not leave a pile behind it.

A weekly habit added partway through a week asks for a proportional share of that first week. Within a priority, habits are placed before open-ended tasks because they have a deadline.

### Days and times

A habit can be kept to certain days, to a time of day, or both:

- **Only on these days.** Pick weekdays and the habit is planned only on those, within your hours. An every-day habit becomes "every Saturday and Sunday", for example.
- **Only between two times.** With a start and an end set, the habit is planned inside that window on its days. It does not need working hours there, so it can sit before or after your day, and block names do not apply to it, strict blocks included. It still avoids your calendar events and anything planned ahead of it.

A set time is a window, not an appointment: a 60-minute sitting in a 07:00 to 08:30 window can start as late as 07:30 if something is in the way. Inside your hours it competes by priority like everything else, so give it a high priority if it must hold its time.

How a habit repeats cannot be changed after it is created; delete it and add a new one. Pausing a habit takes its blocks off the plan until you resume it.

## How planning works

Every 5 minutes, and after every change, Dayloop rebuilds the plan from the current time:

1. Free time is your hours minus busy time on the calendars you pick.
2. Tasks are placed in priority order, oldest first within a priority, each into the earliest free time that fits. No piece is shorter than the task's smallest piece.
3. A block that ends without being marked done gets a grace period (15 minutes by default). After that it counts as missed: it is removed and its time is planned again, later the same day if hours remain, otherwise the next day you have hours. A record of each missed or skipped block is kept in the database (`block_outcomes`: what it was, when it was planned for, and whether it was missed or skipped). The Review screen reads it.
4. Only the difference is pushed to your calendar, so blocks that did not move keep their events. After a change you make in the app, the app gets its answer as soon as the plan is saved and the calendar is updated just after.

In the app, a block under way offers **Done**, **Did part** and **Not now**.

- **Done** is one tap, and its toast has Undo. When the block uses up the time a task was given, Dayloop first asks whether the task is finished or needs more time (30 min, 1 h or 2 h); the extra is added to the task and planned.
- **Did part** asks how much. That much counts as done, and the rest is planned again after the block would have ended.
- **Not now** asks when the work should come back: later today (after the block would have ended), tomorrow, or a day you pick. A habit can only move inside its own day or week, so a daily habit skips straight to later today.

## Review

The **Review** link at the top of the Plan tab opens a look back, for the end of the day and the end of the week. It changes nothing; it only adds up what is already recorded.

- **Today:** time marked done, by task or habit and by tag. Blocks that ended without being marked link back to the Plan. Blocks that came off the plan, missed or put off, are listed with **I did it**, which opens the Log sheet for that task or habit.
- **Tomorrow:** what is planned, and what the plan found no room for.
- **Habits by week:** one bar for each of the last six weeks, filled by how much of the goal was done.
- **Weeks:** time done, tasks finished, and blocks missed or put off.

Missed and put-off blocks have only been recorded since that record was added, so weeks before it show none. A week starts on Monday.

`GET /review` answers with all of it, for the signed-in account only.

## Run it

Needs Docker with the Compose plugin.

```sh
cp .env.example .env    # then set OWNER_EMAIL, and GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET
docker compose up -d --build
```

Open http://localhost:8787 on the machine and sign in.

Dayloop signs people in with Google or Microsoft, so it needs these before it will start: `OWNER_EMAIL`, the address you sign in with, and the client of at least one of the two: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from [Set up Google sign-in](#set-up-google-sign-in), or `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` from [Set up Microsoft sign-in](#set-up-microsoft-sign-in). Set both pairs to offer both. Without them the backend stops at startup and says which is missing.

This starts four containers:

| Container | What it does |
| --- | --- |
| `web` | The app you open: a Next.js server. The only one with a port on the machine (`127.0.0.1:8787`). |
| `api-service` | The backend: planning, habits, Google Calendar and Outlook. Reachable only by `web`. |
| `postgres` | The database. |
| `backup` | Writes a dump of the database every day. |

Settings go in a `.env` file next to `docker-compose.yml`. `OWNER_EMAIL` marks you as the owner of the server. The owner can always sign in, decides who else may (see [Accounts](#accounts)), and is the only one who sees the People and Backups sections in Settings.

To run it under Coolify instead, see [Deploy with Coolify](#deploy-with-coolify). If you ran the earlier SQLite version, see [Moving from the SQLite version](#moving-from-the-sqlite-version) first.

## Updating

```sh
make update
```

This pulls the latest `main` and rebuilds. Each running container is only swapped for its new one once its image has built, and if the pull or a build fails the old version keeps running. Database changes that come with an update are applied when `api-service` starts. Run `make` on its own to list the other shortcuts.

If `make` is not installed: `sudo apt install make`.

## Where your data lives

Everything is in the Postgres database: every account's tasks, habits, hours, settings and Google Calendar access. Its files are in `./pgdata`, next to `docker-compose.yml`. That is an ordinary folder on the machine that the container is given access to, not a Docker-managed volume, so `docker compose down`, `down -v`, rebuilding the images and `docker system prune` do not touch it. Deleting the folder itself, or the disk failing, is what would lose it.

To keep the database and the backups somewhere else, set `HOST_PG_DIR` and `HOST_BACKUP_DIR` in `.env` to absolute paths, for example `/srv/dayloop/pgdata` and `/srv/dayloop/backups`. Stop Dayloop and move the existing folders there first; Dayloop starts with an empty database if the folder it is given is empty.

The database has a password, `POSTGRES_PASSWORD`. Nothing outside the Docker network can reach the database, so the default is safe on a machine only you use, but set your own before the first start if you prefer. It is applied once, when the database is created. Changing it afterwards in `.env` does not change the database's password, and the backend will then fail to connect. Use letters and digits only.

### Backups

The `backup` container writes a full dump of the database to `./backups` every 24 hours and keeps the newest 14 (`BACKUP_KEEP` in `.env`). It looks every hour, so a machine that was off catches up when it comes back. In Settings, the owner sees when the last backup ran and has a **Back up now** button. Other people do not see the section.

Each dump is a compressed SQL file named `dayloop-YYYYMMDD-HHMMSS.sql.gz`. It holds every account's data and Google Calendar access, so the files are readable by root only. `pgdata` and `backups` are both in `.gitignore`.

These dumps protect against a deleted or damaged database. They are on the same disk, so they do not protect against the disk failing; for that, sync `./backups` somewhere else.

To restore, stop the backend so nothing writes while the dump is loaded, load it, and start the backend again:

```sh
docker compose stop api-service
docker compose exec -T backup sh -c \
  'gunzip -c /backups/dayloop-20261201-090000.sql.gz | psql -q -v ON_ERROR_STOP=1 --single-transaction'
docker compose start api-service
```

The dump replaces what is in the database. It is loaded as one step: if anything in it fails, the database is left as it was.

## Moving from the SQLite version

Earlier versions kept everything in one SQLite file, `data/dayloop.db`. A one-time import carries it into Postgres: tasks, habits, planned and finished blocks, hours, settings and the Google sign-in. Blocks keep their calendar events, so nothing is duplicated in Google Calendar.

1. In the old app, open Settings and press **Back up now**. Copy `data/dayloop.db` somewhere safe as well.
2. Stop the old app, so it closes the database file cleanly: `docker compose down` in its folder, or **Stop** in Coolify.
3. Start the new version: `make update`, or redeploy in Coolify with the settings in [Deploy with Coolify](#deploy-with-coolify). Postgres starts empty.
4. Copy the old database into the backend's container and try the import without keeping anything:

   ```sh
   API=$(docker ps --filter name=api-service --format '{{.Names}}' | head -1)
   docker cp data/. $API:/tmp/old       # the folder that holds dayloop.db
   docker exec $API node dist/scripts/import-sqlite.js /tmp/old/dayloop.db --dry-run
   ```

   It prints how many rows it read and wrote for each table. A dry run does the whole import, checks it and undoes it.
5. Run it for real, with the same command without `--dry-run`.
6. Open the app. Check the counts the import printed against the Tasks and Habits tabs, and check that Settings still shows Google as connected. The plan is rebuilt within 5 minutes, or at once with **Replan now**.
7. Leave the old `data/` folder where it is for a few weeks.

The import reads a copy of the file and never writes to the original. It refuses to run if you already have data in the new version; `--force` replaces that data. If the counts written do not match the counts read, or a block would end up on a different task, it keeps nothing and says so.

It expects the database as the last SQLite release left it. If it reports a missing column, start that release once so it upgrades the file, then import again.

To go back: stop the new version and start the previous one again (the commit before this change). It uses `data/`, which the new version never writes to.

## Accounts

Each person has their own account, with their own tasks, habits, hours, settings and calendar. Nobody sees anyone else's, the owner included.

- **Signing in** is with Google or Microsoft, a button for each that is set up. The same step connects the person's calendar: Google Calendar for Google, Outlook for Microsoft. There are no passwords, and Dayloop sends no email.
- **One way in for each address.** Whichever a person uses first is theirs. If they later try the other, Dayloop tells them which to use and changes nothing.
- **Who can join** is up to the owner. In Settings, under **People**, add the address of the Google or Microsoft account someone will sign in with, then tell them and give them the link. Anyone else who tries is turned away, nothing is saved about them, and Dayloop keeps none of the access it was just given (Google's it hands back; Microsoft has no way for an app to do that, so it is dropped).
- **The owner** is the account with the `OWNER_EMAIL` address. It needs no invite. The owner can remove a member, which deletes all of that member's data.
- **Leaving.** A member can delete their own account in Settings. The calendar Dayloop made stays in their Google or Microsoft account for them to delete or keep. A Microsoft user also removes Dayloop's access themselves, at https://account.microsoft.com/privacy/app-access (personal) or https://myapps.microsoft.com (work or school).
- **Sessions** last 30 days from when they were last used. Settings lists the browsers you are signed in on, and has **Sign out everywhere**.

A new account starts with the default hours and with the time zone of the browser it first opens in.

### On the public internet

Sign-in is the only gate, so the things around it are kept tight:

- The backend has no published port. The browser talks only to the web app, which holds the session token in a cookie that scripts cannot read (`HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` prefix) and passes it on to the backend. The backend checks it on every request, and stores only a hash of it.
- Changes need a header that another website cannot send, as well as the cookie.
- Sign-in attempts are limited for each visitor, and everything else for each account.
- Pages are sent with `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: frame-ancestors 'none'` and, over HTTPS, `Strict-Transport-Security`. `robots.txt` asks search engines to stay out.

Calendar tokens are stored in the database as they are, not encrypted. Google's are narrow in what they allow (see [Set up Google sign-in](#set-up-google-sign-in)); Microsoft's are not (see [Set up Microsoft sign-in](#set-up-microsoft-sign-in)). Treat the database and its backups as private.

## Reach it from your phone

Give Dayloop a domain with HTTPS (see [Deploy with Coolify](#deploy-with-coolify)), open it in Safari, sign in, and use Share > Add to Home Screen.

`BASE_URL` must be exactly the address people open, `https://` included. Sign-in and its cookies are tied to that one address: Google and Microsoft send people back to it, and a session made there does not exist anywhere else. So if you used to open Dayloop at a Tailscale address, that address stops being a way in once `BASE_URL` is the domain.

A domain means the machine accepts traffic from the internet. A tunnel such as Cloudflare Tunnel does that without opening ports 80 and 443 on your router.

## Deploy with Coolify

The same `docker-compose.yml` runs under [Coolify](https://coolify.io), which then builds the images, shows logs and health, and restarts or redeploys Dayloop from its dashboard.

1. In Coolify, add a new resource to a project from a **Public Repository**, paste this repository's URL and pick the branch.
2. Choose **Docker Compose** as the build pack (newer versions call it Build strategy: Compose). Leave Base Directory as `/` and the Compose location as `/docker-compose.yml`.
3. Under **Domains**, give the `web` service your domain with `https://`, on port 3000: `https://dayloop.example.com:3000`. Coolify's proxy then serves it with a certificate. Leave the other services without a domain: only `web` is meant to be reached. Do this last when moving an existing install; see [Moving to accounts](#moving-to-accounts).
4. Under **Environment Variables**, Coolify lists the names from `docker-compose.yml` with their defaults. Set:

   | Name | Value |
   | --- | --- |
   | `HOST_PG_DIR` | `/srv/dayloop/pgdata` |
   | `HOST_BACKUP_DIR` | `/srv/dayloop/backups` |
   | `BASE_URL` | The domain, exactly as people open it: `https://dayloop.example.com` |
   | `OWNER_EMAIL` | The address you sign in with. Required. |
   | `POSTGRES_PASSWORD` | Letters and digits of your choosing, before the first deploy |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud Console |
   | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | From Microsoft Entra. One of the two pairs is required |

   The two folders are created on first deploy. Giving them absolute paths keeps the database out of Coolify's own working folder, so deleting the resource in Coolify does not take your data with it. Reading these names needs Coolify 4.7.7 or newer.
5. Deploy. The resource shows as healthy a few seconds after the containers start.

Press **Redeploy** in Coolify after a push, or set up its GitHub webhook now that the machine has a public address.

The backend limits sign-in attempts by the visitor's address. It gets that address from the web app, which reads the last entry of the `X-Forwarded-For` header that Coolify's proxy writes. Behind a tunnel or another proxy in front of Coolify's, that entry is the tunnel's address unless Coolify's proxy is told to trust it, and all visitors then share one limit of 30 sign-in attempts in 10 minutes.

If this resource ran the SQLite version, `HOST_DATA_DIR` is no longer used. Keep the folder it pointed at until you have followed [Moving from the SQLite version](#moving-from-the-sqlite-version), where `data/` is that folder. Old `.db` backups in `HOST_BACKUP_DIR` are left alone; the new dumps are written beside them.

## Set up Google sign-in

One-time setup in [Google Cloud Console](https://console.cloud.google.com/). The same OAuth client signs people in and reaches their calendars.

1. Create a project and enable the **Google Calendar API**.
2. Under Google Auth Platform, set the app name, choose audience **External**, add your domain under **Authorized domains**, and **publish the app** (status "In production"). In Testing status Google expires calendar access every 7 days and only lets listed test users in.
3. Create an OAuth client of type **Web application**. Add the redirect URI: `BASE_URL` followed by `/oauth/callback`, for example `https://dayloop.example.com/oauth/callback`.
4. Put the client ID and secret in `.env` (or Coolify's Environment Variables) and start Dayloop.
5. Open Dayloop and choose **Continue with Google**. Sign in as the account named in `OWNER_EMAIL`.

On the **Data Access** page, check how Google classes the three calendar scopes. An app that is published but not verified shows people an "unverified app" warning to click through, and Google caps how many people can use it. That is fine for a handful of friends and family. Google's verification is the step to take if it grows.

Google lets people untick what an app may do. Someone who unticks the calendar boxes is still signed in, and Settings shows **Calendar not connected** with a button to connect it. **Disconnect** in Settings stops Dayloop using the calendar and keeps the account; signing in again does not quietly reconnect it.

### Moving to accounts

For an install from before accounts, where the app opened without signing in. Do these in order:

1. Do the Google Cloud steps above for the new address, and set `BASE_URL`, `OWNER_EMAIL`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. `OWNER_EMAIL` must be the Google account you will sign in with. Deploy. Dayloop now demands sign-in.
2. Sign in with that Google account. You land on your existing tasks, habits, hours and calendar connection. If you land on an empty Dayloop instead, or are turned away, `OWNER_EMAIL` does not match the account you signed in with: fix it and restart before going further.
3. Add other people's addresses in Settings, under **People**.
4. Only then point the public domain at it.

Dayloop then creates a calendar called "Dayloop" for its blocks. On an iPhone it shows up in Apple Calendar under that Gmail account. If it does not, tick it at https://calendar.google.com/calendar/syncselect.

What Dayloop can do with your account is deliberately limited to three things: see when you are busy (not what the events are), list your calendars so you can choose which ones block time, and manage the calendar it created. It cannot read or change your own events.

## Set up Microsoft sign-in

Optional: for people whose calendar is in Outlook. One-time setup in [Microsoft Entra](https://entra.microsoft.com). The same app registration signs people in and reaches their calendars, for personal Microsoft accounts (Outlook.com, Hotmail, Live) and work or school ones (Microsoft 365).

1. You need an Entra tenant to register an app in. Signing in to Entra with a work account uses that organization's. With a personal Microsoft account, a free Azure account comes with one, called Default Directory.
2. Under **App registrations**, choose **New registration**. Name it Dayloop. For **Supported account types**, choose **Any Entra ID Tenant + Personal Microsoft accounts**: Dayloop signs in through Microsoft's `common` endpoint, which needs both. Under **Redirect URI**, choose platform **Web** and enter `BASE_URL` followed by `/oauth/callback`, the same address as Google's, for example `https://dayloop.example.com/oauth/callback`.
3. Under **Certificates & secrets**, add a client secret. Copy its **Value** (not its Secret ID) at once: it is not shown again. Secrets expire, two years at most. Note the date: when it passes, Microsoft sign-in stops until you add a new secret and set it.
4. Under **API permissions**, add Microsoft Graph delegated permissions: `Calendars.ReadWrite`, and `openid`, `email`, `profile` and `offline_access`.
5. Under **Token configuration**, add an optional claim of type **ID**, and tick `email` and `xms_edov`. Accept if it asks to turn on the Microsoft Graph email permission. Without `xms_edov`, work and school accounts are turned away: see below.
6. Set `MICROSOFT_CLIENT_ID` (the **Application (client) ID** on the app's Overview) and `MICROSOFT_CLIENT_SECRET`, and redeploy. The sign-in page now shows **Continue with Microsoft**.
7. In Settings, under **People**, invite the address the person signs in to Microsoft with.

What people see: Microsoft's consent screen lists reading and writing their calendars and marks the app unverified (publisher verification takes a Microsoft partner account). A personal account can go ahead. Many organizations let their people approve only verified apps, so someone with a work or school account may be told they need an admin's approval, which only their organization's IT can give.

Why the wider permission: Microsoft Graph has nothing like Google's narrow calendar scopes, and `Calendars.ReadWrite` is the least that lets an app make a calendar and write to it. Dayloop holds itself to what it does with Google. It reads only when events on the calendars you tick start and end and whether they show as busy, never their titles or anything else, and it writes only to the calendar called "Dayloop" it makes (or finds, after Disconnect and Connect: Outlook allows one calendar of a name).

Why `xms_edov`: Dayloop goes by addresses, the invite list and `OWNER_EMAIL`, and a work or school account's address is a field its organization's admin can set to anything, including someone else's address. Microsoft's `xms_edov` claim says whether the domain's owner is verified, and Dayloop trusts a work or school address only when it is. A personal account's address is verified by Microsoft.

The Dayloop calendar shows up in Outlook. On an iPhone it shows in Apple Calendar when the Outlook account is added under Settings > Calendar > Accounts.

## Keep the machine on

```sh
sudo systemctl enable --now docker
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
```

Make Linux the default boot entry, and in the BIOS set the machine to power on after a power cut. `restart: unless-stopped` in the Compose file brings Dayloop back after reboots.

Stopping the containers is safe at any time: on Docker's stop signal the backend finishes requests in flight and disconnects from the database before it exits, and a planning run that was cut short is undone as a whole.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| Count a block as missed after | 15 min | Grace period after a block ends |
| Gap between blocks | 0 min | Breathing room after each block. It stops at the edge of a stretch of hours, so it never takes the start of the next one |
| Plan ahead | 14 days | How far the plan reaches |
| Finish deadline work early by | 24 h | Cushion before a deadline; see Deadlines |
| Phone alert | When it starts | Calendar notification per block |
| Time zone | from `TZ` | Zone your hours are written in |

## Development

The repository holds two apps, each with its own `package.json` and lockfile. They follow the layout and conventions of `breakdown-services`.

| Path | Role |
| --- | --- |
| `backend/` | Express and Prisma on Node 22. ES modules, tests on Node's own test runner. |
| `backend/prisma/` | The database schema and its migrations |
| `backend/src/services/` | Entry point, Express app and the router that mounts each domain |
| `backend/src/<domain>/` | One folder per domain: `router.ts` (thin), `service.ts` (a class), `types.ts`, `__tests__/` |
| `backend/src/scheduler/` | The planning algorithm. Pure function, no I/O. |
| `backend/src/plan/` | The loop: sweep missed blocks, plan, save, sync |
| `backend/src/habits/` | Turns habits into per-day and per-week task rows; progress |
| `backend/src/auth/` | Signing in with Google or Microsoft (`oauth.ts` has what the two share), and sessions |
| `backend/src/invites/`, `backend/src/users/` | The invite list, and accounts |
| `backend/src/calendar/` | The user's calendar, whichever provider: tokens, busy time with its fallback, pushing blocks as events. Each provider supplies a `CalendarApi` |
| `backend/src/google/`, `backend/src/microsoft/` | The calls to Google and to Microsoft: sign-in (`oauth.ts`), and their `CalendarApi` (`calendar.ts`) |
| `backend/src/state/` | `GET /state`, the one answer the app draws everything from |
| `backend/scripts/` | The one-time import from SQLite |
| `web/` | Next.js 16 and React 19. The app, and the `/api/*` route that passes calls on to the backend. |
| `web/src/app/` | The pages, in two groups: `(app)` for the tabs, behind sign-in, and `(auth)` for the signed-out pages. Also the stylesheet and the route handlers. |
| `web/src/proxy.ts` | Sends signed-out page requests to `/signin` (Next 16's name for middleware) |
| `web/src/components/` | The pieces of each tab, and the shared ones in `ui/` |
| `web/src/lib/` | The API client, and the pure helpers (formatting, the week chart's layout, wording) |

```sh
make run-api            # Postgres, and the backend with reload, on http://localhost:8080
make run-web            # the web app with reload, on http://localhost:3000 (needs Node 22)
make run-dev            # both
make test               # unit tests, backend and web (needs Node 22 and `npm ci` in each)
make test-integration   # backend tests against a throwaway Postgres (needs only Docker)
```

In each app, `npm run lint` and `npm run build` are the other two checks; CI runs all of them.

Signing in during development needs an OAuth client too: set `OWNER_EMAIL` and the Google or Microsoft pair in a `.env` next to `docker-compose.dev.yml`, add `http://localhost:3000/oauth/callback` to the client's redirect URIs, and copy `web/.env.example` to `web/.env.local`.

Things worth knowing before changing the backend:

- **Every row belongs to a user.** Every service method takes the user id first and every query filters on it, including look-ups by id. Each service has a test that a second user can neither see nor change the first one's data.
- **One gate.** `requireUser` in `backend/src/utils/express.ts` turns the session token into `req.userId`. It is mounted once, in `backend/src/services/router.ts`, in front of every router but the sign-in routes, so a new router is behind it without doing anything. A test walks every registered route without a session and expects 401.
- **Sign-in is tested against fakes** (`FakeOAuth` in `backend/src/__tests__/helpers.ts`), which stand in for the `OAuthProvider` interface in `backend/src/auth/oauth.ts`. The calendar service is tested against a fake `CalendarApi`, and the Microsoft Graph client against a fake `fetch`.
- **A change replans.** Every route that changes something answers with the full state, the same body as `GET /state`. The `change` helper in `backend/src/state/change.ts` does this.
- **One change at a time for each user.** The planning step is one database transaction, and changes and plans for the same user take turns (`backend/src/utils/lock.ts`). Tests pass the time in; nothing in a test reads the real clock.
- **Schema changes** go through Prisma: edit `backend/prisma/schema.prisma`, then `npm run migrate -- --name what_changed` against the development database. Commit the migration it writes. It is applied on the next start.
- **Tests** next to the code in `__tests__`. A file named `*.integration.test.ts` needs Postgres and runs under `make test-integration`; the rest are pure and run under `npm test`.

## Tested and not tested

Tested, on the machine this was built on:

- Both apps lint and build. The backend's unit tests and its database tests pass, the latter in the same Docker Compose setup CI uses. The web app's unit tests pass.
- Accounts: the sign-in rules against a fake Google and a fake Microsoft, the two ways in kept apart; every route refusing a request without a session; two accounts unable to reach each other's data over the API; owner-only routes; deleting an account. The built web app and the backend were run together and driven with `curl`: the redirect to `/signin`, the cookies, the response headers, sign-out, and the addresses of the Google step.
- The scheduling tests from the SQLite version were all carried over and pass against Postgres.
- The old and the new app were given the same tasks, habits and hours through their APIs and planned at the same moment. They produced the same plan, and every tab rendered the same in WebKit at iPhone size and in desktop Chromium, pixel for pixel, apart from the time of the last backup.
- The sheets, tag and block pickers, date and time fields, the Hours draft and the Settings form were driven in both browsers.
- `docker compose up --build` from a clean checkout: health checks, clean stops, data surviving `down` and `up`, the daily dump, **Back up now**, and restoring a dump.
- The import, against a fixture and as a dry run against a real database.

Not tested:

- A real iPhone. WebKit on Linux is the closest that could be run.
- Google against a live account: a real sign-in, the consent screen, an account that is not invited, and calendar access for a second person. The sign-in addresses were checked up to the redirect to Google.
- Microsoft against a live account, personal or work: the consent screen, the claims in a real ID token, and Outlook's answers. The Graph client is tested against answers written from Microsoft's documentation.
- Signing in from the iPhone home-screen app, and whether it stays signed in across closes.
- How the visitor's address arrives through Coolify's proxy, which the sign-in limit depends on.
- A deploy through Coolify itself. The Coolify steps follow its documentation and the previous setup.
- GitHub Actions. The workflow runs the same commands that were run by hand.
