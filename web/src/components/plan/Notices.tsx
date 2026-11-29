"use client";

import Link from "next/link";
import { lateNotice } from "@/lib/wording";
import type { State } from "@/types/api";

/**
 * The yellow notices at the top of the Plan tab: what needs your attention.
 * Work that found no room is flagged on its own row, on the Tasks and Habits tabs.
 */
export function Notices({ state: S }: { state: State }) {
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
      {late && <p className="notice">{late}</p>}
    </>
  );
}
