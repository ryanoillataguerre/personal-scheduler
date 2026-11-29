"use client";

import { useAppState } from "@/contexts/StateContext";

/** The short message that appears at the bottom after a change, with "Undo" when it can be taken back. */
export function Toast() {
  const { toastMessage, toastAction } = useAppState();
  return (
    <div id="toast" className="toast" role="status" hidden={!toastMessage}>
      {toastMessage}
      {toastAction && (
        <button type="button" onClick={toastAction.run}>
          {toastAction.label}
        </button>
      )}
    </div>
  );
}
