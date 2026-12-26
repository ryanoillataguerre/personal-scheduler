import type { NoRoom, WeekFit } from './fit.js';
import type { BlockDto } from '../state/types.js';
import type { TaskDto } from '../tasks/types.js';

/** Block edges are rounded to this many minutes. */
export const GRANULARITY_MIN = 5;

/** What the plan would be with a task added or changed. Nothing is saved. */
export interface PlanPreview {
  /** The task as it would be. A new one has an id that will not be kept. */
  task: TaskDto;
  /** Blocks from today on, as in State. */
  blocks: BlockDto[];
  plan: PlanInfo;
}

/** What the last planning run found. Shown as notices in the app. */
export interface PlanInfo {
  /** When the plan was last rebuilt, epoch milliseconds. 0 for never. */
  at: number;
  /** Tasks that did not fully fit in the planning horizon. */
  unscheduled: { taskId: string; minutes: number; why?: NoRoom }[];
  /** Tasks with a deadline that were running out of time and were planned ahead of everything else. */
  urgent: string[];
  /** Tasks that will not be finished by their deadline even so. */
  late: string[];
  /** Blocks swept as missed during the most recent run that found any. */
  lastMissed: { at: number; count: number } | null;
  /**
   * The calendar's busy time this plan was built around, from then to the
   * horizon, in time order. Nothing was planned into it. Epoch milliseconds.
   */
  busy: { start: number; end: number }[];
  /** This week and the next: the hours open, and what has to happen in them. */
  weeks: WeekFit[];
}

export const EMPTY_PLAN: PlanInfo = {
  at: 0,
  unscheduled: [],
  urgent: [],
  late: [],
  lastMissed: null,
  busy: [],
  weeks: [],
};
