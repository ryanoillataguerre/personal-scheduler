"use client";

import { PRIORITY } from "@/lib/format";

/** The four priorities as a row of choices. */
export function PriorityPicker({
  id,
  value,
  onChange,
}: {
  /** Id for the label, unique within the sheet. */
  id: string;
  value: number;
  onChange: (priority: number) => void;
}) {
  return (
    <>
      <span className="label" id={id}>
        Priority
      </span>
      <div className="picks" role="radiogroup" aria-labelledby={id}>
        {[1, 2, 3, 4].map((p) => (
          <label key={p} className={`pick p${p}`}>
            <input
              type="radio"
              name="priority"
              value={p}
              checked={value === p}
              onChange={() => onChange(p)}
            />
            <span>
              <b>{p}</b>
              {PRIORITY[p]}
            </span>
          </label>
        ))}
      </div>
    </>
  );
}
