"use client";

import { usePathname } from "next/navigation";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";

/** The round + button. It adds a habit on the Habits tab and a task elsewhere. */
export function AddButton() {
  const pathname = usePathname();
  const { state } = useAppState();
  const { openTask, openHabit } = useUi();
  // Hours and Settings have nothing to add.
  if (!state || pathname === "/hours" || pathname === "/settings") return null;
  return (
    <button
      className="add"
      id="add"
      type="button"
      aria-label="Add"
      onClick={() => (pathname === "/habits" ? openHabit(null) : openTask(null))}
    >
      +
    </button>
  );
}
