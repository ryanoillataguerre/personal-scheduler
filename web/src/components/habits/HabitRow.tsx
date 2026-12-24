"use client";

import { TagPills } from "@/components/ui/TagPills";
import { PRIORITY } from "@/lib/format";
import {
  blocksText,
  habitNoRoom,
  habitRepeats,
  habitStatus,
} from "@/lib/wording";
import type { Habit, State } from "@/types/api";

/**
 * A habit on the Habits page, with this week's progress. Tapping it opens its
 * sheet; the Log button beside it records time spent on it. A paused habit
 * has no Log button.
 */
export function HabitRow({
  habit: h,
  state: S,
  onOpen,
  onLog,
}: {
  habit: Habit;
  state: State;
  onOpen: () => void;
  onLog: () => void;
}) {
  const [week, next] = habitStatus(h, S.now, S.settings.zone);
  const noRoom = habitNoRoom(h);
  const pct = h.progress.weekTargetMin
    ? Math.min(100, (h.progress.weekDoneMin / h.progress.weekTargetMin) * 100)
    : 0;
  return (
    <div className="taskrow">
      <button
        className={`task p${h.priority} ${h.active ? "" : "paused"}`}
        type="button"
        onClick={onOpen}
      >
        <span
          className="pri"
          aria-label={`Priority ${h.priority}, ${PRIORITY[h.priority]}`}
        >
          {h.priority}
        </span>
        <span>
          <span className="title">{h.title}</span>
          <span className="meta">
            {[habitRepeats(h), blocksText(h.blocks)].filter(Boolean).join(", ")}
          </span>
          <span className="meta">{week}</span>
          {next && (
            <span className={`meta ${noRoom ? "warn" : ""}`}>{next}</span>
          )}
          <TagPills tags={h.tags} />
          {h.active && pct > 0 && (
            <span className="bar">
              <i style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>
        {noRoom && <span className="flag" role="img" aria-label="Not scheduled" />}
      </button>
      {h.active && (
        <button
          className="logbtn"
          type="button"
          onClick={onLog}
          aria-label={`Log time on ${h.title}`}
        >
          Log
        </button>
      )}
    </div>
  );
}
