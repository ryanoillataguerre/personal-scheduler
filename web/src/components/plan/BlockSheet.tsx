"use client";

import { BlockActions } from "@/components/plan/BlockActions";
import { TagPills } from "@/components/ui/TagPills";
import { useComposer } from "@/contexts/ComposerContext";
import { useUi } from "@/contexts/UiContext";
import { clockTime, dur, when } from "@/lib/format";
import { blockMinutes } from "@/lib/mark";
import { dueInfo } from "@/lib/wording";
import type { Block, State, Task } from "@/types/api";

/** A block opened from the week: what it is, and what can be done with it. */
export function BlockSheet({
  block: b,
  task: t,
  state: S,
}: {
  block: Block;
  task: Task;
  state: State;
}) {
  const { closeSheet, openHabit } = useUi();
  const { edit } = useComposer();
  const zone = S.settings.zone;
  const habit = t.habitId ? S.habits.find((h) => h.id === t.habitId) : null;
  const due = b.status === "planned" ? dueInfo(t, S) : null;
  return (
    <div>
      <h2>{t.title}</h2>
      <p className="hint">
        {`${when(b.start, S.now, zone)} to ${clockTime(b.end, zone)}, ${dur(blockMinutes(b))}${b.status === "done" ? ", done" : ""}`}
      </p>
      {due && <p className={`hint ${due.warn ? "warn" : ""}`}>{due.text}</p>}
      <TagPills tags={t.tags} />
      {t.notes && <p className="notes">{t.notes}</p>}
      <BlockActions block={b} task={t} state={S} onDone={closeSheet} />
      {(habit || t.status === "open") && (
        <button
          className="link"
          type="button"
          onClick={() => {
            if (habit) return openHabit(habit);
            closeSheet();
            edit(t);
          }}
        >
          {habit ? "Edit habit" : "Edit task"}
        </button>
      )}
    </div>
  );
}
