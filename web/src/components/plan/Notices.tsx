"use client";

import Link from "next/link";
import { StuckNotice } from "@/components/plan/StuckNotice";
import { useUi } from "@/contexts/UiContext";
import { when } from "@/lib/format";
import { lateNotice, stuckTasks } from "@/lib/wording";
import type { State } from "@/types/api";

/**
 * The notices above the task list: what needs your attention. Work that found
 * no room is flagged on its own row, in the task list and on the Habits page.
 */
export function Notices({ state: S }: { state: State }) {
  const { openKept } = useUi();
  const late = lateNotice(S);
  return (
    <>
      {S.google.error ? (
        <p className="notice">{`Google Calendar: ${S.google.error}`}</p>
      ) : (
        !S.google.connected && (
          <p className="notice">
            {"Not connected to Google Calendar, so blocks only show here. "}
            <Link href="/settings">Connect it in Settings.</Link>
          </p>
        )
      )}
      {S.accounts
        .filter((a) => a.error)
        .map((a) => (
          <p className="notice" key={a.id}>
            {`${a.address}: ${a.error} Its events are as last read${a.readAt ? `, ${when(a.readAt, S.now, S.settings.zone)}` : ""}. `}
            <Link href="/settings">See Settings.</Link>
          </p>
        ))}
      {S.kept
        .filter((k) => k.clash && k.end > S.now)
        .map((k) => (
          <p className="notice" key={k.id}>
            {`"${k.clash}" runs into your time with ${k.name}, ${when(k.start, S.now, S.settings.zone)}. `}
            <button className="inline" type="button" onClick={() => openKept(k.personId, k)}>
              Move it
            </button>
          </p>
        ))}
      {stuckTasks(S).map((t) => (
        <StuckNotice key={t.id} task={t} />
      ))}
      {late && <p className="notice">{late}</p>}
    </>
  );
}
