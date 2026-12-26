"use client";

import type { State } from "@/types/api";

/**
 * The Google Calendar card on the Settings page. Signing in is on the Account
 * card; this one is about the calendar only. It shows a Connect button, or
 * the calendars to treat as busy.
 */
export function GoogleCard({
  state: S,
  calendars,
  onCalendars,
  onDisconnect,
}: {
  state: State;
  /** The busy calendars ticked in the form. */
  calendars: string[];
  onCalendars: (calendars: string[]) => void;
  onDisconnect: () => void;
}) {
  const g = S.google;

  let body;
  if (!g.connected) {
    body = (
      <>
        <p>
          <strong>Calendar not connected.</strong> Connect it so blocks show up
          in your calendar and your events block time.
        </p>
        {/* A plain link, not next/link: /oauth/start is not a page. It
            answers with a redirect to Google, which needs a full navigation. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn linkbtn" href="/oauth/start?connect=1">
          Connect Google Calendar
        </a>
        <p className="hint">
          Google asks what Dayloop may do. Leave the calendar boxes ticked.
        </p>
      </>
    );
  } else {
    // "primary" stands for whichever calendar is the account's main one.
    const valueOf = (c: { id: string; primary: boolean }) =>
      c.primary ? "primary" : c.id;
    const toggle = (value: string) =>
      onCalendars(
        calendars.includes(value)
          ? calendars.filter((c) => c !== value)
          : [...calendars, value]
      );
    body = (
      <>
        <p>
          Blocks go to a Google calendar named Dayloop; turn it on in Apple
          Calendar under your Gmail account.
        </p>
        {!g.linked && (
          <span className="label" style={{ marginTop: ".5rem" }}>
            Events on these calendars block time
          </span>
        )}
        {g.linked ? null : g.calendars.length ? (
          g.calendars.map((c) => (
            <label key={c.id} className="check">
              <input
                type="checkbox"
                name="cal"
                value={valueOf(c)}
                checked={calendars.includes(valueOf(c))}
                onChange={() => toggle(valueOf(c))}
              />
              {c.name}
            </label>
          ))
        ) : (
          <p className="muted small">
            {g.error ? "Couldn't load your calendars." : "No calendars found."}
          </p>
        )}
        <p style={{ marginTop: ".75rem" }}>
          <button className="btn danger" type="button" onClick={onDisconnect}>
            Disconnect
          </button>
        </p>
      </>
    );
  }

  return (
    <>
      <h2>Where blocks are written</h2>
      <div className="card">
        {g.error && <p className="notice">{g.error}</p>}
        {body}
      </div>
    </>
  );
}
