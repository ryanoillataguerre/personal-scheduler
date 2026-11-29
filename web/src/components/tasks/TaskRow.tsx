"use client";

import { TagPills } from "@/components/ui/TagPills";
import { dayName, dur, horizonKey, PRIORITY, shortDate, when } from "@/lib/format";
import { blocksText, dueInfo, waiting } from "@/lib/wording";
import type { State, Task } from "@/types/api";

/**
 * An open task on the Tasks tab. Tapping it opens its sheet; the Log button
 * beside it records time spent on it.
 */
export function TaskRow({
  task: t,
  state: S,
  nextStart,
  noRoomMin,
  onOpen,
  onLog,
}: {
  task: Task;
  state: State;
  /** When its next planned block starts, if it has one. */
  nextStart: number | undefined;
  /** The minutes of it the plan found no room for, if any. */
  noRoomMin: number | undefined;
  onOpen: () => void;
  onLog: () => void;
}) {
  const zone = S.settings.zone;
  const missed = t.missedCount
    ? `, missed ${t.missedCount === 1 ? "once" : `${t.missedCount} times`}`
    : "";
  const meta =
    [`${dur(t.durationMin - t.doneMin)} left`, blocksText(t.blocks)]
      .filter(Boolean)
      .join(", ") + missed;
  const due = dueInfo(t, S);
  const held = waiting(t, S.now, zone);
  const next = nextStart
    ? `Next: ${when(nextStart, S.now, zone)}`
    : held && t.startDate! > horizonKey(S.now, S.settings.horizonDays, zone)
      ? "Planned once its start date is closer"
      : noRoomMin
        ? ""
        : "Not planned yet";
  const noRoom = noRoomMin
    ? nextStart
      ? `No room for ${dur(noRoomMin)} of it`
      : `No room in the next ${S.settings.horizonDays} days`
    : "";

  return (
    <div className="taskrow">
      <button className={`task p${t.priority}`} type="button" onClick={onOpen}>
        <span
          className="pri"
          aria-label={`Priority ${t.priority}, ${PRIORITY[t.priority]}`}
        >
          {t.priority}
        </span>
        <span>
          <span className="title">{t.title}</span>
          <span className="meta">{meta}</span>
          {due && (
            <span className={`meta ${due.warn ? "warn" : ""}`}>{due.text}</span>
          )}
          {held && (
            <span className="meta">{`Starts ${shortDate(t.startDate!)}`}</span>
          )}
          {next && <span className="meta">{next}</span>}
          {noRoom && <span className="meta warn">{noRoom}</span>}
          <TagPills tags={t.tags} />
          {t.doneMin > 0 && (
            <span className="bar">
              <i
                style={{
                  width: `${Math.min(100, (t.doneMin / t.durationMin) * 100)}%`,
                }}
              />
            </span>
          )}
        </span>
        {noRoom && <span className="flag" role="img" aria-label="Not scheduled" />}
      </button>
      <button
        className="logbtn"
        type="button"
        onClick={onLog}
        aria-label={`Log time on ${t.title}`}
      >
        Log
      </button>
    </div>
  );
}

/** A task finished in the last week. */
export function FinishedTaskRow({
  task: t,
  state: S,
  onOpen,
}: {
  task: Task;
  state: State;
  onOpen: () => void;
}) {
  const day = dayName(t.completedAt ?? S.now, S.now, S.settings.zone)[0];
  return (
    <button className="task finished" type="button" onClick={onOpen}>
      <span className="pri">✓</span>
      <span>
        <span className="title">{t.title}</span>
        <span className="meta">{`Finished ${day.toLowerCase()}`}</span>
      </span>
    </button>
  );
}
