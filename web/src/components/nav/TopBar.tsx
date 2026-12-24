"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Composer } from "@/components/composer/Composer";

const PAGES = [
  { href: "/", label: "Week" },
  { href: "/habits", label: "Habits" },
  { href: "/review", label: "Review" },
  { href: "/hours", label: "Hours" },
  { href: "/settings", label: "Settings" },
];

/** The top of every screen: the line on the main one, the way back to it on the rest. */
export function TopBar() {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      const away =
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !el.contains(e.target as Node);
      if (away) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <header className="topbar">
      {pathname === "/" ? (
        <Composer />
      ) : (
        <Link className="quiet back" href="/">
          ‹ Week
        </Link>
      )}
      <details className="menu" ref={menu}>
        <summary className="quiet">Menu</summary>
        <nav aria-label="Pages">
          {PAGES.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              aria-current={pathname === p.href ? "page" : undefined}
              onClick={() => {
                if (menu.current) menu.current.open = false;
              }}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </details>
    </header>
  );
}
