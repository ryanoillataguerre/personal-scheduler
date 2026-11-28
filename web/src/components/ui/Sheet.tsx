"use client";

import { useEffect, useRef, ReactNode } from "react";

/**
 * The panel that slides up from the bottom for adding or editing. It is a
 * native <dialog>, so Escape closes it and the page behind cannot be used.
 * Tapping outside the panel closes it too.
 */
export function Sheet({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      id="sheet"
      className="sheet"
      onClose={onClose}
      onClick={(e) => {
        // The dialog element itself is only hit on the dimmed area around the form.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
