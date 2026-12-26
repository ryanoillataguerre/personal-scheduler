"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState, FormEvent, type CSSProperties } from "react";
import { useAppState } from "@/contexts/StateContext";
import { api } from "@/lib/endpoints";
import { when } from "@/lib/format";
import type { CalendarAccount, CalendarUse, State } from "@/types/api";

const USES: [CalendarUse, string][] = [
  ["blocks", "Blocks time"],
  ["shown", "Show only"],
  ["off", "Off"],
];

/** How adding a Google account went. It comes back from Google as a new page. */
function LinkResult() {
  const link = useSearchParams().get("link");
  if (link === "done") return <p className="muted small" role="status">Account added.</p>;
  if (link !== "failed") return null;
  return (
    <p className="notice" role="alert">
      That account didn&apos;t connect. Try again, and leave the calendar boxes
      ticked. A work account may need its administrator to allow Dayloop.
    </p>
  );
}

function Account({ account: a, state: S }: { account: CalendarAccount; state: State }) {
  const { act } = useAppState();
  const name = a.provider === "icloud" ? "iCloud" : "Google";
  const remove = () => {
    if (confirm(`Stop reading ${a.address}? Nothing on its calendars changes.`)) {
      void act(() => api.calendars.removeAccount(a.id), "Account removed");
    }
  };
  return (
    <div className="card">
      <p className="calhead">
        <b>{a.address}</b>
        <button className="link" type="button" onClick={remove}>
          Remove
        </button>
      </p>
      <p className="muted small" style={{ marginTop: 0 }}>
        {`${name}, ${a.readAt ? `read ${when(a.readAt, S.now, S.settings.zone)}` : "not read yet"}`}
      </p>
      {a.error && <p className="notice">{a.error}</p>}
      {a.calendars.map((c) => (
        <label
          key={c.id}
          className="calrow"
          style={c.color ? ({ "--cal": c.color } as CSSProperties) : undefined}
        >
          <i aria-hidden />
          <span>{c.name}</span>
          <select
            value={c.use}
            onChange={(e) =>
              void act(
                () => api.calendars.setUse(c.id, e.target.value as CalendarUse),
                "Saved and plan updated"
              )
            }
          >
            {USES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

function AddIcloud({ onDone }: { onDone: () => void }) {
  const { act } = useAppState();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => api.calendars.addIcloud(email, password), "iCloud added");
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <form className="card" onSubmit={submit}>
      <label htmlFor="ic-email">Apple Account email</label>
      <input
        id="ic-email"
        type="email"
        autoComplete="off"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label htmlFor="ic-pass">App-specific password</label>
      <input
        id="ic-pass"
        type="password"
        autoComplete="off"
        placeholder="abcd-efgh-ijkl-mnop"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <p className="hint">
        {"Not your Apple password. Make one at "}
        <a href="https://account.apple.com/account/manage" target="_blank" rel="noreferrer">
          account.apple.com
        </a>
        {" under Sign-In and Security, App-Specific Passwords. It is stored encrypted."}
      </p>
      <button className="btn wide" type="submit" disabled={busy}>
        {busy ? "Connecting…" : "Add iCloud"}
      </button>
    </form>
  );
}

/** The accounts whose calendars Dayloop reads, and what each calendar is for. */
export function CalendarsCard({ state: S }: { state: State }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <h2>Your calendars</h2>
      <Suspense>
        <LinkResult />
      </Suspense>
      {!S.accounts.length && (
        <p className="sub">
          Add each account you keep a calendar in. Its events show in the week,
          and Dayloop plans around them. For now it only reads them.
        </p>
      )}
      {S.accounts.map((a) => (
        <Account key={a.id} account={a} state={S} />
      ))}
      <p className="actions">
        {/* Not a page: it answers with a redirect to Google. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn linkbtn" href="/oauth/start?link=1">
          Add a Google account
        </a>
        {!adding && (
          <button className="btn ghost" type="button" onClick={() => setAdding(true)}>
            Add iCloud
          </button>
        )}
      </p>
      {adding && <AddIcloud onDone={() => setAdding(false)} />}
    </>
  );
}
