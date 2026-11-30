"use client";

import { useState } from "react";
import { TimeSelect } from "@/components/ui/TimeSelect";
import { dur } from "@/lib/format";
import {
  freeAtStart,
  freeChoices,
  withEnd,
  withFree,
  withName,
  withStart,
} from "@/lib/hours";
import type { HourRange } from "@/types/api";

/**
 * One stretch of hours on a day: from, until, an optional name, whether it is
 * reserved, and how much of it to keep free of planned work.
 */
export function RangeRow({
  range: r,
  onChange,
  onRemove,
}: {
  range: HourRange;
  onChange: (range: HourRange) => void;
  onRemove: () => void;
}) {
  // The name is tidied (lower case, no commas) when you leave the field, not
  // on every key, so typing a space or a capital is not fought.
  const [typed, setTyped] = useState<string | null>(null);
  const commitName = () => {
    if (typed === null) return;
    onChange(withName(r, typed));
    setTyped(null);
  };

  return (
    <div className="range">
      <TimeSelect
        value={r.start}
        onChange={(start) => onChange(withStart(r, start))}
        label="From"
      />
      <TimeSelect
        value={r.end}
        onChange={(end) => onChange(withEnd(r, end))}
        label="Until"
        end
      />
      <input
        type="text"
        value={typed ?? r.name ?? ""}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === "Enter") commitName();
        }}
        placeholder="Name, e.g. focus (optional)"
        list="names-h"
        autoCapitalize="none"
        autoComplete="off"
        aria-label="Block name"
      />
      <button
        className="x"
        type="button"
        onClick={onRemove}
        aria-label="Remove these hours"
      >
        ×
      </button>
      {r.name && (
        <label className="check strict">
          <input
            type="checkbox"
            checked={r.strict === true}
            onChange={(e) => onChange({ ...r, strict: e.target.checked })}
          />
          {`Only for work that picks ${r.name}`}
        </label>
      )}
      <label className="keepfree">
        Keep free
        <select
          value={r.freeMin ?? 0}
          onChange={(e) => onChange(withFree(r, Number(e.target.value)))}
        >
          <option value={0}>Nothing</option>
          {freeChoices(r).map((m) => (
            <option key={m} value={m}>
              {dur(m)}
            </option>
          ))}
        </select>
      </label>
      {r.freeMin ? (
        <p className="keepnote muted small">
          {`Nothing is planned in the ${freeAtStart(r) ? "first" : "last"} ${dur(r.freeMin)}.`}
        </p>
      ) : null}
    </div>
  );
}
