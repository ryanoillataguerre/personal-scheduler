"use client";

import { FinishedTaskRow, TaskRow } from "@/components/tasks/TaskRow";
import { TagFilterBar } from "@/components/ui/TagFilterBar";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { dur } from "@/lib/format";
import { activeTag, noRoomMinutes } from "@/lib/wording";

/** The Tasks tab: one-off tasks, open ones first, then those finished this week. */
export default function TasksPage() {
  const { state: S } = useAppState();
  const { tagFilter, openTask, openLog } = useUi();

  if (!S) return <Unreachable />;

  // A habit's occurrences are shown on the Habits tab, not here.
  const mine = S.tasks.filter((t) => !t.habitId);
  const tag = activeTag(mine, tagFilter);
  const shown = tag ? mine.filter((t) => t.tags.includes(tag)) : mine;
  const open = shown.filter((t) => t.status === "open");
  const finished = shown
    .filter((t) => t.status === "done")
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  // Blocks arrive in time order, so the first planned one found for a task is its next.
  const next = new Map<string, number>();
  for (const b of S.blocks) {
    if (b.status === "planned" && !next.has(b.taskId)) next.set(b.taskId, b.start);
  }
  const noRoom = noRoomMinutes(S);
  const total = open.reduce(
    (sum, t) => sum + Math.max(0, t.durationMin - t.doneMin),
    0
  );
  const tagged = tag ? ` tagged ${tag}` : "";

  return (
    <>
      <h1>Tasks</h1>
      <p className="sub">
        {open.length
          ? `${open.length} open${tagged}, ${dur(total)} left to do.`
          : `Nothing open${tagged}.`}
      </p>
      <TagFilterBar items={mine} />
      {open.map((t) => (
        <TaskRow
          key={t.id}
          task={t}
          state={S}
          nextStart={next.get(t.id)}
          noRoomMin={noRoom.get(t.id)}
          onOpen={() => openTask(t)}
          onLog={() => openLog({ kind: "task", task: t })}
        />
      ))}
      {finished.length > 0 && (
        <>
          <h2>Finished this week</h2>
          {finished.map((t) => (
            <FinishedTaskRow
              key={t.id}
              task={t}
              state={S}
              onOpen={() => openTask(t)}
            />
          ))}
        </>
      )}
    </>
  );
}
