"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const TABS = ["tasks", "habits", "hours", "settings"];

/**
 * The tabs used to be #hash addresses on one page. A saved link such as
 * /#hours is sent on to the page that replaced it.
 */
export function LegacyHash() {
  const router = useRouter();
  useEffect(() => {
    const follow = () => {
      const tab = window.location.hash.slice(1).split("/")[0];
      if (window.location.pathname === "/" && TABS.includes(tab)) {
        router.replace(`/${tab}`);
      }
    };
    follow();
    // Also when the address changes on a page that is already open.
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [router]);
  return null;
}
