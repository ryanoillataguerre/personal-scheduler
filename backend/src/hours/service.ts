import SettingsService from '../settings/service.js';
import { BadRequestError } from '../utils/errors/index.js';
import dbClient, { Db, toJson } from '../utils/prisma.js';
import { Hours, parseHours, pruneOverrides, upgradeHours } from './hours.js';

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
    const { zone } = await new SettingsService(this.db).get(userId);
    await this.db.userSettings.update({
      where: { userId },
      data: { hours: toJson(pruneOverrides(hours, now, zone)) },
    });
  }
}

export default HoursService;
