"use client";

import { useState } from "react";
import { BlockCard } from "@/components/plan/BlockCard";
import { Notices } from "@/components/plan/Notices";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dayKey, dayName, dur, longDay } from "@/lib/format";
import type { Block, Task } from "@/types/api";

/** The Plan tab: the day as a time rail, from today on. */
export default function PlanPage() {
  const { state: S, act } = useAppState();
  const { openTask, openHabit } = useUi();
  // The later block whose actions are showing, if one was tapped.
  const [openBlock, setOpenBlock] = useState<string | null>(null);

  if (!S) return <Unreachable />;

  const zone = S.settings.zone;
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const blocks = S.blocks.filter((b) => tasks.has(b.taskId));
  const today = dayKey(S.now, zone);
  const left = blocks.filter(
    (b) => b.status === "planned" && dayKey(b.start, zone) === today
  );
  const leftMin = left.reduce(
    (sum, b) => sum + (b.end - Math.max(b.start, S.now)) / 60000,
    0
  );
  const hasOpen = S.tasks.some((t) => t.status === "open");
  const sub = left.length
    ? `${left.length} ${left.length === 1 ? "block" : "blocks"} left today, ${dur(Math.max(0, leftMin))} of work.`
    : hasOpen
      ? "Nothing more planned for today."
      : "";

  // Blocks arrive in time order; group them into days.
  const days: { key: string; blocks: Block[] }[] = [];
  for (const b of blocks) {
    const key = dayKey(b.start, zone);
    if (days.at(-1)?.key !== key) days.push({ key, blocks: [] });
    days.at(-1)!.blocks.push(b);
  }

  const edit = (task: Task) => {
    const habit = task.habitId && S.habits.find((h) => h.id === task.habitId);
    if (habit) openHabit(habit);
    else openTask(task);
  };
  const mark = (block: Block, what: "done" | "skip") => {
    setOpenBlock(null);
    return what === "done"
      ? act(() => api.blocks.done(block.id), "Done")
      : act(() => api.blocks.skip(block.id), "Moved to a later slot");
  };

  return (
    <>
      <h1>{longDay(S.now, zone)}</h1>
      <p className="sub">{sub}</p>
      <Notices state={S} />
      {!blocks.length && (
        <div className="empty">
          <p>
            {hasOpen
              ? "Your tasks don't fit anywhere yet. Check your hours and which blocks each task is allowed in."
              : "Nothing to plan yet. Add a task with the + button, or a habit on the Habits tab."}
          </p>
        </div>
      )}
      {days.map((day) => {
        const [name, date] = dayName(day.blocks[0].start, S.now, zone);
        return (
          <section key={day.key} className="day">
            <h2>
              {`${name} `}
              <span>{date}</span>
            </h2>
            {day.blocks.map((b) => (
              <BlockCard
                key={b.id}
                block={b}
                task={tasks.get(b.taskId)!}
                state={S}
                open={openBlock === b.id}
                onToggle={() => setOpenBlock(openBlock === b.id ? null : b.id)}
                onDone={() => mark(b, "done")}
                onSkip={() => mark(b, "skip")}
                onEdit={() => edit(tasks.get(b.taskId)!)}
              />
            ))}
          </section>
        );
      })}
    </>
  );
}
