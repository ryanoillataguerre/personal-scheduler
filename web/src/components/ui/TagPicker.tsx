"use client";

import { useState } from "react";
import { cleanTag } from "@/lib/format";

/**
 * The tags being edited in a sheet. Kept by the sheet, so that saving can
 * take in whatever is still typed in the "New tag" field.
 */
export function useTagPicker(inUse: string[], initial: string[]) {
  // Every tag offered as a chip: the ones in use anywhere, then any added here.
  const [known, setKnown] = useState(() =>
    [...new Set([...inUse, ...initial])].sort()
  );
  const [selected, setSelected] = useState(initial);
  const [draft, setDraft] = useState("");

  /** Turn what is typed into ticked tags. Returns the selection that results. */
  const add = (): string[] => {
    const names = draft.split(",").map(cleanTag).filter(Boolean);
    const next = [...new Set([...selected, ...names])];
    setKnown((k) => [...k, ...names.filter((n) => !k.includes(n))]);
    setSelected(next);
    setDraft("");
    return next;
  };

  const toggle = (name: string) =>
    setSelected((s) =>
      s.includes(name) ? s.filter((n) => n !== name) : [...s, name]
    );

  return { known, selected, draft, setDraft, add, toggle };
}

/** Tag editing inside a sheet: tick existing tags, or type a new one. */
export function TagPicker({
  tags,
}: {
  tags: ReturnType<typeof useTagPicker>;
}) {
  return (
    <>
      <span className="label" id="l-tags">
        Tags
      </span>
      <div
        className="chips"
        id="tag-chips"
        role="group"
        aria-labelledby="l-tags"
      >
        {tags.known.map((name) => (
          <label key={name} className="chip">
            <input
              type="checkbox"
              name="tags"
              value={name}
              checked={tags.selected.includes(name)}
              onChange={() => tags.toggle(name)}
            />
            <span>{name}</span>
          </label>
        ))}
      </div>
      <div className="tagadd">
        <input
          type="text"
          id="tag-new"
          placeholder="New tag"
          maxLength={30}
          autoCapitalize="none"
          autoComplete="off"
          enterKeyHint="done"
          aria-label="New tag"
          value={tags.draft}
          onChange={(e) => tags.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== ",") return;
            e.preventDefault(); // Enter here adds the tag; it must not save the whole sheet
            tags.add();
          }}
        />
        <button
          className="btn ghost"
          type="button"
          id="tag-add"
          onClick={() => tags.add()}
        >
          Add tag
        </button>
      </div>
      <p className="hint">
        Tags group related work so you can filter by them. They don&apos;t
        change how anything is planned.
      </p>
    </>
  );
}
