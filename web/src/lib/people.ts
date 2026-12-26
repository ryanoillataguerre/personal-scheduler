// What the app says about the people you keep up with. Pure, so the wording
// can be tested without a browser.
import type { Person, PersonInput } from '@/types/api';
import { dayKey, plural, shortDate, when } from './format';

/** Two to begin with, offered while the list is empty. */
export const STARTERS: PersonInput[] = [
  { name: 'Partner', times: 3, weeks: 1, sessionMin: 180 },
  { name: 'Friends', times: 1, weeks: 1, sessionMin: 120 },
];

/** "3 times a week", "Once a week" or "Every 3 weeks". */
export const rhythmText = (p: Pick<PersonInput, 'times' | 'weeks'>): string =>
  p.weeks > 1
    ? `Every ${p.weeks} weeks`
    : p.times > 1
      ? `${p.times} times a week`
      : 'Once a week';

/** Where things stand: when you last met, what is next, and what is missing. */
export function standingText(
  p: Person,
  now: number,
  zone: string,
  locale?: string
): { text: string; warn: boolean } {
  const next = p.nextAt === null ? '' : `Next ${when(p.nextAt, now, zone, locale)}`;
  if (p.weeks === 1) {
    if (p.missing[0]) {
      return {
        text: `${plural(p.missing[0], 'time')} left to plan this week${next ? `. ${next}` : ''}`,
        warn: true,
      };
    }
    return { text: next || 'Planned for this week', warn: false };
  }
  if (next) return { text: next, warn: false };
  const last = p.lastAt === null ? '' : `Last on ${shortDate(dayKey(p.lastAt, zone), locale)}. `;
  const due = shortDate(dayKey(p.dueAt ?? now, zone), locale);
  return p.overdue
    ? { text: `${last}Was due ${due}, and nothing is planned`, warn: true }
    : { text: `${last}Due by ${due}`, warn: false };
}
