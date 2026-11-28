"use client";

import { useAppState } from "@/contexts/StateContext";

/** The short message that appears at the bottom after a change. */
export function Toast() {
  const { toastMessage } = useAppState();
  return (
    <div id="toast" className="toast" role="status" hidden={!toastMessage}>
      {toastMessage}
    </div>
  );
}
