// Notifications: which devices get them, and what has been sent.
import { DateTime } from 'luxon';
import StateService from '../state/service.js';
import { BadGatewayError, BadRequestError } from '../utils/errors/index.js';
import logger from '../utils/logger.js';
import dbClient, { Db } from '../utils/prisma.js';
import { decrypt, encrypt } from '../utils/secrets.js';
import {
  makeKeys,
  parseTarget,
  type PushKeys,
  send,
  type Send,
} from './push.js';
import { due, type Message } from './words.js';

/** The most alerts in one day. What is left over waits for tomorrow. */
export const ALERTS_A_DAY = 3;
const KEY = 'push';
const MOST_DEVICES = 20;

export interface DeviceDto {
  id: string;
  userAgent: string | null;
  createdAt: number;
}

class NoticesService {
  constructor(
    private db: Db = dbClient,
    private sender: Send = send
  ) {}

  /**
   * The keys this server signs with, made the first time they are needed. If
   * they can no longer be read, new ones are made. Every device agreed to
   * the old ones, so each has to be turned on again.
   */
  async keys(): Promise<PushKeys> {
    const row = await this.db.serverKey.findUnique({ where: { name: KEY } });
    if (row) {
      try {
        return decrypt<PushKeys>(row.value);
      } catch {
        logger.warn('The push keys cannot be read. Making new ones.');
        await this.db.device.deleteMany({});
        await this.db.serverKey.deleteMany({ where: { name: KEY } });
      }
    }
    // Two requests at once: whichever is stored first is the one used.
    await this.db.serverKey.createMany({
      data: [{ name: KEY, value: encrypt(makeKeys()) }],
      skipDuplicates: true,
    });
    const stored = await this.db.serverKey.findUniqueOrThrow({
      where: { name: KEY },
    });
    return decrypt<PushKeys>(stored.value);
  }

  async devices(userId: string): Promise<DeviceDto[]> {
    const rows = await this.db.device.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((d) => ({
      id: d.id,
      userAgent: d.userAgent,
      createdAt: d.createdAt.getTime(),
    }));
  }

  /**
   * Send to a device from now on. A browser belongs to whoever turned it on
   * there last, so one person's plan never shows on another's screen.
   */
  async add(userId: string, body: unknown, userAgent?: string): Promise<void> {
    const target = parseTarget(body);
    const { endpoint } = target;
    const known = await this.db.device.findUnique({ where: { endpoint } });
    if (
      known?.userId !== userId &&
      (await this.db.device.count({ where: { userId } })) >= MOST_DEVICES
    ) {
      throw new BadRequestError(
        'Turn off notifications on another device first.'
      );
    }
    const data = { ...target, userId, userAgent: userAgent?.slice(0, 300) };
    await this.db.device.upsert({
      where: { endpoint },
      create: data,
      update: data,
    });
  }

  async remove(userId: string, endpoint: unknown): Promise<void> {
    await this.db.device.deleteMany({
      where: { userId, endpoint: String(endpoint ?? '') },
    });
  }

  /** Send one message to all of someone's devices. Answers how many got it. */
  private async deliver(
    userId: string,
    message: Pick<Message, 'key' | 'title' | 'body' | 'url'>
  ): Promise<number> {
    const devices = await this.db.device.findMany({ where: { userId } });
    if (!devices.length) return 0;
    const keys = await this.keys();
    const payload = JSON.stringify({
      tag: message.key,
      title: message.title.slice(0, 120),
      // The makers take 4 KB at most, and a screen shows far less.
      body: message.body.slice(0, 600),
      url: message.url,
    });
    const results = await Promise.all(
      devices.map(async (d) => {
        try {
          const result = await this.sender(d, payload, keys);
          if (result === 'gone') {
            await this.db.device.deleteMany({ where: { id: d.id } });
          }
          return result === 'sent';
        } catch (e) {
          logger.warn(`A notification was not sent: ${(e as Error).message}`);
          return false;
        }
      })
    );
    return results.filter(Boolean).length;
  }

  /** A message asked for in Settings, to see that they arrive. */
  async test(userId: string): Promise<void> {
    const sent = await this.deliver(userId, {
      key: 'test',
      title: 'Dayloop can reach you',
      body: 'This is how the morning brief and alerts will arrive.',
      url: '/settings',
    });
    if (!sent) {
      throw new BadGatewayError(
        'It could not be sent. Turn notifications off and on again on this device.'
      );
    }
  }

  /** Send someone what is due now and was not sent before. */
  async sendDue(userId: string, now = Date.now()): Promise<void> {
    const state = await new StateService(this.db).get(userId, now, true);
    const today = DateTime.fromMillis(now, { zone: state.settings.zone })
      .startOf('day')
      .toJSDate();
    const missed = await this.db.blockOutcome.count({
      where: { userId, kind: 'Missed', start: { gte: today } },
    });
    const messages = due(state, missed);
    if (!messages.length) return;
    const before = await this.db.notice.findMany({
      where: { userId, key: { in: messages.map((m) => m.key) } },
      select: { key: true },
    });
    const sent = new Set(before.map((n) => n.key));
    let left =
      ALERTS_A_DAY -
      (await this.db.notice.count({
        where: { userId, kind: 'Alert', at: { gte: today } },
      }));
    for (const m of messages) {
      if (sent.has(m.key)) continue;
      if (m.kind === 'Alert' && left <= 0) continue;
      // Written down first: better one missed than the same one every minute.
      const { key, kind, title, body, url } = m;
      const notice = await this.db.notice.create({
        data: { userId, key, kind, title, body, url, at: new Date(now) },
      });
      if (await this.deliver(userId, m)) {
        if (kind === 'Alert') left--;
      } else {
        // Nothing took it, so it is tried again on the next round.
        await this.db.notice.delete({ where: { id: notice.id } });
      }
    }
  }

  /** Everyone with a device. One person's failure does not stop the rest. */
  async sendAll(now = Date.now()): Promise<void> {
    const rows = await this.db.device.findMany({
      distinct: ['userId'],
      select: { userId: true },
    });
    for (const { userId } of rows) {
      try {
        await this.sendDue(userId, now);
      } catch (e) {
        logger.error(`Notifications failed for user ${userId}:`, e);
      }
    }
    // What was sent long ago is only in the way. A year keeps every key that
    // could still come up again.
    await this.db.notice.deleteMany({
      where: { at: { lt: new Date(now - 365 * 86_400_000) } },
    });
  }
}

export default NoticesService;
