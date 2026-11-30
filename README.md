# Dayloop

A small self-hosted scheduler. You give it tasks; it places them into your working hours by priority, writes them to Google Calendar, and puts anything you miss back in the queue.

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

1. Free time is your hours minus busy time on the Google calendars you pick.
2. Tasks are placed in priority order, oldest first within a priority, each into the earliest free time that fits. No piece is shorter than the task's smallest piece.
3. A block that ends without being marked done gets a grace period (15 minutes by default). After that it counts as missed: it is removed and its time is planned again, later the same day if hours remain, otherwise the next day you have hours. A record of each missed or skipped block is kept in the database (`block_outcomes`: what it was, when it was planned for, and whether it was missed or skipped). Nothing in the app shows it yet; it is there for a review screen to read.
4. Only the difference is pushed to Google Calendar, so blocks that did not move keep their events. After a change you make in the app, the app gets its answer as soon as the plan is saved and the calendar is updated just after.

In the app, a block under way offers **Done**, **Did part** and **Not now**.

- **Done** is one tap, and its toast has Undo. When the block uses up the time a task was given, Dayloop first asks whether the task is finished or needs more time (30 min, 1 h or 2 h); the extra is added to the task and planned.
- **Did part** asks how much. That much counts as done, and the rest is planned again after the block would have ended.
- **Not now** asks when the work should come back: later today (after the block would have ended), tomorrow, or a day you pick. A habit can only move inside its own day or week, so a daily habit skips straight to later today.

## Run it

Needs Docker with the Compose plugin.

```sh
docker compose up -d --build
```

Open http://localhost:8787 on the machine.

This starts four containers:

| Container | What it does |
| --- | --- |
| `web` | The app you open: a Next.js server. The only one with a port on the machine (`127.0.0.1:8787`). |
| `api-service` | The backend: planning, habits, Google Calendar. Reachable only by `web`. |
| `postgres` | The database. |
| `backup` | Writes a dump of the database every day. |

Settings such as the time zone and the Google sign-in go in a `.env` file next to `docker-compose.yml`. Copy `.env.example` to `.env` to start one; without it the defaults in `docker-compose.yml` apply. Set `OWNER_EMAIL` to your own address: it marks you as the owner of the server, which today only decides who sees the Backups section in Settings.

To run it under Coolify instead, see [Deploy with Coolify](#deploy-with-coolify). If you ran the earlier SQLite version, see [Moving from the SQLite version](#moving-from-the-sqlite-version) first.

## Updating

```sh
make update
```

This pulls the latest `main` and rebuilds. Each running container is only swapped for its new one once its image has built, and if the pull or a build fails the old version keeps running. Database changes that come with an update are applied when `api-service` starts. Run `make` on its own to list the other shortcuts.

If `make` is not installed: `sudo apt install make`.

## Where your data lives

Everything is in the Postgres database: tasks, habits, hours, settings and the Google sign-in. Its files are in `./pgdata`, next to `docker-compose.yml`. That is an ordinary folder on the machine that the container is given access to, not a Docker-managed volume, so `docker compose down`, `down -v`, rebuilding the images and `docker system prune` do not touch it. Deleting the folder itself, or the disk failing, is what would lose it.

To keep the database and the backups somewhere else, set `HOST_PG_DIR` and `HOST_BACKUP_DIR` in `.env` to absolute paths, for example `/srv/dayloop/pgdata` and `/srv/dayloop/backups`. Stop Dayloop and move the existing folders there first; Dayloop starts with an empty database if the folder it is given is empty.

The database has a password, `POSTGRES_PASSWORD`. Nothing outside the Docker network can reach the database, so the default is safe on a machine only you use, but set your own before the first start if you prefer. It is applied once, when the database is created. Changing it afterwards in `.env` does not change the database's password, and the backend will then fail to connect. Use letters and digits only.

### Backups

The `backup` container writes a full dump of the database to `./backups` every 24 hours and keeps the newest 14 (`BACKUP_KEEP` in `.env`). It looks every hour, so a machine that was off catches up when it comes back. In Settings, the owner sees when the last backup ran and has a **Back up now** button. Other people do not see the section.

Each dump is a compressed SQL file named `dayloop-YYYYMMDD-HHMMSS.sql.gz`. It includes your Google sign-in, so the files are readable by root only. `pgdata` and `backups` are both in `.gitignore`.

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

## Reach it from your phone

Dayloop has no login. Do not expose it to the internet or your LAN; the Compose file binds it to the machine itself, and Tailscale makes it reachable from your own devices only.

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale serve --bg 8787
```

`tailscale serve` prints an address like `https://yourbox.your-tailnet.ts.net`. It needs MagicDNS and HTTPS certificates turned on in the Tailscale admin console. Install Tailscale on the phone, open that address in Safari, and use Share > Add to Home Screen.

Set `BASE_URL` in `.env` to that address, then `docker compose up -d` again.

## Deploy with Coolify

The same `docker-compose.yml` runs under [Coolify](https://coolify.io), which then builds the images, shows logs and health, and restarts or redeploys Dayloop from its dashboard.

1. In Coolify, add a new resource to a project from a **Public Repository**, paste this repository's URL and pick the branch.
2. Choose **Docker Compose** as the build pack (newer versions call it Build strategy: Compose). Leave Base Directory as `/` and the Compose location as `/docker-compose.yml`.
3. Leave **Domains** empty for every service. Dayloop has no login, and a domain would route it through Coolify's proxy, which listens on every network interface. The Compose file already publishes port 8787 to the machine itself, which is all Tailscale Serve needs.
4. Under **Environment Variables**, Coolify lists the names from `docker-compose.yml` with their defaults. Set:

   | Name | Value |
   | --- | --- |
   | `HOST_PG_DIR` | `/srv/dayloop/pgdata` |
   | `HOST_BACKUP_DIR` | `/srv/dayloop/backups` |
   | `BASE_URL` | Your Tailscale address, as in the section above |
   | `OWNER_EMAIL` | Your email address |
   | `POSTGRES_PASSWORD` | Letters and digits of your choosing, before the first deploy |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud Console, or leave empty |

   The two folders are created on first deploy. Giving them absolute paths keeps the database out of Coolify's own working folder, so deleting the resource in Coolify does not take your data with it. Reading these names needs Coolify 4.7.7 or newer.
5. Deploy. The resource shows as healthy a few seconds after the containers start.

Coolify cannot be told about new commits by GitHub while the machine is reachable only over Tailscale, so pushing does not deploy by itself. Press **Redeploy** in Coolify after a push.

If this resource ran the SQLite version, `HOST_DATA_DIR` is no longer used. Keep the folder it pointed at until you have followed [Moving from the SQLite version](#moving-from-the-sqlite-version), where `data/` is that folder. Old `.db` backups in `HOST_BACKUP_DIR` are left alone; the new dumps are written beside them.

## Connect Google Calendar

One-time setup in [Google Cloud Console](https://console.cloud.google.com/):

1. Create a project and enable the **Google Calendar API**.
2. Under Google Auth Platform, set the app name, choose audience **External**, and **publish the app** (status "In production"). In Testing status Google expires the sign-in every 7 days. No verification is needed for your own use; you will click through an "unverified app" warning once.
3. Create an OAuth client of type **Web application**. Add the redirect URI shown in Dayloop's Settings tab: `BASE_URL` followed by `/oauth/callback`.
4. Put the client ID and secret in `.env` and run `docker compose up -d`.
5. In Dayloop, open Settings and choose **Connect Google Calendar**. Sign in as the account whose calendar you use.

Dayloop then creates a calendar called "Dayloop" for its blocks. On an iPhone it shows up in Apple Calendar under that Gmail account. If it does not, tick it at https://calendar.google.com/calendar/syncselect.

What Dayloop can do with your account is deliberately limited to three things: see when you are busy (not what the events are), list your calendars so you can choose which ones block time, and manage the calendar it created. It cannot read or change your own events.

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
| `backend/src/google/` | Sign-in, busy time, calendar events |
| `backend/src/state/` | `GET /state`, the one answer the app draws everything from |
| `backend/scripts/` | The one-time import from SQLite |
| `web/` | Next.js 16 and React 19. The app, and the `/api/*` route that passes calls on to the backend. |
| `web/src/app/` | One page per tab, the stylesheet, and the route handlers |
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

Things worth knowing before changing the backend:

- **Every row belongs to a user.** There is one user today, the owner, and no sign-in. Every service method takes the user id first and every query filters on it, including look-ups by id. `requireUser` in `backend/src/utils/express.ts` is the one place that decides whose data a request works on, and so the one place that changes when sign-in arrives. Each service has a test that a second user can neither see nor change the first one's data.
- **A change replans.** Every route that changes something answers with the full state, the same body as `GET /state`. The `change` helper in `backend/src/state/change.ts` does this.
- **One change at a time for each user.** The planning step is one database transaction, and changes and plans for the same user take turns (`backend/src/utils/lock.ts`). Tests pass the time in; nothing in a test reads the real clock.
- **Schema changes** go through Prisma: edit `backend/prisma/schema.prisma`, then `npm run migrate -- --name what_changed` against the development database. Commit the migration it writes. It is applied on the next start.
- **Tests** next to the code in `__tests__`. A file named `*.integration.test.ts` needs Postgres and runs under `make test-integration`; the rest are pure and run under `npm test`.

## Tested and not tested

Tested, on the machine this was built on:

- Both apps lint and build. The backend's unit tests and its database tests pass, the latter in the same Docker Compose setup CI uses. The web app's unit tests pass.
- The scheduling tests from the SQLite version were all carried over and pass against Postgres.
- The old and the new app were given the same tasks, habits and hours through their APIs and planned at the same moment. They produced the same plan, and every tab rendered the same in WebKit at iPhone size and in desktop Chromium, pixel for pixel, apart from the time of the last backup.
- The sheets, tag and block pickers, date and time fields, the Hours draft and the Settings form were driven in both browsers.
- `docker compose up --build` from a clean checkout: health checks, clean stops, data surviving `down` and `up`, the daily dump, **Back up now**, and restoring a dump.
- The import, against a fixture and as a dry run against a real database.

Not tested:

- A real iPhone. WebKit on Linux is the closest that could be run.
- Google Calendar against a live account. The sign-in addresses were checked up to the redirect to Google, and the code that talks to Google is the SQLite version's, moved to keep its state for each user.
- A deploy through Coolify itself. The Coolify steps follow its documentation and the previous setup.
- GitHub Actions. The workflow runs the same commands that were run by hand.
