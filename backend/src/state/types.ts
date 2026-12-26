import type { Block } from '@prisma/client';
import type { BackupStatus } from '../backups/service.js';
import type { CalendarAccountDto, EventDto } from '../calendars/types.js';
import type { CalendarInfo } from '../google/service.js';
import type { HabitDto, HabitProgress } from '../habits/types.js';
import type { Hours } from '../hours/hours.js';
import type { KeptDto, PersonDto } from '../people/types.js';
import type { PlanInfo } from '../plan/types.js';
import type { Settings } from '../settings/service.js';
import type { TaskDto } from '../tasks/types.js';

/** A planned stretch of calendar time, as the API returns it. */
export interface BlockDto {
  id: string;
  taskId: string;
  /** Epoch milliseconds. */
  start: number;
  end: number;
  status: 'planned' | 'done';
  /** It ended while the server was off, and waits for an answer. */
  held: boolean;
}

export const toBlockDto = (b: Block): BlockDto => ({
  id: b.id,
  taskId: b.taskId,
  start: b.start.getTime(),
  end: b.end.getTime(),
  status: b.status.toLowerCase() as BlockDto['status'],
  held: b.held,
});

/**
 * Everything the app draws from, in one answer. GET /state returns it, and
 * so does every change, so the app never has to ask twice.
 */
export interface State {
  /** The server's clock, epoch milliseconds. */
  now: number;
  /** Who is signed in. */
  me: {
    email: string | null;
    displayName: string | null;
    /** They run this server: they see invites, members and backups. */
    isOwner: boolean;
  };
  /** Open and recently finished tasks, and the habit occurrences on the plan. */
  tasks: TaskDto[];
  habits: (HabitDto & { progress: HabitProgress })[];
  /** Blocks from today on, and earlier ones that are held for an answer. */
  blocks: BlockDto[];
  hours: Hours;
  settings: Settings;
  plan: PlanInfo;
  google: {
    /** The server has an OAuth client. */
    configured: boolean;
    /** This user's calendar is connected. */
    connected: boolean;
    /** The account signed in with is also in `accounts`, so its calendars are there. */
    linked: boolean;
    error: string | null;
    calendars: CalendarInfo[];
    redirectUri: string;
  };
  /** The calendar accounts whose events are read. */
  accounts: CalendarAccountDto[];
  /** What is on those calendars, from today to the end of the plan. */
  events: EventDto[];
  /** Who to keep up with, and how things stand with each. */
  people: PersonDto[];
  /** Time kept for them, from the start of this week on. */
  kept: KeptDto[];
  /** What this server can help with when adding a task. */
  helpers: {
    /** A recording can be turned into text: POST /voice. */
    voice: boolean;
    /** A model can read what the app's rules cannot: POST /read. */
    reader: boolean;
  };
  /** Database backups. Null for everyone but the owner of the server. */
  backup: BackupStatus | null;
}
