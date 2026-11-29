"use client";

import { useEffect, useRef, ReactNode } from "react";

/**
 * The panel that slides up from the bottom for adding or editing. It is a
 * native <dialog>, so Escape closes it and the page behind cannot be used.
 * Tapping outside the panel closes it too.
 *
 * Opening it does not put the cursor in a field unless that field carries
 * `data-autofocus`. Left alone, showModal() focuses the first field, which on
 * a phone throws the keyboard up over something you only opened to look at.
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
    if (!dialog || dialog.open) return;
    dialog.showModal();
    const wanted = dialog.querySelector<HTMLElement>('[data-autofocus]');
    // Focus stays inside the dialog either way, so Tab and Escape still work.
    (wanted ?? dialog).focus();
  }, []);

  return (
    <dialog
      ref={ref}
      id="sheet"
      className="sheet"
      tabIndex={-1}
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
