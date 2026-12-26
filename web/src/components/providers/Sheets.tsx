"use client";

import { HabitSheet } from "@/components/habits/HabitSheet";
import { LogSheet } from "@/components/log/LogSheet";
import { NotesSheet } from "@/components/composer/NotesSheet";
import { KeptSheet } from "@/components/people/KeptSheet";
import { PersonSheet } from "@/components/people/PersonSheet";
import { BlockSheet } from "@/components/plan/BlockSheet";
import { MarkSheet } from "@/components/plan/MarkSheet";
import { TaskSheet } from "@/components/tasks/TaskSheet";
import { Sheet } from "@/components/ui/Sheet";
import { useAppState } from "@/contexts/StateContext";
import { useUi } from "@/contexts/UiContext";

/**
 * The sheet that is open, if any. It lives beside the pages and not inside
 * one, because several of them open the same sheets.
 */
export function Sheets() {
  const { state } = useAppState();
  const { sheet, closeSheet } = useUi();
  if (!sheet || !state) return null;
  return (
    // The key gives each opening its own form, filled in afresh.
    <Sheet key={sheet.key} onClose={closeSheet}>
      {sheet.kind === "task" ? (
        <TaskSheet task={sheet.task} draft={sheet.draft} state={state} />
      ) : sheet.kind === "block" ? (
        <BlockSheet block={sheet.block} task={sheet.task} state={state} />
      ) : sheet.kind === "habit" ? (
        <HabitSheet habit={sheet.habit} state={state} />
      ) : sheet.kind === "person" ? (
        <PersonSheet person={sheet.person} />
      ) : sheet.kind === "kept" ? (
        <KeptSheet personId={sheet.personId} time={sheet.time} state={state} />
      ) : sheet.kind === "notes" ? (
        <NotesSheet text={sheet.text} state={state} />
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
