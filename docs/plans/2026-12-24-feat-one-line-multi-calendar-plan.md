# Dayloop: one line in, scheduled, on the calendar you pick

Status: step 1 is built. Steps 2 and 3 are not.

## Goal

At work, on a laptop: open Dayloop, type a to-do with its facts, press Enter, and it is on the right calendar at the right time. Phone keeps a simple version.

## Decided

- Accounts: personal Gmail (default), a work Google account, iCloud.
- Dayloop writes straight to the chosen calendar, not to a calendar of its own.
- Laptop first. The main screen holds the input line, the week and the open tasks. Habits, Hours, Review and Settings move into a menu and keep working.

## Defaults taken (change any of them)

- The line is read by rules in the browser first: instant and testable. A cheap model on OpenRouter reads only what the rules leave behind. What was read shows as editable chips before anything is saved.
- A clock time makes an event that stays put. No clock time makes a task Dayloop places and moves.
- `by fri` is a deadline. A bare `fri` means on that day.
- No length given: 1 hour. No priority given: P2. No calendar given: Personal.
- Tasks of 1 hour or less stay in one piece; longer ones split into pieces of 30 minutes or more. Today a 1 hour task may split in two.
- Every connected calendar blocks time until switched off.
- A task on Personal does not show as busy at work. Coworkers can book over it, and Dayloop then moves it.

## Step 1. The new screen (web, small API)

Base: `main`. No new permissions, so it can ship alone and blocks keep going to the Dayloop calendar.

- [x] `web/src/lib/parse.ts`: text to facts, with tests for each form and for titles that contain numbers ("Email 5 people")
- [x] `POST /plan/preview`: run the existing `schedule()` with the draft included and save nothing. Returns blocks, what moved, what became late. The browser must not carry a second copy of the engine
- [x] Main screen: line and chips, week grid, open tasks; replaces the Plan and Tasks tabs
- [x] Menu for Habits, Hours, Review, Settings, restyled with the same tokens; bottom tabs and + button removed
- [x] Keep every current action on a block: Done, Did part, Not now, Log, notes, tags, named blocks of hours
- [x] Phone layout: line, one day, tasks

## Step 2. Several Google calendars

Base: PR #26, which already puts calendars behind a `CalendarApi` interface. Merge it first.

- [ ] `calendar_accounts`: own `id`, many per user, provider, address, label, color. Today `user_id` is the primary key, one account each
- [ ] `calendars`: account, provider's calendar id, name, writable, blocks time, default
- [ ] `tasks.calendar_id`, `habits.calendar_id`; `blocks` and `pending_event_deletes` record the calendar their event is on, so a move deletes from the old one
- [ ] "Add account" in Settings: a second sign-in that links to the signed-in user and never switches user
- [ ] Ask for `calendar.events`. Everyone reconnects once
- [ ] Busy time from `events.list`, not free/busy. Free/busy cannot tell Dayloop's own blocks from other events, so on a shared calendar Dayloop would treat its own plan as busy and push it away. Own events are skipped by their `dayloopBlock` property. All-day, declined and "free" events need explicit handling
- [ ] Other events are read, shown with their titles, and not edited. Ones made in Dayloop already exist: a task with `fixed_at`
- [ ] Each account fails alone: one expired sign-in keeps its last known busy time and does not stop the others
- [ ] Existing planned blocks move from the Dayloop calendar to Personal, once. The old calendar is left for Ryan to delete
- [ ] Encrypt stored tokens (key in the environment), since they now reach whole calendars

## Step 3. iCloud

- [ ] `icloud/calendar.ts` behind the same interface, over CalDAV, with an app-specific password
- [ ] The password is encrypted as in step 2 and never sent back to the browser
- [ ] Repeating events expanded in the user's time zone, with tests

## Checks

- Web and backend lint, build and tests; integration tests in CI
- By hand by Ryan: a real second Google account, the work account, iCloud, and one block moved between calendars

## Risks

- The work account's admin may block apps they have not approved. Test this before starting step 2. If blocked, sharing the work calendar's free/busy with the personal account may still work, but writing to Work would not.
- `calendar.events` is a scope Google classes as sensitive. An unverified app shows a warning at sign-in, for friends too.
