# Plan: Split Dayloop into a Next.js web app and a Postgres-backed backend

Repo: `ryanoillataguerre/personal-scheduler`. Reference for structure: `Breakdown/breakdown-services` (`backend/` and `web/`).

Save this file as `docs/plans/2026-11-28-refactor-split-web-backend-postgres-plan.md`, the naming Breakdown uses.

## Context

Dayloop is a single Node package today: an Express server (`src/`, about 1,900 lines) that also serves a plain-JavaScript phone app (`public/app.js`, about 900 lines), with one SQLite file for storage through `node:sqlite`. It runs on a home Ubuntu box under Coolify, reachable only over Tailscale, and has no login.

The goal is to give it the same shape as Breakdown: a `backend/` service organized by domain with Prisma and Postgres, and a `web/` Next.js app that talks to it.

Ryan plans to make this multi-tenant with accounts, and friends already want to use it. Accounts are **not** part of this change, but every structural choice here should make them a small follow-up and not a second rewrite.

### Decisions already made by Ryan

| Question | Decision |
| --- | --- |
| Database | Prisma + Postgres, as in Breakdown |
| UI | Keep the current look. Rebuild as React components in Breakdown's folder layout; carry the existing stylesheet over. No Tailwind, no shadcn |
| Backend tooling | ESLint and Prettier with Breakdown's settings, tests in `__tests__` folders, but keep Node's test runner and ES modules. No Jest, no CommonJS |
| Delivery | One PR |

### Not in this change

- Sign-in, accounts, or exposing the app beyond Tailscale. See "Follow-up: accounts".
- New features or behavior changes. This is a like-for-like port. The parity checklist at the end is the bar.
- Splitting `GET /state` into per-resource fetches. Keep the one-call contract for now.

### Why this is being handed to Claude Code

The cloud workspace this plan was written in cannot download Prisma's engine binaries (`binaries.prisma.sh` is blocked) or pull Docker images, so migrations and database-backed tests could not be run there. Do this on a machine with Docker.

## Target layout

```
backend/
  prisma/
    schema.prisma
    migrations/
  scripts/
    import-sqlite.ts          one-time import of the old database
  src/
    services/
      api-service.ts          entry: env, shutdown handlers, start server and planner loop
      server.ts               express app: middleware, router, health check, error handler
      router.ts               mounts each domain router
    tasks/      router.ts  service.ts  types.ts  __tests__/
    habits/     router.ts  service.ts  types.ts  __tests__/
    blocks/     router.ts  service.ts
    hours/      router.ts  service.ts  hours.ts  __tests__/
    settings/   router.ts  service.ts
    state/      router.ts  service.ts            (the combined GET /state)
    plan/       router.ts  service.ts  __tests__/   (today's planner.ts)
    scheduler/  scheduler.ts  __tests__/            (pure engine, no I/O)
    google/     router.ts  service.ts               (OAuth, busy time, event sync)
    users/      service.ts
    tags/       tags.ts  __tests__/
    utils/
      express.ts  logger.ts  env.ts  prisma.ts
      errors/     CustomError, BadRequestError, NotFoundError, ... index.ts
  Dockerfile  Dockerfile.api-service.local
  .eslintrc.js  .prettierrc  .nvmrc  tsconfig.json  package.json
web/
  public/                     manifest, icons
  src/
    app/
      layout.tsx  globals.css
      page.tsx                Plan
      tasks/page.tsx  habits/page.tsx  hours/page.tsx  settings/page.tsx
      api/[...path]/route.ts  proxy to the backend
    components/
      nav/  plan/  tasks/  habits/  hours/  settings/  providers/  ui/
    contexts/StateContext.tsx
    lib/  api-server.ts  apiClient.ts  endpoints.ts  format.ts
    types/api.ts
  Dockerfile  next.config.ts  eslint.config.mjs  vitest.config.mts  package.json
docker-compose.yml  docker-compose.test.yml  Makefile
.github/workflows/ci.yml
docs/plans/
```

Each app has its own `package.json` and lockfile. No workspaces, as in Breakdown.

## Conventions to follow

Take these from breakdown-services. Read the files named before writing the equivalents.

- **Module shape:** `src/<domain>/router.ts` and `service.ts`. Services are classes named `<Domain>Service`. Routers are thin: validate, call the service, respond. See `backend/src/waitlist/`.
- **Errors:** copy `backend/src/utils/errors/` and the `errorPassthrough`, `handleValidationErrors` and `errorHandler` helpers from `backend/src/utils/express.ts`. Inside a request, throw; do not build error responses by hand. Today's `UserError` becomes `BadRequestError` or `NotFoundError`.
- **Responses:** wrap success bodies in `{ data }`. Use the error shape Breakdown's `errorHandler` produces.
- **Routes:** kebab-case, plural resources, no `/api` prefix on the backend.
- **Schema:** PascalCase singular models, camelCase fields with snake_case `@map`, PascalCase enums, uuid string ids, `createdAt` and `updatedAt`. See `.cursor/rules/database-schema-conventions.mdc`.
- **Entry point:** mirror `services/api-service.ts`, `server.ts`, `router.ts`, including graceful shutdown. Dayloop already handles SIGTERM in `src/server.ts`; keep that behavior, and disconnect Prisma instead of closing SQLite.
- **Commits:** conventional commits, `type(scope): description`.
- **Do not write summary documents** for the changes. README and this plan are the only docs.

Deliberate differences from Breakdown:

- **Node 22**, not 20. Dayloop already requires 22, and Node 20 has, as far as I know, passed end of life. Check before pinning.
- **ES modules and Node's test runner** (`tsx --test`), per the tooling decision above.
- **Prisma pinned to major 6** (`prisma@6`, `@prisma/client@6`; 6.19.3 at the time of writing) to match Breakdown's `^6.16.2`. On the day this was written `npm view prisma version` returned an 8.0 release candidate, so do not install unpinned.
- **Next 15 and React 19**, matching Breakdown's `web/`. Confirm with Ryan if he would rather take Next 16.

## Step 1: Backend scaffold

**Files:** `backend/package.json`, `tsconfig.json`, `.eslintrc.js`, `.prettierrc`, `.nvmrc`, `src/utils/*`, `src/services/*`

- Move the package into `backend/`. Scripts to match Breakdown's names: `dev`, `build`, `start` (runs `migrate:prod` then the server), `lint`, `lint:fix`, `test`, `test:integration`, `generate`, `migrate`, `migrate:prod`.
- Copy `.eslintrc.js` and `.prettierrc` from `breakdown-services/backend`. The Prettier settings (single quotes, `es5` trailing commas) will reformat every existing file; make that its own commit so the real changes stay readable.
- Add `utils/logger.ts` (Breakdown's, with the service name changed), `utils/env.ts`, `utils/prisma.ts` (one shared client), and `utils/errors/`.
- Port the CSRF guard: non-GET requests must carry `X-Dayloop: 1`. Keep it until real auth exists.

## Step 2: Prisma schema, user-scoped from the start

**File:** `backend/prisma/schema.prisma`

Every row belongs to a user. There is one user for now, but no table is global.

```prisma
enum TaskStatus  { Open Done Lapsed }
enum BlockStatus { Planned Done }
enum HabitKind   { Daily Days Hours }

model User {
  id          String    @id @default(uuid())
  email       String?   @unique
  displayName String?   @map("display_name")
  createdAt   DateTime  @default(now()) @map("created_at")
  updatedAt   DateTime? @updatedAt @map("updated_at")

  settings            UserSettings?
  googleAccount       GoogleAccount?
  tasks               Task[]
  habits              Habit[]
  plannedBlocks       Block[]
  pendingEventDeletes PendingEventDelete[]
  @@map("users")
}

model UserSettings {
  userId               String   @id @map("user_id")
  zone                 String   @default("America/Los_Angeles")
  graceMin             Int      @default(15) @map("grace_min")
  horizonDays          Int      @default(14) @map("horizon_days")
  bufferMin            Int      @default(0) @map("buffer_min")
  reminderMin          Int?     @default(0) @map("reminder_min")   // null = no alert
  busyCalendars        String[] @default(["primary"]) @map("busy_calendars")
  deadlineCushionHours Int      @default(24) @map("deadline_cushion_hours")
  hours                Json     // { weekly, overrides }, validated by hours/hours.ts
  plan                 Json?    // last PlanInfo: unscheduled, urgent, late, lastMissed
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@map("user_settings")
}

model GoogleAccount {
  userId     String  @id @map("user_id")
  tokens     Json    // OAuth tokens, including the refresh token
  calendarId String? @map("calendar_id")
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@map("google_accounts")
}

model Task {
  id            String     @id @default(uuid())
  userId        String     @map("user_id")
  title         String
  priority      Int        @default(2)
  durationMin   Int        @map("duration_min")
  doneMin       Int        @default(0) @map("done_min")
  minChunkMin   Int        @map("min_chunk_min")
  maxChunkMin   Int?       @map("max_chunk_min")
  maxPerDayMin  Int?       @map("max_per_day_min")
  allowedBlocks String[]   @default([]) @map("allowed_blocks")  // named hour blocks it may go in
  tags          String[]   @default([])
  notes         String     @default("")
  status        TaskStatus @default(Open)
  missedCount   Int        @default(0) @map("missed_count")
  dueDate       String?    @map("due_date")     // "YYYY-MM-DD", a local calendar date
  startDate     String?    @map("start_date")   // "YYYY-MM-DD"
  notBefore     DateTime?  @map("not_before")   // hold set when a block is skipped
  habitId       String?    @map("habit_id")
  periodStart   DateTime?  @map("period_start")
  periodEnd     DateTime?  @map("period_end")
  createdAt     DateTime   @default(now()) @map("created_at")
  completedAt   DateTime?  @map("completed_at")

  user          User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  habit         Habit?  @relation(fields: [habitId], references: [id])
  plannedBlocks Block[]
  @@unique([habitId, periodStart])
  @@index([userId, status])
  @@map("tasks")
}

model Block {
  id        String      @id @default(uuid())
  userId    String      @map("user_id")
  taskId    String      @map("task_id")
  start     DateTime
  end       DateTime
  status    BlockStatus @default(Planned)
  eventId   String?     @map("event_id")     // Google Calendar event
  synced    Boolean     @default(false)
  creditMin Int?        @map("credit_min")
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  task Task @relation(fields: [taskId], references: [id], onDelete: Cascade)
  @@index([userId, start])
  @@map("blocks")
}

model Habit {
  id            String    @id @default(uuid())
  userId        String    @map("user_id")
  title         String
  kind          HabitKind
  priority      Int       @default(2)
  sessionMin    Int       @default(30) @map("session_min")
  daysPerWeek   Int       @default(3) @map("days_per_week")
  weeklyMin     Int       @default(300) @map("weekly_min")
  minChunkMin   Int       @default(30) @map("min_chunk_min")
  maxPerDayMin  Int?      @map("max_per_day_min")
  allowedBlocks String[]  @default([]) @map("allowed_blocks")
  tags          String[]  @default([])
  days          Int[]     @default([])       // ISO weekdays; empty = any day
  timeFrom      String?   @map("time_from")  // "HH:MM"
  timeTo        String?   @map("time_to")
  active        Boolean   @default(true)
  createdAt     DateTime  @default(now()) @map("created_at")
  deletedAt     DateTime? @map("deleted_at")
  user  User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  tasks Task[]
  @@index([userId])
  @@map("habits")
}

model PendingEventDelete {
  id      String @id @default(uuid())
  userId  String @map("user_id")
  eventId String @map("event_id")
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, eventId])
  @@map("pending_event_deletes")
}
```

Points that are easy to get wrong:

- **`blocks` means two things today.** On a task or habit it is the list of named hour blocks it may go in; `blocks` is also the table of planned calendar blocks. The schema calls the first `allowedBlocks` and the relation `plannedBlocks`. The API keeps the field name `blocks` for the list, so map it in the DTO.
- **Habits are soft-deleted.** Today, deleting a habit leaves its finished occurrences behind with `habit_id` still set, and the Tasks tab hides anything with a `habitId`. A foreign key with `SetNull` would make those occurrences reappear as ordinary tasks. Set `deletedAt` instead and filter it out everywhere habits are listed or planned.
- **Dates versus instants.** `dueDate` and `startDate` are local calendar dates and stay strings. Everything else that was epoch milliseconds becomes `DateTime`. The scheduler keeps working in epoch milliseconds; convert at the service boundary.
- **Comma-separated lists become arrays:** `blocks`, `tags`, `days`.
- **The `kv` table goes away.** `settings`, `hours` and `plan` move to `UserSettings`; `google.tokens` and `google.calendarId` move to `GoogleAccount`.
- **`hours` stays JSON,** validated by the existing `parseHours` and `upgradeHours`. Normalizing it into rows is not worth it in this change.
- Create the first migration with `prisma migrate dev --name init`. Do not hand-write it.

## Step 3: Tenant seam

**Files:** `backend/src/utils/express.ts`, `backend/src/users/service.ts`

- Add a `requireUser` middleware that sets `req.userId`. For now it resolves the single owner user, created on first start from `OWNER_EMAIL` (optional). This middleware is the only place that will change when sign-in arrives.
- Every service method takes `userId` as its first argument, and every query filters on it. No exceptions, including lookups by id: `findFirst({ where: { id, userId } })`, never `findUnique({ where: { id } })`.
- Add an isolation test per service: create two users, write as one, assert the other sees and can change nothing. This is the proof of multi-tenant readiness.

## Step 4: Port the domain modules

Move the logic without changing behavior. Today's files map as follows.

| Today | Becomes |
| --- | --- |
| `src/scheduler.ts` | `scheduler/scheduler.ts`, unchanged apart from ids being strings |
| `src/planner.ts` | `plan/service.ts` (`PlanService`) |
| `src/habits.ts` | `habits/service.ts` |
| `src/hours.ts` | `hours/hours.ts` plus a thin `hours/service.ts` |
| `src/google.ts` | `google/service.ts` and `google/router.ts` |
| `src/tags.ts` | `tags/tags.ts` |
| `src/server.ts` | split across each `router.ts`, `services/server.ts`, `state/service.ts` |
| `src/db.ts` | deleted; Prisma replaces it |
| `src/backup.ts` | deleted; see Step 8 |

Backend routes (the web proxy adds the `/api` prefix the browser uses):

```
GET    /state
POST   /plan/replan
POST   /tasks              PATCH /tasks/:id        DELETE /tasks/:id
POST   /tasks/:id/done     POST  /tasks/:id/reopen
POST   /blocks/:id/done    POST  /blocks/:id/skip
POST   /habits             PATCH /habits/:id       DELETE /habits/:id
POST   /habits/:id/pause   POST  /habits/:id/resume
PUT    /hours              PUT   /settings
GET    /google/oauth/start GET   /google/oauth/callback
POST   /google/disconnect
GET    /healthcheck
```

Keep today's contract: every mutation replans and answers with the full state, the same body as `GET /state`. JSON keeps instants as epoch milliseconds and statuses as lowercase strings (`open`, `done`, `lapsed`, `planned`), so the web types match what `app.js` consumes today. The only contract changes are string ids and the `{ data }` wrapper.

Things that need care in the port:

- **The planner becomes async.** `planNow` is synchronous inside one SQLite transaction today. With Prisma, run the whole planning step in one interactive `$transaction`, and keep a per-user in-memory lock so two replans for the same user never interleave. The current "one running, one queued" logic in `replan()` becomes per user.
- **Module-level state in `google.ts` must become per user:** `busyCache`, `lastError`, `pendingStates`. The OAuth `state` parameter must identify the user it was issued for.
- **The planner loop iterates users.** Today one timer replans every 5 minutes. Loop over users with data; one user's failure must not stop the rest.
- **The time zone is per user** (`UserSettings.zone`), with `TZ` only as the default for a new user.
- **Google redirect path.** The OAuth client is registered with `BASE_URL/oauth/callback`. Keep that URL working (Step 6) so nothing has to change in Google Cloud Console.

## Step 5: Tests

**Files:** `backend/src/**/__tests__/*.test.ts`, `backend/docker-compose.test.yml`

The 64 existing tests are the specification for scheduling behavior. Port all of them.

- **Pure tests need no database:** `scheduler`, `hours`, `tags`. `npm test` runs these.
- **Database tests** (`plan`, `habits`): run against a throwaway Postgres from `docker-compose.test.yml`, as Breakdown's integration tests do. `npm run test:integration` runs these. They already pass a fixed `now` into `planNow`; keep that, and never read the real clock in a test.
- `test/migrate.test.ts` and `test/backup.test.ts` have no equivalent. Replace the first with a test of the import script (Step 9).
- Add the isolation tests from Step 3.

## Step 6: Web app

**Files:** everything under `web/`

- **Scaffold** to match `breakdown-services/web`: App Router under `src/app`, `@/*` path alias, `output: 'standalone'`, ESLint flat config extending `next/core-web-vitals` and `next/typescript`, vitest for unit tests.
- **Styling:** move `public/styles.css` to `src/app/globals.css` and keep the class names, so the port cannot drift visually. System fonts as today; do not add `next/font`.
- **Routes:** the hash tabs become real routes: `/` (Plan), `/tasks`, `/habits`, `/hours`, `/settings`.
- **Talking to the backend:** the browser only ever calls same-origin `/api/*`. Add one catch-all handler, `src/app/api/[...path]/route.ts`, that forwards to `API_URL` using a `serverRequest` helper in `lib/api-server.ts`. This is Breakdown's proxy pattern with one handler in place of one file per endpoint. The backend is then never exposed outside the Docker network, and no `NEXT_PUBLIC_*` build arguments are needed.
- **OAuth:** add rewrites in `next.config.ts` so `/oauth/start` and `/oauth/callback` reach the backend's `/google/oauth/*`.
- **Client API layer:** `lib/apiClient.ts` (fetch wrapper: sets `X-Dayloop`, unwraps `{ data }`, throws `APIError` with the server's message) and `lib/endpoints.ts` (`api.tasks.create(...)` and so on), named as in Breakdown.
- **State:** a client `StateContext` holds the last state, refreshes every 60 seconds and when the tab becomes visible, and exposes `act()`, which runs a mutation, stores the returned state and shows a toast. Pages are client components that read the context.
- **Types:** `types/api.ts` mirrors the backend DTOs.
- **Pure helpers** from `app.js` (`dur`, `dayKey`, `dayName`, `shortDate`, `clockText`, `hhmm`, `timeOptions`, `daysText`, the week chart's layout math) go in `lib/format.ts` with vitest tests.
- **PWA:** manifest and icons in `web/public`; theme color and the Apple web-app tags through `metadata` and `viewport` in `layout.tsx`.

Component map from `public/app.js`:

| `app.js` | Component |
| --- | --- |
| tab bar, `+` button | `components/nav/BottomNav.tsx`, `AddButton.tsx` |
| `planView`, `blockHtml`, `notices` | `components/plan/BlockCard.tsx`, `Notices.tsx` |
| `tasksView`, `taskSheet` | `components/tasks/TaskRow.tsx`, `TaskSheet.tsx` |
| `habitsView`, `habitSheet` | `components/habits/HabitRow.tsx`, `HabitSheet.tsx` |
| `hoursView`, `rangesHtml`, `weekChart` | `components/hours/DayEditor.tsx`, `RangeRow.tsx`, `WeekChart.tsx` |
| `settingsView` | `components/settings/*` |
| `blockPicker`, `tagPicker`, `tagFilterBar`, `timeOptions`, `dateField`, sheet, toast | `components/ui/BlockPicker.tsx`, `TagPicker.tsx`, `TagFilterBar.tsx`, `TimeSelect.tsx`, `DateField.tsx`, `Sheet.tsx`, `Toast.tsx` |

Lessons already paid for; do not regress them:

- **Time fields are `<select>` menus in 15-minute steps, and date fields have a Clear button.** iOS gives no reliable way to empty a native date or time input. Do not swap in native time inputs.
- **A sheet's form state is local** and initialized when it opens. A background state refresh must not reset a form someone is typing in.
- **Enter in the "New tag" field adds a tag** and must not submit the sheet. Text still in that field at save is taken as a tag.
- **The Hours tab edits a draft.** The week chart draws from the draft, and nothing is sent until Save.
- **A habit's two times go together:** choosing a start fills in an end; clearing either clears both.

## Step 7: Docker and Coolify

**Files:** `docker-compose.yml`, `backend/Dockerfile`, `backend/Dockerfile.api-service.local`, `web/Dockerfile`

Services:

- `postgres`: `postgres:17`, health check with `pg_isready`, data in `${HOST_PG_DIR:-./pgdata}` as a bind mount so removing containers never removes data.
- `api-service`: built from `backend/Dockerfile` (two stages, as Breakdown's). Not published on the host. Starts with `prisma migrate deploy`, then the server.
- `web`: built from `web/Dockerfile` (Breakdown's standalone build). Published as `127.0.0.1:8787:3000`, so the Tailscale Serve address and `BASE_URL` do not change.
- `backup`: see Step 8.

The backend's health endpoint becomes `/healthcheck`, as in Breakdown; update the Dockerfile `HEALTHCHECK`, which calls `/healthz` today, and give `web` one too.

Keep what the current compose file does for Coolify: every setting as `${NAME:-default}`, no domain assigned, nothing bound beyond localhost. Add `POSTGRES_PASSWORD` with a local default and note in the README that it should be set in Coolify.

For local development, add `Dockerfile.api-service.local` and the Makefile targets Breakdown has (`run-api`, `run-web`, `run-dev`, `stop-all`, `rebuild`). Keep `make update`.

## Step 8: Backups

`src/backup.ts` copies the SQLite file and cannot carry over.

- Add a `backup` service that uses the same `postgres:17` image and runs a small loop: `pg_dump` to `/backups/dayloop-YYYYMMDD-HHMMSS.sql.gz` on start if the newest dump is over 24 hours old, then daily, keeping the newest `BACKUP_KEEP`.
- Mount the backups folder read-only into `api-service` so Settings can still show when the last backup ran.
- Replace the "Back up now" button with `make backup`, or keep the button by installing a matching `pg_dump` in the backend image. **Ask Ryan which.**
- Document restore in the README: `gunzip -c <file> | psql`.

## Step 9: One-time import of the existing data

**File:** `backend/scripts/import-sqlite.ts`

Ryan uses this app daily; his tasks, habits, hours and Google connection must survive.

- Read the old `dayloop.db` read-only with `node:sqlite`.
- Create the owner user, then insert everything under that user: new uuids with a map from old integer ids so `Block.taskId` and `Task.habitId` stay linked; epoch milliseconds to `DateTime`; comma lists to arrays; `kv` rows to `UserSettings` and `GoogleAccount`.
- Carry over `event_id` and `synced` on blocks and the `pending_deletes` rows. Without them the first sync would create duplicate calendar events.
- Refuse to run if the target user already has data, unless `--force`. Support `--dry-run`.
- Print row counts read and written per table, and exit non-zero on any mismatch.
- Test it against a fixture database that includes habit occurrences, done blocks, tags, a deadline, a start date and saved hours.

Older databases have a `location` column in place of `blocks`; the current app renames it on startup, so assume the current schema and say so in the script's header.

## Step 10: CI and docs

- `.github/workflows/ci.yml`: for `backend`, lint, build, unit tests, integration tests with a Postgres service; for `web`, lint, build, vitest.
- Rewrite `README.md` for the new layout: run, update, where data lives, backups and restore, Coolify, the cutover steps, and the existing feature sections (hours and named blocks, habits, deadlines, start dates, tags), which stay accurate.
- Optional: copy `CLAUDE.md` from breakdown-services so the same workflow rules apply here.

## Cutover on the home box

1. In the running app, Settings, **Back up now**. Copy `data/dayloop.db` somewhere safe as well.
2. Deploy the new stack. Postgres starts empty; `api-service` applies migrations.
3. Run the import once, along the lines of `docker compose run --rm -v <old data dir>:/old api-service node dist/scripts/import-sqlite.js /old/dayloop.db`. Settle the exact command when the script exists and put it in the README.
4. Open the app. Check the counts the script printed against the Tasks and Habits tabs, and check that Settings still shows Google as connected.
5. Leave the old `data/` folder untouched for a few weeks.

Rollback: redeploy the previous commit. The old compose file mounts `./data`, which the new stack never writes to.

## Verification

Per CLAUDE.md, nothing is done until it is shown to work.

- `npm run lint`, `npm run build`, `npm test`, `npm run test:integration` in `backend`; `npm run lint`, `npm run build`, `npm test` in `web`.
- `docker compose up --build` from a clean checkout reaches a healthy state, and the app loads at `http://localhost:8787`.
- The import script run against a copy of the real database: counts match, and no duplicate calendar events appear after the first sync.
- The parity checklist below, on an iPhone as well as a desktop browser.

### Parity checklist

Scheduling
- [ ] Tasks are placed by priority, oldest first within a priority, into the earliest time that fits
- [ ] No piece is shorter than the smallest piece, and no leftover shorter than it is stranded
- [ ] Calendar busy time is avoided; the gap-between-blocks setting is respected
- [ ] A block unmarked past the grace period is removed and planned again; the missed count goes up
- [ ] "Not now" holds the task until the skipped block would have ended
- [ ] "Done already" on a future block records it as just finished and counts toward that day
- [ ] A deadline at risk moves the task ahead of everything; earliest deadline first; late tasks are flagged
- [ ] The deadline cushion setting changes when that happens
- [ ] A start date holds a task until that day; one beyond the horizon waits without a "no room" notice

Hours and blocks
- [ ] Weekly hours, one-off days, named blocks, the strict switch
- [ ] A task or habit limited to named blocks only lands in them; several picked means any of them
- [ ] Work with nothing picked stays out of strict blocks
- [ ] The week chart draws the current week, applies one-off days, marks today and now, and previews unsaved edits

Habits
- [ ] Every day, days a week, hours a week with smallest piece and most-in-one-day
- [ ] Missed sittings retry within the day or week, then lapse; nothing carries over
- [ ] First-week proration, counted in the days the habit can still be done on
- [ ] Only-on-these-days, and only-between times that work outside working hours and ignore block names
- [ ] Pause, resume, delete; editing carries to open occurrences only

Everything else
- [ ] Tags: add on create, edit later, pills on rows and blocks, filter on Tasks and Habits
- [ ] Google: connect, choose busy calendars, events created, moved and deleted, tags and due date in the description, disconnect
- [ ] Settings save and replan
- [ ] Clearing a deadline, a start date and a habit's times all work on an iPhone
- [ ] The home-screen icon still opens the app

## Risks

- **Rewriting a working app in one PR.** The tests and the checklist are the safety net; port the tests before the code they cover.
- **Sync to async in the planner.** Races that SQLite's single transaction made impossible become possible. The per-user lock plus one transaction per plan is the guard.
- **Time handling.** Epoch milliseconds to `DateTime` and back, user time zones, and DST. The existing DST test in the hours tests must keep passing.
- **The import.** A wrong id mapping silently detaches blocks from tasks. Hence the count checks and the fixture test.
- **Calendar duplicates** if `eventId` is dropped anywhere in the import.

## Follow-up: accounts and friends

Not in this PR. Write a separate plan. What this change sets up, and what is still open:

- **Sign-in.** Google sign-in is the natural fit, since users already grant Google Calendar access; one consent could do both. Breakdown's `utils/jwt.ts` and `auth/` are the pattern to mirror. Only `requireUser` should need to change.
- **Reachability.** The app lives on a home PC behind Tailscale. Friends cannot reach it without being added to the tailnet, a public tunnel, or moving it to a host. This is a hosting decision before it is a code one.
- **Google verification.** The calendar scopes are sensitive. An unverified OAuth app shows a warning screen and is capped on users; check Google's current limits before inviting people.
- **Token storage.** Refresh tokens sit in the database in plain form today. Encrypt them at rest before holding other people's.
- **Per-user limits.** The planner loop runs every user every five minutes in one process. Fine for a handful of people; it becomes a job queue beyond that.
- **Account basics:** invitations or a waitlist, data export and deletion, rate limiting.

## Questions for Ryan before starting

1. **Ids:** switch to uuid strings as in Breakdown (this plan assumes yes)?
2. **"Back up now":** drop the button for `make backup`, or keep it by putting `pg_dump` in the backend image?
3. **Next version:** 15 to match Breakdown, or 16?
4. **Postgres data under Coolify:** which host folder for `HOST_PG_DIR`?