import type { Person, PersonTime } from '@prisma/client';
import type { Standing } from './times.js';

/** Someone to keep up with, as the API returns them. */
export interface PersonDto extends Standing {
  id: string;
  name: string;
  /** Times a week, when `weeks` is 1. */
  times: number;
  /** Once every this many weeks. */
  weeks: number;
  sessionMin: number;
}

/** Time kept for someone. Epoch milliseconds. */
export interface KeptDto {
  id: string;
  personId: string;
  name: string;
  start: number;
  end: number;
  /** The event on your calendar that runs into it, if one does. */
  clash: string | null;
}

export const toPersonDto = (p: Person, standing: Standing): PersonDto => ({
  id: p.id,
  name: p.name,
  times: p.times,
  weeks: p.weeks,
  sessionMin: p.sessionMin,
  ...standing,
});

export const toKeptDto = (
  t: PersonTime & { person: Pick<Person, 'name'> },
  clash: string | null
): KeptDto => ({
  id: t.id,
  personId: t.personId,
  name: t.person.name,
  start: t.start.getTime(),
  end: t.end.getTime(),
  clash,
});
