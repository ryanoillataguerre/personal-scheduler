"use client";

import type { State } from "@/types/api";

/**
 * The Google Calendar card on the Settings tab. It shows one of three things:
 * how to set the server up, a Connect button, or the calendars to treat as busy.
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
  if (!g.configured) {
    body = (
      <>
        <p>
          {"Add "}
          <code>GOOGLE_CLIENT_ID</code>
          {" and "}
          <code>GOOGLE_CLIENT_SECRET</code>
          {" to "}
          <code>.env</code>
          {" and restart. The README walks through creating them."}
        </p>
        <p className="small muted">
          {"Redirect address to give Google: "}
          <code>{g.redirectUri}</code>
        </p>
      </>
    );
  } else if (!g.connected) {
    const home = new URL(g.redirectUri).origin;
    body = (
      <>
        <p>
          Connect once so blocks show up in your calendar and your events block
          time.
        </p>
        {/* A plain link, not next/link: /oauth/start is not a page. It
            answers with a redirect to Google, which needs a full navigation. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          className="btn"
          href="/oauth/start"
          style={{
            display: "inline-block",
            textDecoration: "none",
            textAlign: "center",
          }}
        >
          Connect Google Calendar
        </a>
        {home !== window.location.origin && (
          <p className="hint">
            {"Google sends you back to "}
            <code>{home}</code>
            {", so do this step from a browser that can open that address."}
          </p>
        )}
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
          Connected. Blocks go to a calendar named Dayloop; turn it on in Apple
          Calendar under your Gmail account.
        </p>
        <span className="label" style={{ marginTop: ".5rem" }}>
          Events on these calendars block time
        </span>
        {g.calendars.length ? (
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
      <h2>Google Calendar</h2>
      <div className="card">
        {g.error && <p className="notice">{g.error}</p>}
        {body}
      </div>
    </>
  );
}
