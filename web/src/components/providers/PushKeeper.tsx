"use client";

import { useEffect } from "react";
import { keepOn } from "@/lib/push";

/** Keeps notifications working in a browser that has them on. Draws nothing. */
export function PushKeeper() {
  useEffect(() => {
    // Not worth a message: Settings shows where they stand.
    keepOn().catch(() => {});
  }, []);
  return null;
}
