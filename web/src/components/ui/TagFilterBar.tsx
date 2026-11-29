"use client";

import { useUi } from "@/contexts/UiContext";
import { activeTag } from "@/lib/wording";

/** A row of buttons to narrow a list to one tag. Nothing is drawn until a tag exists. */
export function TagFilterBar({ items }: { items: { tags: string[] }[] }) {
  const { tagFilter, setTagFilter } = useUi();
  const tags = [...new Set(items.flatMap((i) => i.tags))].sort();
  if (!tags.length) return null;
  const on = activeTag(items, tagFilter) ?? "";
  const chip = (value: string, label: string) => (
    <button
      key={value}
      className="fchip"
      type="button"
      aria-pressed={on === value}
      onClick={() => setTagFilter(value || null)}
    >
      {label}
    </button>
  );
  return (
    <div className="filter" role="group" aria-label="Show only one tag">
      {chip("", "All")}
      {tags.map((t) => chip(t, t))}
    </div>
  );
}
