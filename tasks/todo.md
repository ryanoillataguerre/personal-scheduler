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

# Sign in with Microsoft, and use an Outlook calendar

Branch: `feat/microsoft-sign-in`. Why: a friend's calendar is in Outlook, and Google was the only way in, so he could not use Dayloop at all.

The shape: an account signs in with Google or with Microsoft, chosen on the sign-in page, and its calendar is at the same place. One way in per account: an address that already signs in with Google is told to use Google, and the other way round. Microsoft covers personal accounts (Outlook.com, Hotmail, Live) and work or school accounts (Microsoft 365), through the `common` endpoint.

## Steps

- [x] 1. Schema: `users.microsoft_id` (tenant and object id, which outlive a re-registered app); `google_accounts` renamed `calendar_accounts` (`CalendarAccount`), rows kept. Migration written by hand as renames, so the owner's Google connection survives it
- [x] 2. Calendar module (`backend/src/calendar/`): what was GoogleService and does not depend on Google moves here: connected, saving and merging tokens, disconnect, the last error, the busy-time fallback, and pushing blocks as events. Each provider supplies a `CalendarApi`: list calendars, make Dayloop's calendar, busy time, insert, patch and delete an event. The text of an event is shared
- [x] 3. Google: `google/calendar.ts` is the Google `CalendarApi`; `google/oauth.ts` implements a shared `OAuthProvider`
- [x] 4. Microsoft: `microsoft/oauth.ts` (authorize and token addresses, ID token claims checked, token refresh), `microsoft/calendar.ts` (Graph: `/me/calendars`, `calendarView` read for times only, events in the Dayloop calendar). An address counts as verified only for personal accounts or with `xms_edov`, since Microsoft's `email` claim is otherwise unverified
- [x] 5. Sign-in: `/auth/microsoft/start` and `/callback` beside Google's; `/auth/providers` says which are set up; account lookup by the provider's id; the cross-provider refusal (`WrongProvider`); the pre-sign-in owner can be claimed only through Google
- [x] 6. State and the rest of the backend: `state.calendar` (with `provider`) replaces `state.google`; `/calendar/disconnect` replaces `/google/disconnect`; deleting an account hands back the grant where the provider has a way to; production needs `OWNER_EMAIL` and at least one complete provider
- [x] 7. Web: a button per configured provider on `/signin`; the provider kept in the `oauth` cookie; Settings' calendar card, notices, invite and account wording no longer say Google only
- [x] 8. Config and docs: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` in `.env.example` files and compose files; README section "Set up Microsoft sign-in"
- [x] 9. Tests: Microsoft sign-in rules against a fake (verified address, cross-provider refusal, new account, calendar tokens); ID token checks; Graph busy-time parsing and event body; the calendar service against a fake `CalendarApi` (sync, gone events, busy fallback); existing tests moved to the new names

## Review

What was run:

- Backend: `npm run lint`, `npm run build`, `npm test` (86). The integration tests (Prisma's engines and Docker were not reachable from this session) ran in CI on each push, 111 the last time, the new migration applied on top of the three before it.
- Web: `npm run lint`, `npm run build`, `npm test` (108).

Where the build differs from the plan:

- `listCalendars` no longer throws: a failure is kept as the calendar's error, the same one sync and busy time use, so `state` reads one error.
- An account from before sign-in can be claimed by either provider, not Google only. Microsoft drops its old Google connection in the same transaction (`CalendarService.dropAccess`), so Google tokens are never used as Microsoft's.
- The ID token's signature is not checked: it comes straight from the token endpoint over TLS, which OpenID Connect allows. Its audience, issuer (against its tenant), expiry and object id are.

An independent review of the diff found no way into another person's account and no token leak. What it raised, all fixed with tests:

- All-day Outlook events came back at midnight UTC and were read that way, a day off in Los Angeles blocking 4 PM to 4 PM. They are now whole days in the user's zone (`isAllDay`).
- A chosen Outlook calendar that was deleted or unshared failed every busy lookup. It is now left out, as Google's free/busy does.
- On a server with Microsoft only, data from before sign-in could not be claimed at all.
- The API pass-through checked the first two path parts, which a `..` part could step past. It refuses `.` and `..`.

Left as they are: Dayloop reuses any calendar named "Dayloop" the user can edit, which could be one shared with them by someone else.

Not verified here, for Ryan to check:

- A real Microsoft sign-in, personal and work: the consent screen, the claims in a real ID token (`xms_edov` above all), and Graph's real answers. The Graph client is tested against answers written from Microsoft's documentation.
- That a work account is let in at all: its organization may require an admin to approve unverified apps.
