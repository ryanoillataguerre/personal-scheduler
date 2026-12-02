"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { BlockCard } from "@/components/plan/BlockCard";
import { HoursBox } from "@/components/plan/HoursBox";
import { Notices } from "@/components/plan/Notices";
import { useMarkBlock } from "@/components/plan/useMarkBlock";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";
import {
  dayKey,
  dayName,
  dur,
  longDay,
  minuteOfDay,
  weekColor
} from "@/lib/format";
import { blockMinutes, finishesTask, laterChoices } from "@/lib/mark";
import { busyText, daySections, type PlanSection } from "@/lib/plan";
import { blockNames } from "@/lib/wording";
import type { Block, Task } from "@/types/api";

/**
 * The Plan tab: the day as a time rail, from today on. Each day's blocks sit
 * inside the hours they were planned into, each as tall as the time it takes.
 */
export default function PlanPage() {
  const { state: S } = useAppState();
  const { openTask, openHabit, openMark } = useUi();
  const { done, skip } = useMarkBlock();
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
  // Most marks are one tap. A sheet opens only when there is something to
  // ask: whether a task is finished, how much was done, or which day.
  const markDone = async (block: Block, task: Task) => {
    setOpenBlock(null);
    if (finishesTask(block, task)) openMark(block, task, "finish");
    else await done(block);
  };
  const markSkip = async (block: Block, task: Task) => {
    setOpenBlock(null);
    const habit = task.habitId
      ? S.habits.find((h) => h.id === task.habitId)
      : null;
    if (laterChoices(habit, S.now, zone).tomorrow) {
      openMark(block, task, "later");
    } else {
      await skip(block);
    }
  };

  const card = (b: Block) => (
    <BlockCard
      key={b.id}
      block={b}
      task={tasks.get(b.taskId)!}
      state={S}
      open={openBlock === b.id}
      onToggle={() => setOpenBlock(openBlock === b.id ? null : b.id)}
      onDone={() => markDone(b, tasks.get(b.taskId)!)}
      onPart={
        blockMinutes(b) > 5
          ? () => openMark(b, tasks.get(b.taskId)!, "part")
          : undefined
      }
      onSkip={() => markSkip(b, tasks.get(b.taskId)!)}
      onEdit={() => edit(tasks.get(b.taskId)!)}
    />
  );

  // What a stretch of hours holds, in time order: its blocks, and the
  // calendar's busy time, which is why nothing is planned there.
  const held = (s: PlanSection) =>
    [
      ...s.blocks.map((b) => ({
        at: minuteOfDay(b.start, zone),
        node: card(b)
      })),
      ...s.busy.map((span) => ({
        at: span.a,
        node: (
          <p
            key={`busy-${span.a}`}
            className="hoursbusy"
            style={{ "--mins": span.b - span.a } as CSSProperties}
          >
            {`Busy on your calendar, ${busyText(span)}`}
          </p>
        )
      }))
    ]
      .sort((x, y) => x.at - y.at)
      .map((x) => x.node);

  return (
    <>
      <h1>{longDay(S.now, zone)}</h1>
      <p className="sub">
        {sub}{" "}
        <Link className="textlink" href="/review">
          Review
        </Link>
      </p>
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
            {daySections(
              day.blocks,
              S.hours,
              day.key,
              S.now,
              zone,
              S.plan.busy
            ).map((s) =>
              s.range ? (
                <HoursBox
                  key={`${s.range.start}-${s.range.end}-${s.range.name}`}
                  range={s.range}
                  color={weekColor(names, s.range.name)}
                  empty={!s.blocks.length}
                >
                  {held(s)}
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
