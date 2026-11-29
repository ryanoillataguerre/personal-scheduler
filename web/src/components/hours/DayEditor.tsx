"use client";

import { ReactNode } from "react";
import { nextRange } from "@/lib/hours";
import type { HourRange } from "@/types/api";
import { RangeRow } from "./RangeRow";

/** The hours of one weekday, or of one one-off date: a card with its ranges. */
export function DayEditor({
  title,
  ranges,
  onChange,
  extra,
}: {
  title: string;
  ranges: HourRange[];
  onChange: (ranges: HourRange[]) => void;
  /** More to put beside "Add hours", such as "Use usual" on a one-off day. */
  extra?: ReactNode;
}) {
  const add = (
    <button
      className="link"
      type="button"
      onClick={() => onChange([...ranges, nextRange(ranges)])}
    >
      Add hours
    </button>
  );
  return (
    <div className="hday">
      <header>
        <b>{title}</b>
        {extra ? (
          <span>
            {add} {extra}
          </span>
        ) : (
          add
        )}
      </header>
      {ranges.length === 0 ? (
        <p className="muted small" style={{ margin: ".4rem 0 0" }}>
          Off
        </p>
      ) : (
        ranges.map((r, i) => (
          <RangeRow
            key={i}
            range={r}
            onChange={(next) => onChange(ranges.map((x, j) => (j === i ? next : x)))}
            onRemove={() => onChange(ranges.filter((_, j) => j !== i))}
          />
        ))
      )}
    </div>
  );
}
