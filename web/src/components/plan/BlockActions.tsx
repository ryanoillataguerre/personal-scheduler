"use client";

import { useState } from "react";
import { useMarkBlock } from "@/components/plan/useMarkBlock";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { blockMinutes, finishesTask, laterChoices } from "@/lib/mark";
import { api } from "@/lib/endpoints";
import type { Block, State, Task } from "@/types/api";

/**
 * What can be said about a block of work: done, part done, or not now. Most
 * are one tap. A sheet opens only when there is something to ask: whether the
 * task is finished, how much was done, or which day to move it to.
 */
export function BlockActions({
  block: b,
  task: t,
  state: S,
  onDone,
}: {
  block: Block;
  task: Task;
  state: State;
  /** Called once it has been dealt with here, and no sheet was opened. */
  onDone?: () => void;
}) {
  const { act } = useAppState();
  const { openMark } = useUi();
  const { done, skip } = useMarkBlock();
  const [busy, setBusy] = useState(false);
  const begun = b.start <= S.now;
  const over = b.end <= S.now;

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onDone?.();
  };

  if (b.status === "done") {
    return (
      <div className="actions">
        <button
          className="btn ghost"
          type="button"
          disabled={busy}
          onClick={() => run(() => act(() => api.blocks.undo(b.id), "Taken back"))}
        >
          Take back
        </button>
      </div>
    );
  }

  const habit = t.habitId ? S.habits.find((h) => h.id === t.habitId) : null;
  return (
    <div className="actions">
      <button
        className="btn"
        type="button"
        disabled={busy}
        onClick={() =>
          finishesTask(b, t) ? openMark(b, t, "finish") : run(() => done(b))
        }
      >
        {over ? "I did it" : begun ? "Done" : "Done already"}
      </button>
      {begun && blockMinutes(b) > 5 && (
        <button
          className="btn ghost"
          type="button"
          disabled={busy}
          onClick={() => openMark(b, t, "part")}
        >
          Did part
        </button>
      )}
      <button
        className="btn ghost"
        type="button"
        disabled={busy}
        onClick={() =>
          laterChoices(habit, S.now, S.settings.zone).tomorrow
            ? openMark(b, t, "later")
            : run(() => skip(b))
        }
      >
        {over ? "Didn't do it" : "Not now"}
      </button>
    </div>
  );
}
