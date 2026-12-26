import { UserSettings } from '@prisma/client';
import { IANAZone } from 'luxon';
import { DEFAULT_HOURS } from '../hours/hours.js';
import { config } from '../utils/env.js';
import { BadRequestError } from '../utils/errors/index.js';
import dbClient, { Db, toJson, withTx } from '../utils/prisma.js';
import { asRecord, int } from '../utils/validation.js';

export interface Settings {
  /** IANA time zone your work hours are written in. */
  zone: string;
  /**
   * False while the zone is still the server's guess, as it is for a new
   * account. The app then sends the browser's zone once. Saving a zone sets it.
   */
  zoneConfirmed: boolean;
  /** Minutes after a block ends before an unmarked block counts as missed. */
  graceMin: number;
  /** How many days ahead to plan. */
  horizonDays: number;
  /** Gap to leave between blocks. */
  bufferMin: number;
  /** Phone alert this many minutes before each block; null for none. */
  reminderMin: number | null;
  /** Google calendars whose events block time. */
  busyCalendars: string[];
  /** Aim to finish tasks with a deadline this many hours before they are due. */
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

/** A time of day to be notified at, or null for never. Left out, it stays as it was. */
function clock(raw: unknown, was: string | null, extra?: string) {
  if (raw === undefined) return was;
  if (raw === null || raw === '') return null;
  if (raw === extra || /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw))) {
    return String(raw);
  }
  throw new BadRequestError('Times must be like 07:30.');
}

export const toSettings = (row: UserSettings): Settings => ({
  zone: row.zone,
  zoneConfirmed: row.zoneConfirmed,
  graceMin: row.graceMin,
  horizonDays: row.horizonDays,
  bufferMin: row.bufferMin,
  reminderMin: row.reminderMin,
  busyCalendars: row.busyCalendars,
  deadlineCushionHours: row.deadlineCushionHours,
  morningAt: row.morningAt,
  eveningAt: row.eveningAt,
  weekAt: row.weekAt,
  alerts: row.alerts,
});

class SettingsService {
  constructor(private db: Db = dbClient) {}

  /**
   * The user's settings row. It also holds their hours and the last plan's
   * summary. Every user gets one when they are created; a missing one is
   * made here with the defaults.
   */
  async row(userId: string): Promise<UserSettings> {
    const row = await this.db.userSettings.findUnique({ where: { userId } });
    if (row) return row;
    return this.db.userSettings.create({
      data: { userId, zone: config.defaultZone, hours: toJson(DEFAULT_HOURS) },
    });
  }

  async get(userId: string): Promise<Settings> {
    return toSettings(await this.row(userId));
  }

  async update(userId: string, body: unknown): Promise<void> {
    const b = asRecord(body);
    const cur = await this.get(userId);
    const zone = String(b.zone ?? cur.zone);
    if (!IANAZone.isValidZone(zone)) {
      throw new BadRequestError(
        `"${zone}" is not a time zone name like America/Los_Angeles.`
      );
    }
    const next: Settings = {
      zone,
      zoneConfirmed: cur.zoneConfirmed || b.zone !== undefined,
      graceMin: int(b.graceMin ?? cur.graceMin, 'Grace period', 0, 720),
      horizonDays: int(b.horizonDays ?? cur.horizonDays, 'Days ahead', 1, 60),
      bufferMin: int(
        b.bufferMin ?? cur.bufferMin,
        'Gap between blocks',
        0,
        120
      ),
      reminderMin:
        b.reminderMin === null
          ? null
          : int(b.reminderMin ?? cur.reminderMin ?? 0, 'Alert', 0, 240),
      busyCalendars: Array.isArray(b.busyCalendars)
        ? b.busyCalendars.map(String).slice(0, 50)
        : cur.busyCalendars,
      deadlineCushionHours: int(
        b.deadlineCushionHours ?? cur.deadlineCushionHours,
        'Deadline cushion',
        0,
        336
      ),
      morningAt: clock(b.morningAt, cur.morningAt),
      eveningAt: clock(b.eveningAt, cur.eveningAt, 'work'),
      weekAt: clock(b.weekAt, cur.weekAt),
      alerts: typeof b.alerts === 'boolean' ? b.alerts : cur.alerts,
    };
    await withTx(this.db, async (tx) => {
      // The alert is part of each calendar event, so a change has to be pushed to Google.
      if (next.reminderMin !== cur.reminderMin) {
        await tx.block.updateMany({
          where: { userId, status: 'Planned' },
          data: { synced: false },
        });
      }
      await tx.userSettings.update({ where: { userId }, data: next });
    });
  }
}

export default SettingsService;
