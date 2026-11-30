"use client";

import { HabitSheet } from "@/components/habits/HabitSheet";
import { LogSheet } from "@/components/log/LogSheet";
import { MarkSheet } from "@/components/plan/MarkSheet";
import { TaskSheet } from "@/components/tasks/TaskSheet";
import { Sheet } from "@/components/ui/Sheet";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";

/**
 * The task, habit, log or mark sheet, when one is open. It lives beside the pages and
 * not inside one, because the + button and the Plan tab open the same sheets.
 */
export function Sheets() {
  const { state } = useAppState();
  const { sheet, closeSheet } = useUi();
  if (!sheet || !state) return null;
  return (
    // The key gives each opening its own form, filled in afresh.
    <Sheet key={sheet.key} onClose={closeSheet}>
      {sheet.kind === "task" ? (
        <TaskSheet task={sheet.task} state={state} />
      ) : sheet.kind === "habit" ? (
        <HabitSheet habit={sheet.habit} state={state} />
      ) : sheet.kind === "mark" ? (
        <MarkSheet
          block={sheet.block}
          task={sheet.task}
          mode={sheet.mode}
          state={state}
        />
      ) : (
        <LogSheet target={sheet.target} state={state} />
      )}
    </Sheet>
  );
}
