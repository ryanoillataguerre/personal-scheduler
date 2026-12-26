"use client";

import { usePathname } from "next/navigation";
import { Composer } from "@/components/composer/Composer";
import { Nav } from "@/components/nav/Nav";

/** Where tasks are listed, and so where one can be added or changed. */
const WITH_LINE = ["/", "/tasks"];

/** The top of every screen: the way to the others, and the line where there are tasks. */
export function TopBar() {
  const pathname = usePathname();
  return (
    <header className="topbar">
      <Nav />
      {WITH_LINE.includes(pathname) && <Composer />}
    </header>
  );
}
