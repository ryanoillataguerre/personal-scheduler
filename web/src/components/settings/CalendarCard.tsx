"use client";

import { NAMES, startPath } from "@/lib/providers";
import type { State } from "@/types/api";

/** What differs between the two calendars, in the card's words. */
const WORDS = {
  google: {
    hint: "Google asks what Dayloop may do. Leave the calendar boxes ticked.",
    connected:
      "Connected. Blocks go to a calendar named Dayloop; turn it on in Apple Calendar under your Gmail account.",
  },
  microsoft: {
    hint: "Microsoft asks you to let Dayloop use your calendars. Accept to connect.",
    connected:
      "Connected. Blocks go to a calendar named Dayloop in Outlook. Dayloop reads only when your events are, never what they are.",
  },
};

/**
 * The calendar card on the Settings tab: Google Calendar or Outlook, as the
 * person signs in. Signing in is on the Account card; this one is about the
 * calendar only. It shows a Connect button, or the calendars to treat as busy.
 */
export function CalendarCard({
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
  const c = S.calendar;
  const name = NAMES[c.provider].calendar;
  const words = WORDS[c.provider];

  let body;
  if (!c.connected) {
    body = (
      <>
        <p>
          <strong>Calendar not connected.</strong> Connect it so blocks show up
          in your calendar and your events block time.
        </p>
        {/* A plain link, not next/link: /oauth/start is not a page. It
            answers with a redirect to the provider, which needs a full
            navigation. */}
        <a className="btn linkbtn" href={startPath(c.provider, { connect: true })}>
          {`Connect ${name}`}
        </a>
        <p className="hint">{words.hint}</p>
      </>
    );
  } else {
    // "primary" stands for whichever calendar is the account's main one.
    const valueOf = (cal: { id: string; primary: boolean }) =>
      cal.primary ? "primary" : cal.id;
    const toggle = (value: string) =>
      onCalendars(
        calendars.includes(value)
          ? calendars.filter((v) => v !== value)
          : [...calendars, value]
      );
    body = (
      <>
        <p>{words.connected}</p>
        <span className="label" style={{ marginTop: ".5rem" }}>
          Events on these calendars block time
        </span>
        {c.calendars.length ? (
          c.calendars.map((cal) => (
            <label key={cal.id} className="check">
              <input
                type="checkbox"
                name="cal"
                value={valueOf(cal)}
                checked={calendars.includes(valueOf(cal))}
                onChange={() => toggle(valueOf(cal))}
              />
              {cal.name}
            </label>
          ))
        ) : (
          <p className="muted small">
            {c.error ? "Couldn't load your calendars." : "No calendars found."}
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
      <h2>{name}</h2>
      <div className="card">
        {c.error && <p className="notice">{c.error}</p>}
        {body}
      </div>
    </>
  );
}
