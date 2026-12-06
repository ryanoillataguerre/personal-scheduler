"use client";

import { useEffect, useState } from "react";
import { useAppState } from "@/contexts/StateContext";
import { deviceName } from "@/lib/account";
import { api } from "@/lib/endpoints";
import { plural, when } from "@/lib/format";
import { NAMES } from "@/lib/providers";
import type { SessionInfo, State } from "@/types/api";

/** Drop this browser's cookie and go to the sign-in page. */
async function leave() {
  // Works even when the session is already gone: the cookie is what matters.
  await api.account.signOut().catch(() => {});
  // A full page load, not a route change: it throws away everything this
  // person's session had loaded.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/signin");
}

/**
 * The Account card on the Settings tab: who is signed in, where, and the ways
 * out. Everyone sees it.
 */
export function AccountCard({ state: S }: { state: State }) {
  const { toast } = useAppState();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    api.account.sessions().then(
      (list) => {
        if (current) setSessions(list);
      },
      // The card is still useful without the list.
      () => {}
    );
    return () => {
      current = false;
    };
  }, []);

  /** Run one of the ways out. On failure, say why and stay. */
  const run = async (step: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await step();
      await leave();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  const signOutEverywhere = () => {
    const sure = confirm(
      "Sign out of every browser and phone, this one included?"
    );
    if (sure) void run(() => api.account.signOutEverywhere());
  };

  const remove = () => {
    const sure = confirm(
      `Delete your account and everything in it? Your tasks, habits, hours and history are removed for good, and you will need a new invite to come back.\n\nThe Dayloop calendar stays in your ${NAMES[S.calendar.provider].account} account. Delete it there if you want it gone.`
    );
    if (sure) void run(() => api.account.remove());
  };

  return (
    <>
      <h2>Account</h2>
      <div className="card">
        <p>
          {"Signed in as "}
          <strong>{S.me.email ?? S.me.displayName ?? "you"}</strong>
          {S.me.isOwner ? ". You run this Dayloop." : "."}
        </p>
        {sessions && sessions.length > 0 && (
          <>
            <span className="label">
              {`Signed in on ${plural(sessions.length, "browser")}`}
            </span>
            <ul className="people">
              {sessions.map((s) => (
                <li key={s.id}>
                  <div>
                    {deviceName(s.userAgent)}
                    <div className="small muted">
                      {s.current
                        ? "This one"
                        : `Last used ${when(s.lastSeenAt, S.now, S.settings.zone)}`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="actions">
          <button
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={() => run(async () => {})}
          >
            Sign out
          </button>
          <button
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={signOutEverywhere}
          >
            Sign out everywhere
          </button>
          {/* The owner's account holds the server together. It is not deleted from the app. */}
          {!S.me.isOwner && (
            <button
              className="btn danger"
              type="button"
              disabled={busy}
              onClick={remove}
            >
              Delete my account
            </button>
          )}
        </div>
      </div>
    </>
  );
}
