"use client";

import Link from "next/link";
import { NAMES } from "@/lib/providers";
import { lateNotice } from "@/lib/wording";
import type { State } from "@/types/api";

/**
 * The yellow notices at the top of the Plan tab: what needs your attention.
 * Work that found no room is flagged on its own row, on the Tasks and Habits tabs.
 */
export function Notices({ state: S }: { state: State }) {
  const late = lateNotice(S);
  const calendar = NAMES[S.calendar.provider].calendar;
  return (
    <>
      {S.calendar.error ? (
        <p className="notice">{`${calendar}: ${S.calendar.error}`}</p>
      ) : (
        !S.calendar.connected && (
          <p className="notice">
            {`Not connected to ${calendar}, so blocks only show here. `}
            <Link href="/settings">Connect it in Settings.</Link>
          </p>
        )
      )}
      {late && <p className="notice">{late}</p>}
    </>
  );
}
