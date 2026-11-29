/** Block edges are rounded to this many minutes. */
export const GRANULARITY_MIN = 5;

/** What the last planning run found. Shown as notices in the app. */
export interface PlanInfo {
  /** When the plan was last rebuilt, epoch milliseconds. 0 for never. */
  at: number;
  /** Tasks that did not fully fit in the planning horizon. */
  unscheduled: { taskId: string; minutes: number }[];
  /** Tasks with a deadline that were running out of time and were planned ahead of everything else. */
  urgent: string[];
  /** Tasks that will not be finished by their deadline even so. */
  late: string[];
  /** Blocks swept as missed during the most recent run that found any. */
  lastMissed: { at: number; count: number } | null;
}

export const EMPTY_PLAN: PlanInfo = {
  at: 0,
  unscheduled: [],
  urgent: [],
  late: [],
  lastMissed: null,
};
