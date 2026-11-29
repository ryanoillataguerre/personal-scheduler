"use client";

import { timeOptions } from "@/lib/format";

/**
 * A time of day, chosen from a menu in 15-minute steps. A menu and not a
 * native time field: iOS cannot reliably empty one of those. Pass `none` to
 * offer an empty first choice with that label.
 */
export function TimeSelect({
  id,
  name,
  value,
  onChange,
  none = null,
  end = false,
  label,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  none?: string | null;
  /** An end time: it cannot be the start of the day, and it can be midnight. */
  end?: boolean;
  /** For screen readers, when there is no visible label. */
  label?: string;
}) {
  return (
    <select
      id={id}
      name={name}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
    >
      {timeOptions(value, { none, end }).map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
