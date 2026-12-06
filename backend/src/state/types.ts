import type { BackupStatus } from '../backups/service.js';
import type { Provider } from '../auth/oauth.js';
import type { CalendarInfo } from '../calendar/types.js';
import type { HabitDto, HabitProgress } from '../habits/types.js';
import type { Hours } from '../hours/hours.js';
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
}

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
  /** Blocks from today on. */
  blocks: BlockDto[];
  hours: Hours;
  settings: Settings;
  plan: PlanInfo;
  /** The user's calendar, at the provider they sign in with. */
  calendar: {
    provider: Provider;
    /** The server has an OAuth client for that provider. */
    configured: boolean;
    /** This user's calendar is connected. */
    connected: boolean;
    error: string | null;
    calendars: CalendarInfo[];
    redirectUri: string;
  };
  /** Database backups. Null for everyone but the owner of the server. */
  backup: BackupStatus | null;
}
