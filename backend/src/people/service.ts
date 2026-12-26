// The people to keep up with, and the time kept for them. Kept time is the one
// thing work cannot take: it can be moved within its week, not planned over.
import type { Person } from '@prisma/client';
import { DateTime } from 'luxon';
import CalendarsService from '../calendars/service.js';
import type { EventDto } from '../calendars/types.js';
import HoursService from '../hours/service.js';
import type { Interval } from '../scheduler/scheduler.js';
import SettingsService from '../settings/service.js';
import { BadRequestError, NotFoundError } from '../utils/errors/index.js';
import dbClient, { Db } from '../utils/prisma.js';
import { asRecord, int } from '../utils/validation.js';
import { mentions, openSlots, standing, weekOf } from './times.js';
import {
  type KeptDto,
  type PersonDto,
  toKeptDto,
  toPersonDto,
} from './types.js';

const MIN = 60_000;
const DAY = 86_400_000;
/** How far back to look for when you last saw someone. */
const LOOK_BACK_DAYS = 60;
/** How far ahead times are suggested and counted. */
const LOOK_AHEAD_DAYS = 28;

const overlaps = (a: Interval, b: Interval) =>
  a.start < b.end && a.end > b.start;

class PeopleService {
  constructor(private db: Db = dbClient) {}

  /** One of the user's people. Someone else's id is simply not found. */
  private async person(userId: string, id: string): Promise<Person> {
    const person = await this.db.person.findFirst({ where: { id, userId } });
    if (!person) throw new NotFoundError('No such person.');
    return person;
  }

  private parse(body: unknown, was?: Person) {
    const b = asRecord(body);
    const name = String(b.name ?? was?.name ?? '').trim();
    if (!name || name.length > 60) {
      throw new BadRequestError('Give a name, up to 60 characters.');
    }
    const weeks = int(b.weeks ?? was?.weeks ?? 1, 'Weeks', 1, 26);
    const times = int(b.times ?? was?.times ?? 1, 'Times a week', 1, 7);
    const sessionMin = int(
      b.sessionMin ?? was?.sessionMin ?? 120,
      'Length',
      15,
      720
    );
    return { name, weeks, times: weeks > 1 ? 1 : times, sessionMin };
  }

  async create(userId: string, body: unknown, now = Date.now()) {
    return this.db.person.create({
      data: { userId, ...this.parse(body), createdAt: new Date(now) },
    });
  }

  async update(userId: string, id: string, body: unknown): Promise<void> {
    const was = await this.person(userId, id);
    await this.db.person.update({
      where: { id },
      data: this.parse(body, was),
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.db.person.deleteMany({
      where: { id, userId },
    });
    if (!count) throw new NotFoundError('No such person.');
  }

  /** One tap: you saw or spoke to them just now. */
  async seen(userId: string, id: string, now = Date.now()): Promise<void> {
    await this.person(userId, id);
    const at = new Date(now);
    await this.db.personTime.create({
      data: { personId: id, start: at, end: at },
    });
  }

  /**
   * Time already spoken for: what is on the calendars, events added here, and
   * time kept for people.
   */
  private async taken(
    userId: string,
    from: number,
    to: number
  ): Promise<Interval[]> {
    const events = await this.db.block.findMany({
      where: {
        userId,
        start: { lt: new Date(to) },
        end: { gt: new Date(from) },
        task: { fixedAt: { not: null } },
      },
    });
    return [
      ...(await new CalendarsService(this.db).busy(userId, from, to)),
      ...events.map((b) => ({
        start: b.start.getTime(),
        end: b.end.getTime(),
      })),
      ...(await this.kept(userId, from, to)),
    ];
  }

  /** The time kept for people between two moments. Work is planned around it. */
  async kept(userId: string, from: number, to: number): Promise<Interval[]> {
    const rows = await this.db.personTime.findMany({
      where: {
        person: { userId },
        start: { lt: new Date(to) },
        end: { gt: new Date(from) },
      },
      orderBy: { start: 'asc' },
    });
    return rows
      .map((t) => ({ start: t.start.getTime(), end: t.end.getTime() }))
      .filter((t) => t.end > t.start);
  }

  /** The people, how things stand with each, and the time kept for them. */
  async overview(
    userId: string,
    now = Date.now()
  ): Promise<{ people: PersonDto[]; kept: KeptDto[] }> {
    const people = await this.db.person.findMany({
      where: { userId },
      orderBy: [{ weeks: 'asc' }, { times: 'desc' }, { createdAt: 'asc' }],
    });
    if (!people.length) return { people: [], kept: [] };
    const { zone } = await new SettingsService(this.db).get(userId);
    const from = now - LOOK_BACK_DAYS * DAY;
    const to = now + LOOK_AHEAD_DAYS * DAY;
    // Someone every three months was last seen before the calendars go back.
    const times = await this.db.personTime.findMany({
      where: { person: { userId } },
      include: { person: { select: { name: true } } },
      orderBy: { start: 'asc' },
    });
    const events = await new CalendarsService(this.db).events(userId, from, to);
    const contacts = (p: Person): Interval[] => {
      const own = times
        .filter((t) => t.personId === p.id)
        .map((t) => ({ start: t.start.getTime(), end: t.end.getTime() }));
      // A plan with their name on it counts, once, if time is kept for it too.
      const found = events.filter(
        (e) =>
          !e.allDay &&
          mentions(e.title, p.name) &&
          !own.some((t) => overlaps(t, e))
      );
      return [...own, ...found];
    };
    const week = weekOf(now, zone).start;
    const clash = (t: { start: number; end: number; name: string }) =>
      events.find(
        (e: EventDto) =>
          e.blocks && overlaps(e, t) && !e.allDay && !mentions(e.title, t.name)
      )?.title ?? null;
    return {
      people: people.map((p) =>
        toPersonDto(
          p,
          standing(
            { ...p, createdAt: p.createdAt.getTime() },
            contacts(p),
            now,
            zone
          )
        )
      ),
      kept: times
        .filter((t) => t.end > t.start && t.end.getTime() > week)
        .map((t) => {
          const at = {
            start: t.start.getTime(),
            end: t.end.getTime(),
            name: t.person.name,
          };
          return toKeptDto(t, at.end > now ? clash(at) : null);
        }),
    };
  }

  /**
   * Times that could be kept for someone, soonest first. With `timeId`, places
   * that time could move to: in its own week only.
   */
  async slots(
    userId: string,
    id: string,
    timeId?: string,
    now = Date.now()
  ): Promise<Interval[]> {
    const p = await this.person(userId, id);
    const { zone } = await new SettingsService(this.db).get(userId);
    let range = { start: now, end: now + 14 * DAY };
    let minutes = p.sessionMin;
    if (timeId) {
      const time = await this.time(userId, timeId);
      const week = weekOf(time.start.getTime(), zone);
      range = { start: Math.max(now, week.start), end: week.end };
      minutes = (time.end.getTime() - time.start.getTime()) / MIN;
    }
    return this.open(userId, range, minutes, zone);
  }

  private async open(
    userId: string,
    range: Interval,
    minutes: number,
    zone: string
  ): Promise<Interval[]> {
    return openSlots({
      hours: await new HoursService(this.db).get(userId),
      zone,
      from: range.start,
      to: range.end,
      minutes,
      taken: await this.taken(userId, range.start, range.end),
    });
  }

  private async time(userId: string, id: string) {
    const time = await this.db.personTime.findFirst({
      where: { id, person: { userId } },
    });
    if (!time) throw new NotFoundError('No such time.');
    return time;
  }

  /** Read a start on the user's clock and a length, as events have them. */
  private async parseTime(userId: string, body: unknown): Promise<Interval> {
    const { at, minutes } = asRecord(body);
    const { zone } = await new SettingsService(this.db).get(userId);
    const start = DateTime.fromISO(String(at ?? ''), { zone });
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(at ?? '')) ||
      !start.isValid
    ) {
      throw new BadRequestError('Pick a day and a time.');
    }
    const length = int(minutes, 'Length', 15, 720);
    return {
      start: start.toMillis(),
      end: start.toMillis() + length * MIN,
    };
  }

  /** Keep a time for someone. */
  async keep(userId: string, id: string, body: unknown): Promise<void> {
    await this.person(userId, id);
    const { start, end } = await this.parseTime(userId, body);
    await this.db.personTime.create({
      data: { personId: id, start: new Date(start), end: new Date(end) },
    });
  }

  /**
   * Move a kept time. It stays in its week, so that a busy week can shift it
   * and not push it out for good.
   */
  async move(userId: string, id: string, body: unknown): Promise<void> {
    const time = await this.time(userId, id);
    const { zone } = await new SettingsService(this.db).get(userId);
    const to = await this.parseTime(userId, body);
    const week = weekOf(time.start.getTime(), zone);
    if (to.start < week.start || to.start >= week.end) {
      throw new BadRequestError(
        'Move it to another time in the same week, so it still happens.'
      );
    }
    await this.db.personTime.update({
      where: { id },
      data: { start: new Date(to.start), end: new Date(to.end) },
    });
  }

  /** The other side cancelled. Whoever it was for is then short a time again. */
  async cancel(userId: string, id: string): Promise<void> {
    await this.time(userId, id);
    await this.db.personTime.delete({ where: { id } });
  }

  /**
   * Keep time for everyone who is short of it, in this week (0) or the next
   * (1). Whoever is seen most often picks first. Each gets a day to
   * themselves while there are any, and after that shares a free day.
   */
  async place(userId: string, which: unknown, now = Date.now()): Promise<void> {
    const n = int(which, 'Week', 0, 1);
    const { zone } = await new SettingsService(this.db).get(userId);
    const this_ = weekOf(now, zone);
    const week = n ? weekOf(this_.end + DAY, zone) : this_;
    const range = { start: Math.max(now, week.start), end: week.end };
    const { people } = await this.overview(userId, now);
    const dayOf = (ms: number) =>
      DateTime.fromMillis(ms, { zone }).toISODate()!;
    const used = new Set(
      (await this.kept(userId, range.start, range.end)).map((t) =>
        dayOf(t.start)
      )
    );
    const left = new Map(people.map((p) => [p.id, p.missing[n]]));
    for (const [p, share] of [
      ...people.map((p) => [p, false] as const),
      ...people.map((p) => [p, true] as const),
    ]) {
      if (!left.get(p.id)) continue;
      for (const slot of await this.open(userId, range, p.sessionMin, zone)) {
        if (!left.get(p.id)) break;
        if (used.has(dayOf(slot.start)) && !share) continue;
        used.add(dayOf(slot.start));
        left.set(p.id, left.get(p.id)! - 1);
        await this.db.personTime.create({
          data: {
            personId: p.id,
            start: new Date(slot.start),
            end: new Date(slot.end),
          },
        });
      }
    }
  }
}

export default PeopleService;
