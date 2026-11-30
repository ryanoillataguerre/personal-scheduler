"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  ReactNode,
} from "react";
import type { LogTarget } from "@/lib/log";
import type { MarkMode } from "@/lib/mark";
import type { Block, Habit, Hours, Task } from "@/types/api";

/** The sheet that is open, if any. `null` inside means a new task or habit. */
export type OpenSheet =
  | { kind: "task"; task: Task | null; key: number }
  | { kind: "habit"; habit: Habit | null; key: number }
  | { kind: "log"; target: LogTarget; key: number }
  | { kind: "mark"; block: Block; task: Task; mode: MarkMode; key: number }
  | null;

// What the screens share that is not from the server, and that has to
// outlive a move from one tab to another.
interface UiContextType {
  /** Show only work with this tag on the Tasks and Habits tabs. */
  tagFilter: string | null;
  setTagFilter: (tag: string | null) => void;
  /** Unsaved edits on the Hours tab. Null when nothing has been changed. */
  hoursDraft: Hours | null;
  setHoursDraft: (hours: Hours | null) => void;
  sheet: OpenSheet;
  /** Open the task sheet: for this task, or for a new one. */
  openTask: (task: Task | null) => void;
  /** Open the habit sheet: for this habit, or for a new one. */
  openHabit: (habit: Habit | null) => void;
  /** Open the sheet for logging time on a task or habit. */
  openLog: (target: LogTarget) => void;
  /** Open the sheet that asks how a block on the plan went. */
  openMark: (block: Block, task: Task, mode: MarkMode) => void;
  closeSheet: () => void;
}

const UiContext = createContext<UiContextType | undefined>(undefined);

export function UiProvider({ children }: { children: ReactNode }) {
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [hoursDraft, setHoursDraft] = useState<Hours | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  // A new key each time a sheet opens gives it a fresh form.
  const opened = useRef(0);

  const openTask = useCallback((task: Task | null) => {
    setSheet({ kind: "task", task, key: ++opened.current });
  }, []);
  const openHabit = useCallback((habit: Habit | null) => {
    setSheet({ kind: "habit", habit, key: ++opened.current });
  }, []);
  const openLog = useCallback((target: LogTarget) => {
    setSheet({ kind: "log", target, key: ++opened.current });
  }, []);
  const openMark = useCallback((block: Block, task: Task, mode: MarkMode) => {
    setSheet({ kind: "mark", block, task, mode, key: ++opened.current });
  }, []);
  const closeSheet = useCallback(() => setSheet(null), []);

  return (
    <UiContext.Provider
      value={{
        tagFilter,
        setTagFilter,
        hoursDraft,
        setHoursDraft,
        sheet,
        openTask,
        openHabit,
        openLog,
        openMark,
        closeSheet,
      }}
    >
      {children}
    </UiContext.Provider>
  );
}

export function useUi(): UiContextType {
  const context = useContext(UiContext);
  if (!context) {
    throw new Error("useUi must be used inside a UiProvider");
  }
  return context;
}
