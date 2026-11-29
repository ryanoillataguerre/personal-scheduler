"use client";

import { useAppState } from "@/contexts/StateContext";

/** What a screen shows before the first state arrives: nothing, or why it has not. */
export function Unreachable() {
  const { loadError } = useAppState();
  if (!loadError) return null;
  return (
    <div className="empty">
      <h1>Can&apos;t reach Dayloop</h1>
      <p>
        {`${loadError} Check that the server is running and that this phone is on Tailscale.`}
      </p>
    </div>
  );
}
