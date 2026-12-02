import type { CSSProperties, ReactNode } from "react";
import { dur } from "@/lib/format";
import { freeAtStart } from "@/lib/hours";
import { rangeName, rangeText } from "@/lib/plan";
import type { HourRange } from "@/types/api";

/**
 * A stretch of your hours on the Plan tab, holding the blocks planned into
 * it. It carries the color its name has on the Hours tab. Time the hours
 * keep free is marked at the end it is kept at, as tall as a block that long.
 */
export function HoursBox({
  range,
  color,
  empty,
  children,
}: {
  range: HourRange;
  /** The color class of its name, from weekColor. */
  color: string;
  /** Nothing is planned in it. */
  empty: boolean;
  children: ReactNode;
}) {
  const name = rangeName(range);
  const span = rangeText(range);
  const kept = range.freeMin ? (
    <p className="hourskept" style={{ "--mins": range.freeMin } as CSSProperties}>
      {`${dur(range.freeMin)} kept free`}
    </p>
  ) : null;
  const first = freeAtStart(range);
  return (
    <section className={`hoursbox ${color}`} aria-label={`${name}, ${span}`}>
      <div className="hourshead">
        <b>{name}</b>
        <span>{`${span}${range.strict ? ", reserved" : ""}`}</span>
      </div>
      {first && kept}
      {children}
      {empty && <p className="hoursfree">Nothing planned</p>}
      {!first && kept}
    </section>
  );
}
