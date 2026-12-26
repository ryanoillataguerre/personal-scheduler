"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/", label: "Week" },
  { href: "/tasks", label: "Tasks" },
  { href: "/habits", label: "Habits" },
  { href: "/people", label: "People" },
  { href: "/hours", label: "Hours" },
  { href: "/review", label: "Review" },
  { href: "/settings", label: "Settings" },
];

/**
 * Every screen, always in sight: along the top on a computer, along the
 * bottom on a phone, where a thumb is.
 */
export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="pages" aria-label="Pages">
      {PAGES.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          aria-current={pathname === p.href ? "page" : undefined}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
