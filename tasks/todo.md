# Typing in the line is slow

Branch: `fix/typing-lag`.

- [x] 1. Measure it: the built app, a real backend, 168 made-up calendar events and 40 tasks
- [x] 2. Letters redraw the line only, not the week and the task list
- [x] 3. Drawing the week: one clock formatter of each kind, and each event placed once
- [x] 4. Ask for the preview 0.6 s after the last letter. Chips and opened tasks do not wait

## Review

- Before: 443 ms from a letter to the screen in the middle case, 2.8 s at worst, 10 previews while typing one line. After: 5 ms, 70 ms at worst, none.
- With the processor slowed 6 times: 28 ms in the middle case.
- Enter to "Added", 0.2 s after the last letter: 1.5 s before, 0.2 s after. The server was never the slow part (a preview takes 0.06 s).
- `planDays` gave the same result as before on the same data, in four time zones.
- Not verified here: Safari, and the size of a real set of calendars.

---

# Every calendar in one week

Plan: `docs/plans/2026-12-24-feat-one-line-multi-calendar-plan.md`, the reading half of steps 2 and 3. Branch: `feat/all-calendars`.

- [x] 1. `calendar_accounts`, `calendars`, `calendar_events`: any number of accounts, and a copy of their events
- [x] 2. Google (`events.list`) and iCloud (CalDAV, repeats written out) behind one `CalendarReader`
- [x] 3. Read on the heartbeat and on Replan now. Planning uses the copy, so a tap waits on nobody
- [x] 4. `/oauth/start?link=1`: add an account without changing who is signed in
- [x] 5. Settings and the week
- [x] 6. Sign-ins encrypted

## Review

- Writing blocks to a chosen calendar is not in this. Blocks still go to the Dayloop calendar.
- #26 is not a base for this after all: its interface is about writing blocks for one account, and reading events is a different shape. Nothing here conflicts with adding Outlook as a third reader.
- iCloud was run against Radicale, a real CalDAV server, from the Settings page to the week, not against Apple. Google was run against stand-ins only.
- Dayloop's sign-in token is still stored as it is. Encrypting it would break going back a version.

---

# Speaking a task, and harder wording

Branch: `feat/voice-and-smart-timing`, on top of `feat/one-line-multi-calendar`.

- [x] 1. `voice/`: Whisper base.en on the processor, in its own container
- [x] 2. Backend: `POST /voice`, `POST /read` (OpenRouter), `helpers` in the state
- [x] 3. Web: the record button; the model asked only when the rules are unsure
- [x] 4. CI builds the voice image and has it transcribe a recording from each kind of browser
- [x] 5. README, tests

## Review

- Run here: lint, build, unit and integration tests; the voice server itself on spoken tasks in Chrome's and Safari's formats (each in under half a second on 2 cores, about 620 MB); a spoken task from the button to the plan in Chrome.
- Whisper writes "four fifteen" as 4.15. The rules read that as a time after "at" or before am/pm.
- `web`'s pass-through read every body as text, which ruins a recording. It passes bytes now.
- Not verified here: a real OpenRouter key and model, a real microphone, Safari.
- The processor and not the graphics card: the card is full with the local LLM, and base.en does not need it.

---

# One line in, scheduled: the new main screen

Plan: `docs/plans/2026-12-24-feat-one-line-multi-calendar-plan.md`, step 1. Branch: `feat/one-line-multi-calendar`.

- [x] 1. Backend: `tasks.fixed_at` (events), placed before the work and closed when they pass
- [x] 2. Backend: `POST /plan/preview`, the real planner in a transaction that is rolled back
- [x] 3. Web: `lib/parse.ts`, natural phrases to facts
- [x] 4. Web: the line, the week, tasks by priority; the other pages in a menu
- [x] 5. README, tests

## Review

- Run here: lint, build and unit tests for both; all backend integration tests against a local Postgres 16; the real web app and backend together in Chrome, at laptop and phone size.
- The browser run caught what the tests did not: the line was emptied after the save came back, so fast typing into the next task was wiped. It is emptied at once now, and put back if the save fails.
- Not verified here: Google Calendar with a real account, Safari and the iPhone home-screen app.
- The Plan and Tasks tabs, the + button and `lib/plan.ts` are gone. `/tasks` leads to the main screen.
- The week does not show the names of hours, or time kept free, as the Plan tab did. Both still apply; the Hours page shows them.

---

# Accounts with Google sign-in and an invite list

Plan: `docs/plans/2026-11-30-feat-accounts-google-sign-in-plan.md`. Branch: `feat/accounts`.

## Steps

- [x] 1. Schema: `googleSub`, `calendarSync`, `Session`, `Invite`, `zoneConfirmed`; migration `20261130210000_accounts`
- [x] 2. Auth module: `/auth/google/start`, `/auth/google/callback`, sign-out, sessions; Google calls behind `GoogleOAuth`; `pendingStates` and the old `/google/oauth/*` routes removed; expired sessions cleared on each tick
- [x] 3. `requireUser` reads the bearer token; mounted once in `services/router.ts`; `ensureOwner` no longer creates a user; production refuses to start without `OWNER_EMAIL` and the Google client
- [x] 4. Invites and members: `/invites`, `/users`, `DELETE /users/me`
- [x] 5. State: `me`, `backup` for the owner only, `zoneConfirmed`
- [x] 6. Web: cookies, `/oauth/*`, `/signin`, `/not-invited`, `/api/signout`, `proxy.ts`, `(app)` and `(auth)` route groups, Account and People cards
- [x] 7. Hardening: rate limits, response headers, HSTS over https, `robots.txt`
- [x] 8. Deployment: `docker-compose.yml`, `.env.example` files, README
- [x] 9. Tests: sign-in rules against a fake Google, every route without a session, isolation over HTTP, owner routes, deleting an account, web cookies, catch-all and proxy

## Review

What was run:

- Backend: `npm run lint`, `npm run build`, `npm test`, and `make test-integration` (97 tests, in Docker, as CI runs them).
- Web: `npm run lint`, `npm run build`, `npm test`.
- The built web app and the backend together, driven with `curl`: signed-out redirect, cookies, headers, `/api/state` 401, sign-out, the Google address `/oauth/start` redirects to, the production startup check.

What the live run caught that the unit tests did not: `proxy.ts` first answered the redirect to `/signin` with a relative `Location`, which Next refuses in a proxy (500 on every signed-out page). It now builds the address from the request, and Next sends it relative.

Where the build differs from the plan:

- `requireUser` is mounted once, in front of every router, instead of in each router. A new router is behind it without doing anything.
- The callback also takes `connect` and answers `reconsent`, for "Connect" in Settings and the second pass through Google's consent screen.
- Calendar tokens are stored only when there is a refresh token, so "connected" never means an access token that ends within the hour.
- Removing an account also removes its invite, so coming back needs a new one.
- HSTS is set in `proxy.ts`, not `next.config.ts`: `BASE_URL` is not known when the image is built.
- The session cookie is renewed on each API answer, so a browser in daily use stays signed in past 30 days, as the session does.
- There are no photos yet, so the isolation tests cover tasks, habits and blocks. Another user's block answers 400 "no longer on the plan", the same as an id that does not exist, not 404.

An independent review of the diff found no way past the gate and no cross-account access. Four things it raised were fixed, each with a test:

- An owner row from before sign-in whose address is old or mistyped now takes `OWNER_EMAIL` at startup, as one with no address already did. Before, the owner would have landed on a new empty account, and the old address could have claimed the data.
- The web app's block on the backend's own sign-in routes compared paths exactly; the backend matches them in any case. It now compares in lower case.
- The session cookie is renewed only on `GET /state`, so an answer that arrives after signing out cannot put the old token back.
- Signing in again from a browser ends the session it had, so the second pass through Google's consent screen leaves no spare session behind.

Left as they are: requests with a bad token are not rate limited (a lookup each, and a token cannot be guessed); a Google account deleted and remade with the same address gets a new id and is turned away.

Not verified here, for Ryan to check at cutover:

- A real Google sign-in, an uninvited account, and a second person's calendar.
- The iPhone home-screen app: signing in from it, and staying signed in across closes.
- How Coolify's proxy presents the visitor's address (the sign-in limit reads the last entry of `X-Forwarded-For`).

---

# Plan tab: show the calendar's busy time

Branch: `feat/plan-busy-time`. Why: a reserved block showed "Nothing planned" with no sign that a calendar event had taken it.

## Steps

- [x] 1. Backend: `PlanInfo.busy`, the calendar's busy time the plan was built around (from now to the horizon, overlaps joined), saved with the plan
- [x] 2. Web: `daySections` gives each stretch of hours the busy time inside it; the Plan tab draws it in time order with the blocks
- [x] 3. Tests: `merged`, `planNow` keeping `busy`, busy time cut to hours and days

## Review

- Web: `npm test`, `npm run lint`, `npm run build` pass.
- Backend: `npm run lint` and `npm test` pass. `npm run build` and the integration tests need the Prisma client and Docker, which the session this was written in could not get; CI runs both. The first CI run caught the import test still expecting a plan with no `busy`.
- Busy time comes from Google's free/busy answer, which has times but no event names, so the line reads "Busy on your calendar, 5:00 PM - 6:00 PM".
- It shows what the last plan used. If Google could not be reached, that is the last good answer, the same one the plan was built around.
- A plan saved before this has no busy time until the next replan (at most a heartbeat away).

---

# Plan tab: blocks as tall as the time they take

Branch: `fix/plan-block-proportions`. Why: a block's height was `minutes / 20` rem held between 3.5 and 9, and two lines of text already need 4, so everything up to 80 minutes was the same height and everything past 3 hours was too. A 30 minute block and a 1 hour block looked alike; a 3.5 hour block was barely twice as tall. Busy time and time kept free were one line whatever their length.

## Steps

- [x] 1. One scale, in CSS: `--per-min` (0.1rem a minute, 6rem an hour) times `--mins`, less the gap under the block, so two half hours stack to exactly an hour
- [x] 2. Blocks, the calendar's busy time and time kept free all set `--mins` and take their height from it
- [x] 3. Blocks under 45 minutes put the title and length on one line (`shortBlock`), since two lines no longer fit
- [x] 4. Test for `shortBlock`

## Review

- Web: `npm test`, `npm run lint`, `npm run build` pass.
- Rendered the day from Ryan's screenshot in headless Chrome with the real components and stylesheet and measured: 30 min 48px, 1 h 96px, 2 h busy 192px, 3 h 30 min 336px, each with its gap. 1.6px a minute throughout.
- The floor is half an hour's height: a 15 minute block is drawn as tall as a 30 minute one, the least that holds a line of text and a thumb.
- A block grows past its time when it has more to show: a title that wraps, tags, a deadline, or its buttons (the block under way and one waiting to be marked always show theirs).
- Not to scale, on purpose: gaps between blocks and hours with nothing planned stay closed up, so an empty afternoon is not a screen of blank space.
- Not checked on the phone itself: Chrome on Linux has no SF Rounded, so line heights on iOS may differ by a pixel or two.

---

# Navigation you can see

Branch: `fix/visible-navigation`. Reported by Ryan: no way to get to the tasks, habits or hours from the new home page.

- [x] 1. `Nav`: all six screens, always shown; top on a computer, bottom bar on a phone. Replaces the Menu button
- [x] 2. `/tasks` is a page again, with the line on it
- [x] 3. The week takes the height the top bar leaves, not a fixed guess
- [x] 4. The day headings are no longer cut off when the week is taller than the window

## Review

- Cause: the pages were behind a small "Menu" button, and on a phone the task list was 750px down, under the whole day.
- Lint, tests and build pass. Checked in Chrome at laptop and phone size. Not in Safari.

---

# Day types, and time kept for people

Branch: `feat/days-and-people`. Why: 10 to 12 hour days leave no evening by accident. The week starts from how long each day is and who gets time, and work goes around that.

- [x] 1. Kinds of day (Short, Long, Off), each with its own hours, set for a date with one tap on the Hours page or above its column in the week
- [x] 2. People: a name, how often, how long. A calendar event with the name in its title counts, and so does one tap on Seen
- [x] 3. Time kept for someone: never planned over, moves only within its week
- [x] 4. Place them: finds the open evenings and weekend afternoons for everyone short of a time
- [x] 5. A calendar event that runs into kept time is a notice with a Move button

## Review

- One-off hours win over a kind of day, and picking a kind of day replaces them. Saving the Hours page never changes which kinds were picked.
- Kinds of day are three fixed ones with editable hours. Making more was left out until someone wants one.
- Kept time is not written to a calendar yet. It shows in Dayloop only.
- A long day (to 9 PM) offers no evening. That is on purpose.

---

# Notifications: the brief, the close and what is slipping

Branch: `feat/notices`. Why: nothing told you a day had started, ended or gone wrong unless you opened the app.

- [x] 1. Web Push: a service worker, keys the server makes for itself, devices turned on in Settings
- [x] 2. Morning brief, close of the day (when that day's work ends), and the week ahead on Sunday
- [x] 3. Alerts: time with someone at risk, a deadline that won't be met, a calendar account gone quiet, a task that keeps slipping, someone overdue. Three a day at most
- [x] 4. The Review page answers for unmarked blocks where it lists them

## Review

- Plain rules word everything (`notices/words.ts`), so nothing waits for a model.
- A message is written down before it is sent and taken back if no device took it: never twice, and tried again after an outage.
- Checked: a message sent with the real library to a local HTTPS server was signed and could be decrypted with the device's keys. The service worker showed one delivered through Chrome's developer tools and opened its page.
- Not checked: Apple's and Google's push services, which need a real phone or browser profile. On an iPhone it needs the app on the Home Screen and an https address.

---

# Does the week fit, and what happens after downtime

Branch: `feat/week-fits`. Why: nothing said a week was overfull until deadlines broke, "No room" gave no reason, and a night with the machine off turned into missed blocks.

- [x] 1. Hours open against hours that have to happen, for this week and the next, on the Hours page and in the Sunday message
- [x] 2. A reason for each "No room"
- [x] 3. Blocks that ended while the server was off wait two days for an answer
- [x] 4. A task that came off the plan three times: shorter pieces, change, keep trying or let go

## Review

- The server counts as having been off when its last plan is over 30 minutes old. No extra record of uptime is kept.
- Time planned after the machine is back does not include the held blocks' minutes, so nothing is planned twice.
- The sum ignores which named block work needs. The per-task reason covers that case.

---

# Tasks from notes

Branch: `feat/notes`. Why: what gets promised in a meeting or an email slips when it has to be typed in again.

- [x] 1. `POST /read/many`: a model lists the tasks in pasted text; each is checked like a single line
- [x] 2. A list to look over, with other people's tasks unticked, before anything is added
- [x] 3. `POST /tasks/many`: all of them or none, and one replan

## Review

- No calendar content goes to the model. Only the pasted text and today's date do.
- Nothing is sent on paste. It takes a tap, with a note on where the text goes.
