"use client";

import { Notices } from "@/components/plan/Notices";
import { NowCard } from "@/components/plan/NowCard";
import { TaskList } from "@/components/tasks/TaskList";
import { Unreachable } from "@/components/ui/Unreachable";
import { WeekGrid } from "@/components/week/WeekGrid";
import { useAppState } from "@/contexts/StateContext";

/** The main screen, under the line: what is on now, what is open, and the days ahead. */
export default function HomePage() {
  const { state: S } = useAppState();
  if (!S) return <Unreachable />;
  return (
    <div className="home">
      <div className="side">
        <Notices state={S} />
        <NowCard state={S} />
        <TaskList state={S} />
      </div>
      <WeekGrid state={S} />
    </div>
  );
}
