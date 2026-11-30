"use client";

import { useEffect, useRef, useState } from "react";
import { BlockCard } from "@/components/plan/BlockCard";
import { HoursBox } from "@/components/plan/HoursBox";
import { Notices } from "@/components/plan/Notices";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import { api } from "@/lib/endpoints";
import { dayKey, dayName, dur, longDay, weekColor } from "@/lib/format";
import { daySections } from "@/lib/plan";
import { blockNames } from "@/lib/wording";
import type { Block, Task } from "@/types/api";

/**
 * The Plan tab: the day as a time rail, from today on. Each day's blocks sit
 * inside the hours they were planned into.
 */
export default function PlanPage() {
  const { state: S, act, toast } = useAppState();
  const { openTask, openHabit } = useUi();
  // The later block whose actions are showing, if one was tapped.
  const [openBlock, setOpenBlock] = useState<string | null>(null);

  // Open at what is happening now: the block under way, or one waiting to be
  // marked, with the finished part of the day scrolled past. Once only, when
  // the plan first arrives, so a refresh never moves the page under a thumb.
  const arrived = useRef(false);
  const loaded = S !== null;
  useEffect(() => {
    if (!loaded || arrived.current) return;
    arrived.current = true;
    document
      .querySelector(".block.ask, .block.now")
      ?.scrollIntoView({ block: "center" });
  }, [loaded]);

  if (!S) return <Unreachable />;

  const zone = S.settings.zone;
  const tasks = new Map(S.tasks.map((t) => [t.id, t]));
  const blocks = S.blocks.filter((b) => tasks.has(b.taskId));
  const names = blockNames(S.hours);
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
  const mark = async (block: Block, what: "done" | "skip") => {
    setOpenBlock(null);
    if (what === "skip") {
      return act(() => api.blocks.skip(block.id), "Moved to a later slot");
    }
    // Done keeps the block's id, so the toast can take it back: its minutes
    // come off the task and the time is planned again.
    const ok = await act(() => api.blocks.done(block.id));
    if (ok) {
      toast("Done", {
        label: "Undo",
        run: () => void act(() => api.blocks.undo(block.id), "Taken back"),
      });
    }
    return ok;
  };

  const card = (b: Block) => (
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
  );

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
            {daySections(day.blocks, S.hours, day.key, S.now, zone).map(
              (s) =>
                s.range ? (
                  <HoursBox
                    key={`${s.range.start}-${s.range.end}-${s.range.name}`}
                    range={s.range}
                    color={weekColor(names, s.range.name)}
                    empty={!s.blocks.length}
                  >
                    {s.blocks.map(card)}
                  </HoursBox>
                ) : (
                  s.blocks.map(card)
                )
            )}
          </section>
        );
      })}
    </>
  );
}
