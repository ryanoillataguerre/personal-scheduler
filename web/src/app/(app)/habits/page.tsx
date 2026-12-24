"use client";

import { HabitRow } from "@/components/habits/HabitRow";
import { TagFilterBar } from "@/components/ui/TagFilterBar";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { activeTag } from "@/lib/wording";

/** The Habits page: work that repeats, with this week's progress. */
export default function HabitsPage() {
  const { state: S } = useAppState();
  const { tagFilter, openHabit, openLog } = useUi();

  if (!S) return <Unreachable />;

  const tag = activeTag(S.habits, tagFilter);
  const shown = tag ? S.habits.filter((h) => h.tags.includes(tag)) : S.habits;

  return (
    <>
      <h1>Habits</h1>
      <p className="sub">
        Work that repeats. It&apos;s planned into your hours like a task, and
        what isn&apos;t done by the end of its day or week lapses instead of
        piling up.
      </p>
      <p>
        <button className="btn" type="button" onClick={() => openHabit(null)}>
          Add a habit
        </button>
      </p>
      {S.habits.length === 0 ? (
        <div className="empty">
          <p>
            No habits yet. A habit can be something for every day,
            for a few days a week, or for a number of hours a week.
          </p>
        </div>
      ) : (
        <>
          <TagFilterBar items={S.habits} />
          {shown.map((h) => (
            <HabitRow
              key={h.id}
              habit={h}
              state={S}
              onOpen={() => openHabit(h)}
              onLog={() => openLog({ kind: "habit", habit: h })}
            />
          ))}
        </>
      )}
    </>
  );
}
