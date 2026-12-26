"use client";

import { TaskList } from "@/components/tasks/TaskList";
import { Unreachable } from "@/components/ui/Unreachable";
import { useAppState } from "@/contexts/StateContext";

/** The task list with the screen to itself. */
export default function TasksPage() {
  const { state: S } = useAppState();
  return S ? <TaskList state={S} /> : <Unreachable />;
}
