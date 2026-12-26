import { DateTime } from 'luxon';
import SettingsService from '../settings/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import dbClient, { Db, toJson } from '../utils/prisma.js';
import {
  DAY_TYPE_IDS,
  type DayTypeId,
  Hours,
  parseHours,
  pruneOverrides,
  upgradeHours,
  withDay,
} from './hours.js';

class HoursService {
  constructor(private db: Db = dbClient) {}

  async get(userId: string): Promise<Hours> {
    const row = await new SettingsService(this.db).row(userId);
    return upgradeHours(row.hours as unknown as Hours);
  }

  /** Check the hours the app sent and save them, dropping one-off days that have passed. */
  async save(userId: string, raw: unknown, now = Date.now()): Promise<void> {
    let hours: Hours;
    try {
      hours = parseHours(raw);
    } catch (e) {
      throw new BadRequestError((e as Error).message);
    }
    // Kinds of day picked for dates are set by setDay, and are not in what the
    // Hours page saves. A date given one-off hours there no longer has one.
    const stored = await this.get(userId);
    const days = Object.fromEntries(
      Object.entries(stored.days ?? {}).filter(([d]) => !hours.overrides[d])
    );
    await this.write(userId, { types: stored.types, ...hours, days }, now);
  }

  /** Make a date one of the kinds of day, or give it back its usual hours. */
  async setDay(
    userId: string,
    date: string,
    type: unknown,
    now = Date.now()
  ): Promise<void> {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !DateTime.fromISO(date).isValid ||
      !(type === null || DAY_TYPE_IDS.includes(type as DayTypeId))
    ) {
      throw new BadRequestError('Pick a date and a kind of day.');
    }
    const hours = await this.get(userId);
    await this.write(
      userId,
      withDay(hours, date, type as DayTypeId | null),
      now
    );
  }

  private async write(userId: string, hours: Hours, now: number) {
    const { zone } = await new SettingsService(this.db).get(userId);
    await this.db.userSettings.update({
      where: { userId },
      data: { hours: toJson(pruneOverrides(hours, now, zone)) },
    });
  }
}

export default HoursService;
