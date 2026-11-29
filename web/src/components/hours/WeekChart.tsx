"use client";

import { dur, hourLabel, weekColor, weekLayout, weekY } from "@/lib/format";
import type { Hours } from "@/types/api";

/**
 * Read-only picture of this week's hours: one column per day, blocks placed
 * by time of day. It is given the draft, so edits below show up at once,
 * before they are saved.
 */
export function WeekChart({
  hours,
  now,
  zone,
}: {
  hours: Hours;
  now: number;
  zone: string;
}) {
  const w = weekLayout(hours, now, zone);
  if (!w) {
    return (
      <figure className="week">
        <p className="muted small" style={{ margin: 0 }}>
          No hours this week yet. Add some below and they&apos;ll be drawn
          here.
        </p>
      </figure>
    );
  }

  return (
    <figure className="week" role="img" aria-label={w.summary}>
      <header>
        <b>This week</b>
        <span>{dur(w.totalMin)}</span>
      </header>
      <div className="week-grid week-head">
        <div />
        {w.days.map((d) => (
          <div key={d.date} className={d.today ? "today" : undefined}>
            {d.letter}
            <b>{d.dom}</b>
            {d.oneOff && <i className="dot" title="One-off day" />}
          </div>
        ))}
      </div>
      <div className="week-grid week-body" style={{ height: w.height }}>
        <div className="axis">
          {w.lines.map((line) => (
            <i
              key={line.top}
              className={`line ${line.minor ? "minor" : ""}`}
              style={{ top: line.top }}
            >
              {line.hour !== null && <span>{hourLabel(line.hour)}</span>}
            </i>
          ))}
        </div>
        {w.days.map((d) => (
          <div key={d.date} className={`col ${d.today ? "today" : ""}`}>
            {d.ranges.map((r, i) => {
              const height = Math.max(6, weekY(w, r.b) - weekY(w, r.a) - 2);
              return (
                <div
                  key={i}
                  className={`blk ${weekColor(w.names, r.name)} ${r.strict ? "strict" : ""}`}
                  style={{ top: weekY(w, r.a) + 1, height }}
                >
                  {height >= 30 && r.name && <span>{r.name}</span>}
                </div>
              );
            })}
            {d.today && w.nowTop !== null && (
              <i className="now" style={{ top: w.nowTop }} />
            )}
          </div>
        ))}
      </div>
      <ul className="week-legend">
        {w.legend.map((entry) => (
          <li key={entry.name ?? ""}>
            <i
              className={`sw ${weekColor(w.names, entry.name)} ${entry.strict ? "strict" : ""}`}
            />
            {`${entry.name ?? "unnamed"} `}
            <span>{`${dur(entry.minutes)}${entry.strict ? ", reserved" : ""}`}</span>
          </li>
        ))}
        {w.days.some((d) => d.oneOff) && (
          <li>
            <i className="dot" />
            one-off day
          </li>
        )}
      </ul>
    </figure>
  );
}
