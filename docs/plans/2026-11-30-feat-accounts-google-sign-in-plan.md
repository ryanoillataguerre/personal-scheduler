# Plan: Accounts with Google sign-in and an invite list

Repo: `ryanoillataguerre/personal-scheduler`. Save as `docs/plans/2026-11-30-feat-accounts-google-sign-in-plan.md`.

## Context

Dayloop has no sign-in. Anyone who opens the URL sees Ryan's data, because `requireUser` in `backend/src/utils/express.ts` sets every request to the owner. That was safe while the app was reachable only over Tailscale. Ryan now wants friends to have their own accounts and to reach Dayloop on a public domain.

The split (PR #11) already did the data half of this:

- Every table has `userId`, and every service takes a user id and filters on it.
- `PlanService.replanAll()` already loops over users.
- Google tokens, settings, hours and the plan are stored per user.

What is missing is identity: knowing who is asking. This plan adds that and nothing else.

### Decisions (made by Ryan)

| Question | Decision |
| --- | --- |
| Sign-in | Google only. One Google step signs a person in and connects their calendar. |
| Who can join | Invite list. Only email addresses the owner has added can create an account. |
| Reach | Public domain with HTTPS through Coolify. Sign-in is the only gate. |

### Terms

- **Owner:** the person who runs the server (Ryan). Found as today, through `OWNER_EMAIL` and `UsersService.ownerId()`.
- **Member:** any other account.
- **Session:** one signed-in browser.

### Not in this change

- Email and password sign-in, or any email sending.
- Sharing tasks or calendars between accounts.
- Billing, plans, usage limits.
- Encrypting Google tokens in the database. See "Later".

## How sign-in works

The browser only ever talks to the web app. The backend stays unreachable from outside, as today.

1. A signed-out visitor is sent to `/signin`, which has one button: "Continue with Google".
2. `/oauth/start` (web) asks the backend for a Google address and a random `state`. Web stores `state` in a short-lived cookie and redirects to Google.
3. Google sends the person back to `/oauth/callback` (web). Web checks that `state` matches the cookie, then posts the `code` to the backend.
4. The backend exchanges the code, verifies the ID token, and reads `sub`, `email` and `email_verified`.
5. The backend finds the account or creates it (rules below), stores the calendar tokens, creates a session, and returns the session token.
6. Web sets the session cookie and redirects to `/`.
7. On every later request, web reads the cookie and passes the token to the backend as `Authorization: Bearer <token>`. `requireUser` turns it into `req.userId`.

Binding `state` to a cookie in the visitor's own browser replaces today's in-memory `pendingStates` map, which is keyed by a user id that no longer exists before sign-in.

### Who gets an account

In this order:

1. A user with this Google `sub` exists: sign them in.
2. A user with this email exists and has no `sub` yet: attach the `sub` and sign them in. This is how Ryan claims his existing data on first sign-in, through `OWNER_EMAIL`.
3. The email is on the invite list: create the user (with default settings and hours, through `UsersService.create`), mark the invite accepted, sign them in.
4. Otherwise: create nothing, revoke the token Google just issued, and show a page that says this Google account is not on the invite list and names the address, so they can ask the owner to add it.

Refuse any sign-in where `email_verified` is not true.

### Calendar access

- Sign-in asks for `openid email profile` plus the three calendar scopes Dayloop uses today, with `access_type: 'offline'` and `include_granted_scopes: true`.
- Google lets people untick scopes. If the calendar scopes were not granted, sign-in still succeeds and Settings shows "Calendar not connected" with a Connect button that runs the same flow again.
- Google sends a refresh token only on first consent. If the callback ends with no refresh token stored for the user, send them through once more with `prompt: 'consent'`. Keep the existing merge of old and new tokens.
- "Disconnect calendar" keeps the account and the sign-in. It removes the stored tokens and sets `calendarSync` to false, so a later sign-in does not quietly reconnect it. Connect sets it back to true.

## Step 1: Schema

**File:** `backend/prisma/schema.prisma`, then `npm run migrate -- --name accounts`

```prisma
model User {
  // ...existing fields
  // Google's permanent id for the account. Email can change; this cannot.
  googleSub    String?  @unique @map("google_sub")
  // False after "Disconnect calendar", until they connect again.
  calendarSync Boolean  @default(true) @map("calendar_sync")
  sessions     Session[]
}

model Session {
  id         String   @id @default(uuid())
  userId     String   @map("user_id")
  // SHA-256 of the token in the cookie. The token itself is never stored.
  tokenHash  String   @unique @map("token_hash")
  userAgent  String?  @map("user_agent")
  createdAt  DateTime @default(now()) @map("created_at")
  lastSeenAt DateTime @default(now()) @map("last_seen_at")
  expiresAt  DateTime @map("expires_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@map("sessions")
}

model Invite {
  id         String    @id @default(uuid())
  email      String    @unique
  createdAt  DateTime  @default(now()) @map("created_at")
  acceptedAt DateTime? @map("accepted_at")

  @@map("invites")
}
```

The migration only adds columns and tables. Existing rows are untouched.

## Step 2: Auth module

**Files:** `backend/src/auth/router.ts`, `service.ts`, `types.ts`, `validation.ts`; `backend/src/google/service.ts`; mount in `services/router.ts`

```
GET  /auth/google/start      → { data: { url, state } }
POST /auth/google/callback   body { code } → { data: { token, expiresAt } }
                             or 403 NotInvited with the email in details
POST /auth/signout           ends this session
POST /auth/signout-all       ends every session of this user
GET  /auth/sessions          this user's sessions, for Settings
```

- **Session tokens:** 32 random bytes, base64url. Store only the SHA-256 hash.
- **Lifetime:** 30 days, extended on use. Update `lastSeenAt` and `expiresAt` at most once an hour per session, so a normal request does not write to the database.
- **ID token:** verify with `OAuth2Client.verifyIdToken` against `GOOGLE_CLIENT_ID`. Do not decode it by hand.
- **Google service:** take the token exchange out of `finishAuth` into something the auth service can call, and delete `pendingStates`. Put the Google calls behind a small interface so tests can supply a fake.
- **Remove** `GET /google/oauth/start` and `/google/oauth/callback`. Keep `POST /google/disconnect` with the new behavior above.
- **Background loop:** delete expired sessions on each tick.

## Step 3: `requireUser` and the owner

**Files:** `backend/src/utils/express.ts`, `backend/src/users/service.ts`, `backend/src/services/api-service.ts`

- `requireUser` reads the bearer token, looks up an unexpired session by hash, and sets `req.userId` and `req.sessionId`. Anything else throws `UnauthorizedError`.
- The `/auth/google/*` routes and the health check are the only routes without it. Check every router; `google/router.ts` has per-route use today.
- `ensureOwner` no longer creates a user on an empty database. The owner's account is made when the `OWNER_EMAIL` address first signs in, which is always allowed without an invite.
- In production, refuse to start when `OWNER_EMAIL` or the Google client settings are missing, with a message that says which. Without them nobody could ever sign in.
- **Cutover case:** the existing owner row may have no email. `ensureOwner` already gives it `OWNER_EMAIL` at startup; keep that, and cover it with a test.

## Step 4: Invites and members

**Files:** `backend/src/invites/router.ts`, `service.ts`, `validation.ts`; `backend/src/users/router.ts`

All owner-only, behind `requireOwner`:

```
GET    /invites          pending and accepted
POST   /invites          { email }
DELETE /invites/:id      pending ones only
GET    /users            email, name, joined, last seen
DELETE /users/:id        remove a member and all their data; not the owner
```

For everyone:

```
DELETE /users/me         delete my account and all my data
```

- Emails are trimmed and lower-cased before storing and before comparing.
- Deleting a user revokes their Google token first (best effort), then deletes the row; the cascade removes the rest. Their Dayloop calendar stays in their Google account. Say so in the confirmation.
- The owner cannot delete their own account from the app.

## Step 5: State

**Files:** `backend/src/state/service.ts`, `web/src/types/api.ts`

- Add `me: { email, displayName, isOwner }`.
- Send `backup` only to the owner. It describes the server, not one person's plan.
- **Time zone for new members:** a new account starts in the server's zone, which is wrong for a friend elsewhere. Add `zoneConfirmed` to `UserSettings` (true for existing rows). On first load with it false, the web app sends the browser's zone once.

## Step 6: Web

**Files:**
- `web/src/lib/session.ts` (cookie name, read, set, clear)
- `web/src/lib/api-server.ts` (pass the bearer token)
- `web/src/app/api/[...path]/route.ts`
- `web/src/app/oauth/[action]/route.ts`
- `web/src/app/signin/page.tsx`, `web/src/app/api/signout/route.ts`
- `web/src/proxy.ts` (Next 16's name for middleware; confirm against the Next 16 docs)
- `web/src/app/layout.tsx`, split into `(app)` and `(auth)` route groups
- `web/src/lib/apiClient.ts`, `web/src/contexts/StateContext.tsx`
- `web/src/components/settings/AccountCard.tsx`, `InvitesCard.tsx`, `GoogleCard.tsx`, `BackupsCard.tsx`

**Cookies**

| Cookie | Holds | Settings |
| --- | --- | --- |
| `__Host-dayloop_session` | session token | HttpOnly, Secure, SameSite=Lax, Path=/, 30 days |
| `__Host-dayloop_oauth` | OAuth `state` | HttpOnly, Secure, SameSite=Lax, Path=/, 10 minutes |

Over plain `http://localhost` in development, drop the `__Host-` prefix and `Secure`; decide from `BASE_URL`.

**Behavior**

- `proxy.ts` sends page requests without a session cookie to `/signin`. This is only for a tidy redirect. The backend's check in `requireUser` is the real gate.
- The catch-all API route adds the bearer token from the cookie. On a 401 from the backend it clears the cookie. The browser client then goes to `/signin`.
- `/signin` and the not-invited page render without the bottom nav, add button or state provider. That is the reason for the two route groups.
- Sign-out is a POST with the `X-Dayloop` header, like every other change.
- **Settings, everyone:** an Account card with the signed-in email, Sign out, Sign out everywhere, and Delete my account.
- **Settings, owner only:** an Invites card to add and remove addresses and see who has joined; the Backups card.
- The Google card becomes about the calendar only: connected or not, Connect, Disconnect.

## Step 7: Public internet hardening

**Files:** `backend/src/services/server.ts`, `backend/src/utils/express.ts`, `web/next.config.ts`, `web/src/app/robots.ts`

- **Rate limits:** `express-rate-limit` on `/auth/google/*`, keyed by the visitor's address, and a generous per-user limit on everything else. The backend only ever sees the web container, so web must pass the visitor's address on in a header, and the backend must trust that header only because nothing else can reach it. Check how Coolify's proxy presents the address to the web container.
- **Headers on every page:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: frame-ancestors 'none'`, and HSTS when `BASE_URL` is https.
- **No indexing:** `robots.ts` disallows everything.
- **Cross-site requests:** SameSite=Lax cookies plus the existing `X-Dayloop` header check. Keep both.
- **Errors:** the not-invited page is the only place an email address is echoed back. Sign-in errors otherwise stay generic.
- **Logs:** never log tokens, codes or cookies. Check `logger` usage in the new code.

## Step 8: Deployment

**Files:** `docker-compose.yml`, `docker-compose.dev.yml`, `README.md`, `Makefile` if it mentions the port

- Remove the comment that says not to give the app a domain. Under Coolify, the domain goes on the `web` service, port 3000.
- `BASE_URL` becomes the public `https://` address. Sign-in and cookies are tied to that one address, so the Tailscale address stops being a way in.
- `OWNER_EMAIL` becomes required.
- README: the Google Cloud changes and the cutover below.

**Google Cloud console (Ryan):**

1. Add `https://<domain>/oauth/callback` as an authorized redirect URI.
2. Add the domain under authorized domains on the consent screen.
3. Check on the Data Access page whether the three calendar scopes are classed as sensitive. An unverified app in production shows friends a warning screen and has a cap on users. That is fine for a handful of friends; verification is a later step if this grows.

**Cutover, in order:**

1. Set `OWNER_EMAIL` to Ryan's Google address and deploy. The app now demands sign-in.
2. Ryan signs in with that Google account and lands on his existing data.
3. Ryan adds friends' addresses in Settings.
4. Only then point the public domain at it.

## Step 9: Tests

- **Test helper:** create a user and a session, return the bearer header. Every existing integration test that relied on the owner fallback moves to it.
- **Isolation, for every router:** user B gets 404 reading, changing or deleting user A's task, habit, block and photo ids; `GET /state` returns only the caller's rows; a change by A does not replan B.
- **Auth:** no token, unknown token and expired token all give 401; sign-out ends one session; sign-out-all ends them all; `lastSeenAt` is not written on every request.
- **Sign-in rules (fake Google):** known `sub`; owner claiming by email; invited address; uninvited address creates nothing and revokes; unverified email refused; missing calendar scopes still signs in; `calendarSync` false is respected.
- **Owner routes:** a member gets 403 on invites, users and backups.
- **Deleting a user** removes every row of theirs and none of anyone else's.
- **Web:** cookie helpers, the 401 handling in the catch-all route, the redirect to `/signin`.

## Verification

- `npm run lint`, `npm run build` and tests in both `backend` and `web`.
- Fresh private window on the public domain: lands on `/signin`, and `/api/state` answers 401.
- Ryan signs in and sees his existing tasks, habits, hours and calendar connection.
- A second Google account that is invited signs in to an empty Dayloop with default hours, in its own time zone, and its blocks appear in its own Google calendar.
- A third, uninvited Google account is turned away and no row is created.
- With two accounts open side by side, nothing from one appears in the other, and the 5-minute replan keeps both up to date.
- The iPhone home-screen app stays signed in across closes.

## Risks

- **Lockout at cutover.** If `OWNER_EMAIL` does not match the Google account Ryan signs in with, he gets a new empty account or is turned away. The startup check and step 2 of the cutover catch this before friends are invited.
- **A missed route.** One router without `requireUser` exposes the owner's data to the internet. The isolation tests and a test that walks every registered route without a token are the guard.
- **Home network exposure.** A public domain means the home machine accepts traffic from the internet.

## Later

- Encrypt Google tokens in the database with a key from the environment. They are narrow in scope, but they now belong to other people.
- A "request an invite" form.
- Per-user limits (tasks, photos, storage).
- Google's app verification.

## Questions for Ryan

1. How will the domain reach the home machine: forwarding ports 80 and 443 on the router, or a tunnel such as Cloudflare Tunnel? A tunnel avoids opening ports at home. This does not change the code.
2. Should members be able to delete their own account from Settings, as planned, or should that be owner-only?
3. The photos plan is not built yet. Build accounts first, so photos are written against real users from day one?
