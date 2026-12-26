// What the backend sends and accepts. These mirror the DTOs in the backend's
// <domain>/types.ts files and state/types.ts.
//
// Instants are epoch milliseconds. Dates without a time ("YYYY-MM-DD") and
// times of day ("HH:MM") are strings.

/** One stretch of workable time on a day. Times are "HH:MM" in local time. */
export interface HourRange {
  start: string;
  end: string;
  /** What this block of hours is called (e.g. "focus"). */
  name?: string | null;
  /** Reserved for work that picks its name. Only meaningful on a named block. */
  strict?: boolean;
  /** Minutes of the block kept free: nothing is planned into them. Absent for none. */
  freeMin?: number;
}

export interface Hours {
  /** Default week. Keys are ISO weekdays: "1" Monday through "7" Sunday. */
  weekly: Record<string, HourRange[]>;
  /** Specific dates ("YYYY-MM-DD") that replace the default. [] is a day off. */
  overrides: Record<string, HourRange[]>;
  /** The kinds of day, each with its own hours. The server always sends them. */
  types?: DayType[];
  /** Dates set to one of those, by its id. One-off hours win over it. */
  days?: Record<string, DayTypeId>;
}

export type DayTypeId = 'short' | 'long' | 'off';

export interface DayType {
  id: DayTypeId;
  name: string;
  ranges: HourRange[];
}

export interface Settings {
  zone: string;
  /**
   * False while the zone is still the server's guess, as for a new account.
   * The app then sends this browser's zone once. Read-only.
   */
  zoneConfirmed: boolean;
  graceMin: number;
  horizonDays: number;
  bufferMin: number;
  /** Null for no alert. */
  reminderMin: number | null;
  busyCalendars: string[];
  deadlineCushionHours: number;
  /** When the morning brief is sent, "HH:MM". Null for never. */
  morningAt: string | null;
  /** When the day is closed: "HH:MM", or "work" for when its work ends. Null for never. */
  eveningAt: string | null;
  /** When, on a Sunday, the week ahead is laid out. Null for never. */
  weekAt: string | null;
  /** Whether to be told when something is slipping. */
  alerts: boolean;
}

/** What notifications are set up with. */
export interface NoticeSetup {
  /** The server's key, which a browser needs to agree to its messages. */
  publicKey: string;
  devices: { id: string; userAgent: string | null; createdAt: number }[];
}

export interface Task {
  id: string;
  title: string;
  /** 1 is most important, 4 is least. */
  priority: number;
  durationMin: number;
  doneMin: number;
  minChunkMin: number;
  /** Named blocks of hours it may go in. Empty for any. */
  blocks: string[];
  tags: string[];
  notes: string;
  status: 'open' | 'done' | 'lapsed';
  missedCount: number;
  createdAt: number;
  completedAt: number | null;
  /** Set on occurrences of a habit. */
  habitId: string | null;
  dueDate: string | null;
  startDate: string | null;
  /** "YYYY-MM-DDTHH:MM" on your clock: an event, which stays at that time. */
  fixedAt: string | null;
}

/** What a task's sheet sends. */
export interface TaskInput {
  title: string;
  priority: number;
  durationMin: number;
  minChunkMin: number;
  blocks: string[];
  tags: string[];
  notes: string;
  dueDate: string | null;
  startDate: string | null;
  /** "YYYY-MM-DDTHH:MM" on your clock: an event, which stays at that time. */
  fixedAt: string | null;
}

export type HabitKind = 'daily' | 'days' | 'hours';

/** What a habit's sheet sends. */
export interface HabitInput {
  title: string;
  kind: HabitKind;
  priority: number;
  sessionMin: number;
  daysPerWeek: number;
  weeklyMin: number;
  minChunkMin: number;
  maxPerDayMin: number | null;
  blocks: string[];
  tags: string[];
  /** What to do in it, or anything to remember. Shown on its calendar events. */
  notes: string;
  /** ISO weekdays it is kept to. Empty for any day. */
  days: number[];
  timeFrom: string | null;
  timeTo: string | null;
}

export interface HabitProgress {
  /** Can pass weekTargetMin when extra time is logged. */
  weekDoneMin: number;
  weekTargetMin: number;
  nextStart: number | null;
  current: 'open' | 'done' | 'lapsed' | 'none';
  noRoomMin: number;
}

export interface Habit extends HabitInput {
  id: string;
  /** False while paused. */
  active: boolean;
  progress: HabitProgress;
}

/** A planned stretch of calendar time. */
export interface Block {
  id: string;
  taskId: string;
  start: number;
  end: number;
  status: 'planned' | 'done';
  /** It ended while the server was off, and waits for an answer. */
  held?: boolean;
}

export interface PlanInfo {
  /** When the plan was last rebuilt. 0 for never. */
  at: number;
  /**
   * What found no room, and why. hours: there are none it may go in. gap: none
   * as long as its smallest piece. full: other work has them.
   */
  unscheduled: { taskId: string; minutes: number; why?: 'hours' | 'gap' | 'full' }[];
  urgent: string[];
  late: string[];
  lastMissed: { at: number; count: number } | null;
  /** The calendar's busy time the plan was built around, in time order. */
  busy: { start: number; end: number }[];
  /** This week and the next, as far as the plan covers them. */
  weeks: WeekFit[];
}

/** One week's hours against what has to happen in it. */
export interface WeekFit {
  /** Its Monday, "YYYY-MM-DD". */
  start: string;
  openMin: number;
  mustMin: number;
}

/** What the plan would be with a task added or changed. Nothing is saved. */
export interface PlanPreview {
  /** A new task has an id that will not be kept. */
  task: Task;
  blocks: Block[];
  plan: PlanInfo;
}

/** What a model made of a line. Null for what the line does not say. */
export interface ReadFacts {
  title: string;
  priority: number | null;
  durationMin: number | null;
  dueDate: string | null;
  startDate: string | null;
  fixedAt: string | null;
}

/** A task a model found in pasted text. */
export interface FoundTask extends ReadFacts {
  /** Who the text gives it to, by name. Null for you, or nobody. */
  who: string | null;
}

export interface CalendarInfo {
  id: string;
  name: string;
  primary: boolean;
}

/** Whether nothing is planned over a calendar's events, they are only shown, or neither. */
export type CalendarUse = 'blocks' | 'shown' | 'off';

/** An account whose calendars are read. */
export interface CalendarAccount {
  id: string;
  provider: 'google' | 'icloud';
  address: string;
  /** Why the last reading failed. Its events are then as last read. */
  error: string | null;
  readAt: number | null;
  calendars: { id: string; name: string; color: string | null; use: CalendarUse }[];
}

/** Something on one of those calendars. */
export interface CalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  /** Nothing is planned over it. */
  blocks: boolean;
}

/** What the sheet for someone sends. */
export interface PersonInput {
  name: string;
  /** Times a week, when `weeks` is 1. */
  times: number;
  /** Once every this many weeks. */
  weeks: number;
  sessionMin: number;
}

/** Someone to keep up with, and how things stand. */
export interface Person extends PersonInput {
  id: string;
  lastAt: number | null;
  nextAt: number | null;
  /** Times still to find room for: this week, and next. */
  missing: [number, number];
  /** For someone every few weeks: when the next time is due. */
  dueAt: number | null;
  overdue: boolean;
}

/** Time kept for someone. Work is never planned over it. */
export interface Kept {
  id: string;
  personId: string;
  name: string;
  start: number;
  end: number;
  /** The calendar event that runs into it, if one does. */
  clash: string | null;
}

export interface BackupStatus {
  last: { file: string; at: number; bytes: number } | null;
  keep: number;
  dir: string;
}

/** Everything the app draws from. GET /state returns it, and so does every change. */
export interface State {
  /** The server's clock. */
  now: number;
  /** Who is signed in. */
  me: {
    email: string | null;
    displayName: string | null;
    /** They run this server: they see invites, members and backups. */
    isOwner: boolean;
  };
  tasks: Task[];
  habits: Habit[];
  blocks: Block[];
  hours: Hours;
  settings: Settings;
  plan: PlanInfo;
  google: {
    configured: boolean;
    connected: boolean;
    /** Its calendars are in `accounts`, and `calendars` is empty. */
    linked: boolean;
    error: string | null;
    calendars: CalendarInfo[];
    redirectUri: string;
  };
  accounts: CalendarAccount[];
  /** From today to the end of the plan, in time order. */
  events: CalendarEvent[];
  people: Person[];
  /** From the start of this week on, in time order. */
  kept: Kept[];
  /** What the server can help with when adding a task. */
  helpers: { voice: boolean; reader: boolean };
  /** Null unless you are the owner of the server. */
  backup: BackupStatus | null;
}

/** One signed-in browser of yours. */
export interface SessionInfo {
  id: string;
  userAgent: string | null;
  createdAt: number;
  lastSeenAt: number;
  /** The browser you are looking at. */
  current: boolean;
}

/** An address the owner has allowed to make an account. */
export interface Invite {
  id: string;
  email: string;
  createdAt: number;
  /** Null until they first sign in. */
  acceptedAt: number | null;
}

/** An account, as the owner sees it. */
export interface Member {
  id: string;
  email: string | null;
  displayName: string | null;
  isOwner: boolean;
  joinedAt: number;
  /** Null if none of their browsers is signed in. */
  lastSeenAt: number | null;
}

/** A planned block that came off the plan without being done. */
export interface ReviewOutcome {
  id: string;
  /** Null once the task has been deleted. */
  taskId: string | null;
  habitId: string | null;
  title: string;
  kind: 'missed' | 'skipped';
  start: number;
  end: number;
}

/** A habit's week: minutes done against minutes asked. */
export interface ReviewHabitWeek {
  habitId: string;
  title: string;
  kind: HabitKind;
  sessionMin: number;
  doneMin: number;
  targetMin: number;
}

export interface ReviewWeek {
  /** The Monday the week starts on, "YYYY-MM-DD". */
  start: string;
  doneMin: number;
  missed: number;
  skipped: number;
  tasksDone: number;
  habits: ReviewHabitWeek[];
}

/** What GET /review answers with: today, then each recent week. */
export interface Review {
  now: number;
  today: {
    doneMin: number;
    items: {
      title: string;
      habitId: string | null;
      taskId: string;
      minutes: number;
    }[];
    byTag: { tag: string; minutes: number }[];
    outcomes: ReviewOutcome[];
  };
  /** This week first. */
  weeks: ReviewWeek[];
}
