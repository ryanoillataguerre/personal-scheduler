"use client";

import { useState } from "react";

/**
 * Checkboxes for the named blocks of hours a task or habit may go in.
 * `names` are the names in use on the Hours page.
 */
export function BlockPicker({
  names,
  selected,
  onChange,
}: {
  names: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
}) {
  // Keep names the item already has, even if no hours carry them any more.
  const [original] = useState(selected);
  const all = [...new Set([...names, ...original])].sort();

  if (!all.length) {
    return (
      <>
        <span className="label">When it can be done</span>
        <p className="hint" style={{ margin: 0 }}>
          Any time in your hours. To limit it, name some blocks on the Hours page
          (focus, home, review) and pick them here.
        </p>
      </>
    );
  }

  const toggle = (name: string) =>
    onChange(
      selected.includes(name)
        ? selected.filter((n) => n !== name)
        : [...selected, name]
    );

  return (
    <>
      <span className="label" id="l-blocks">
        When it can be done
      </span>
      <div className="chips" role="group" aria-labelledby="l-blocks">
        {all.map((name) => (
          <label key={name} className="chip">
            <input
              type="checkbox"
              name="blocks"
              value={name}
              checked={selected.includes(name)}
              onChange={() => toggle(name)}
            />
            <span>{name}</span>
          </label>
        ))}
      </div>
      <p className="hint">
        Pick the blocks of hours it may go in. With none picked it can go
        anywhere in your hours, except blocks set to take only work that picks
        them.
      </p>
    </>
  );
}
