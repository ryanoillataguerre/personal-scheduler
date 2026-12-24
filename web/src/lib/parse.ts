// Reading what someone types about a task: "Quarterly report 4h by fri p1",
// "Dentist tomorrow at 4:15 for 2 hours", "Clean the garage any time between
// this Thursday to next Sunday". Pure: today and the clock are passed in.
//
// The facts are taken off the text and what is left is the title. A fact with
// its own signpost ("by Friday", "for 2 hours", "at 4:15") is read wherever it
// is. A bare one ("fri", "2h", "3pm") is read only at either end of the line,
// so "Read Friday report" keeps its title.
import { weekdayOf } from './format';

export interface Facts {
  title: string;
  durationMin?: number;
  priority?: number;
  /** "YYYY-MM-DD". */
  dueDate?: string;
  startDate?: string;
  /** "YYYY-MM-DDTHH:MM": it is an event. */
  fixedAt?: string;
  /** "one sitting": not to be split. */
  whole?: boolean;
  tags: string[];
  /** Names of blocks of hours, from "in focus time". */
  blocks: string[];
}

export interface Clock {
  /** Today, "YYYY-MM-DD", where the reader is. */
  today: string;
  /** Minutes since midnight. */
  minute: number;
  /** Names given to blocks of hours. */
  blockNames?: string[];
}

const DAY_MS = 86_400_000;

/** A date some days on from another. */
export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  );
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

const small = ONES.slice(1).join('|');
const tens = Object.keys(TENS).join('|');
const WORDS = `(?:${tens})(?:[ -](?:${ONES.slice(1, 10).join('|')}))?|${small}`;
const COUNT = `\\d+(?:\\.\\d+)?|an?|${WORDS}`;

function count(raw: string): number {
  const w = raw.toLowerCase();
  if (/^\d/.test(w)) return Number(w);
  if (w === 'a' || w === 'an') return 1;
  return w
    .split(/[ -]/)
    .reduce((sum, p) => sum + (TENS[p] ?? Math.max(0, ONES.indexOf(p))), 0);
}

const WEEKDAY =
  'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const NTH = '\\d{1,2}(?:st|nd|rd|th)?';
const DAY =
  `(?:(?:the )?day after tomorrow|today|tonight|tomorrow|tmrw|tmr|(?:(?:this|next|coming) )?(?:${WEEKDAY})` +
  `|(?:${MONTH})\\.? ${NTH}|${NTH} (?:of )?(?:${MONTH})|the \\d{1,2}(?:st|nd|rd|th)|\\d{1,2}/\\d{1,2})`;
const PART = '(?: (?:in the )?(morning|afternoon|evening|night))?';
const TIME = '(?:noon|midday|\\d{1,2}(?::\\d{2})?(?: ?[ap]m)?)';
/** A time that cannot be mistaken for a plain number. */
const CLEAR = '(?:noon|midday|\\d{1,2}:\\d{2}(?: ?[ap]m)?|\\d{1,2} ?[ap]m)';
const HOURS = '(?:hours?|hrs?|h)';
const MINS = '(?:minutes?|mins?|m)';
const LENGTH =
  `(?:half an hour|half hour|(?:an? )?couple (?:of )?hours|(?:${COUNT})(?: and a half|½)? ?${HOURS} and a half` +
  `|(?:${COUNT}) and a half ${HOURS}|(?:${COUNT}) ?${HOURS}(?: ?(?:and )?(?:(?:${COUNT}) ?${MINS}|\\d{2}))?|(?:${COUNT})[ -]?${MINS})`;

function lengthOf(raw: string): number {
  const t = raw.toLowerCase();
  if (/^half/.test(t)) return 30;
  if (/couple/.test(t)) return 120;
  const h = new RegExp(`^(${COUNT})(?: and a half)? ?${HOURS}`).exec(t);
  const half = / and a half/.test(t) ? 30 : 0;
  if (!h) return count(new RegExp(`^(${COUNT})`).exec(t)![1]);
  const m = new RegExp(`^ ?(?:and )?(${COUNT}) ?(?:${MINS})?$`).exec(
    t.slice(h[0].length)
  );
  return Math.round(count(h[1]) * 60) + (m ? count(m[1]) : half);
}

/** The date a day name means, or null for one that does not exist ("Feb 31"). */
function dateOf(raw: string, today: string): string | null {
  const t = raw.toLowerCase().replace(/\./g, '');
  if (/day after tomorrow/.test(t)) return addDays(today, 2);
  if (t === 'today' || t === 'tonight') return today;
  if (/^(tomorrow|tmr)/.test(t)) return addDays(today, 1);
  const named = new RegExp(`^(?:(this|next|coming) )?(${WEEKDAY})$`).exec(t);
  if (named) {
    const want = WEEKDAYS.indexOf(named[2].slice(0, 3)) + 1;
    const from = weekdayOf(today);
    // "Next Sunday" is the one in the week after this, weeks starting Monday.
    // Otherwise it is the nearest one still to come, today included.
    return addDays(
      today,
      named[1] === 'next' ? 7 - from + want : (want - from + 7) % 7
    );
  }
  let month: number;
  let day: number;
  const slash = /^(\d{1,2})\/(\d{1,2})$/.exec(t);
  const nth = /^the (\d+)/.exec(t);
  if (slash) [month, day] = [Number(slash[1]), Number(slash[2])];
  else if (nth) {
    day = Number(nth[1]);
    month = Number(today.slice(5, 7));
    if (day < Number(today.slice(8))) month = (month % 12) + 1;
  } else {
    month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`).test(t)) + 1;
    day = Number(/\d+/.exec(t)![0]);
  }
  const make = (year: number) =>
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  let date = make(Number(today.slice(0, 4)));
  if (date < today) date = make(Number(today.slice(0, 4)) + 1);
  const ms = Date.parse(`${date}T12:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === date
    ? date
    : null;
}

/**
 * Minutes since midnight. With no am or pm, 1 to 7 are taken as afternoon and
 * 8 to 12 as they stand, unless the part of the day says otherwise.
 */
function minutesOf(raw: string, part?: string, half?: string): number | null {
  const t = raw.toLowerCase().replace(' ', '');
  if (t === 'noon' || t === 'midday') return 720;
  const m = /^(\d{1,2})(?::(\d{2}))?([ap]m)?$/.exec(t)!;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  const ap = m[3] ?? half;
  if (ap) {
    if (h > 12) return null;
    h = (h % 12) + (ap === 'pm' ? 12 : 0);
  } else if (part === 'morning') h %= 12;
  else if (part && h < 12) h += 12;
  else if (!part && h > 0 && h < 8) h += 12;
  return h * 60 + min;
}

const clock = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Read the facts out of a line of text. */
export function parseTask(raw: string, now: Clock): Facts {
  const { today } = now;
  const f: Facts = { title: '', tags: [], blocks: [] };
  let part: string | undefined; // morning, afternoon, evening or night
  let day: string | undefined; // the day it is on
  let from: number | undefined; // the time it starts, and ends
  let to: number | undefined;
  let said: string | undefined; // the start, as it was put

  let text = ` ${raw} `
    .replace(/[–—]/g, '-')
    .replace(/\b([ap])\.\s?m\.?(?=[\s,;)]|$)/gi, '$1m')
    .replace(/\bo['’]?clock\b/gi, '')
    // Whisper writes "four fifteen" as 4.15.
    .replace(/\b(at |from |until |till )(\d{1,2})\.([0-5]\d)(?![\d.])/gi, '$1$2:$3')
    .replace(/\b(\d{1,2})\.([0-5]\d)(?= ?[ap]m\b)/gi, '$1:$2')
    .replace(/\s+/g, ' ')
    // How people start when they say a task out loud.
    .replace(/^ (?:(?:u[hm]+|er+|ok(?:ay)?|hey|please)[,.]* )+(?=\S)/i, ' ')
    .replace(/^ (?:remind me to|i (?:need|have|want) to|i've got to|i gotta) (?=\S)/i, ' ');

  const on = (name: string, p?: string): boolean => {
    const date = dateOf(name, today);
    if (!date) return false;
    day = date;
    part ??= /tonight/i.test(name) ? 'night' : p?.toLowerCase();
    return true;
  };
  const span = (a: string, b: string): boolean => {
    const half = /([ap]m)/i.exec(b)?.[1].toLowerCase();
    const end = minutesOf(b, part);
    let start = minutesOf(a, part, half);
    // "11 to 1pm" starts in the morning.
    if (start !== null && end !== null && start >= end) {
      start = minutesOf(a, 'morning');
    }
    if (start === null || end === null || start >= end) return false;
    from = start;
    to = end;
    return true;
  };

  // Each rule: the words, whether it is read anywhere or only at an end of the
  // line, and what to do. Returning false leaves the words in the title.
  type Rule = [string, 'any' | 'edge', (m: string[]) => boolean | void];
  const due = (d: string | null) => {
    if (!d || f.dueDate) return false;
    f.dueDate = d < today ? today : d;
  };
  const start = (d: string | null) => {
    if (!d || f.startDate) return false;
    f.startDate = d;
  };
  const range = (a: string | null, b: string | null) => {
    if (!a || !b || f.startDate || f.dueDate) return false;
    // "This Thursday to Tuesday": the end is the first one after the start.
    const end = b < a ? addDays(b, 7) : b;
    if (end < a) return false;
    f.startDate = a;
    f.dueDate = end;
  };
  const monday = addDays(today, 1 - weekdayOf(today));
  const length = (m: string[]) => {
    if (f.durationMin) return false;
    const min = Math.round(lengthOf(m[1]) / 5) * 5;
    f.durationMin = Math.min(6000, Math.max(5, min));
  };
  const time = (raw: string) => {
    if (from !== undefined) return false;
    if (minutesOf(raw) === null) return false;
    said = raw;
    from = minutesOf(raw)!;
  };
  const LOOSE = '(?:any ?time |some ?time |some ?day )?';

  const rules: Rule[] = [
    ['#([\\p{L}\\d][\\p{L}\\d_-]*)', 'any', (m) => void f.tags.push(m[1])],
    ['p([1-4])', 'any', (m) => {
      if (f.priority) return false;
      f.priority = Number(m[1]);
    }],
    ['(?:with )?priority (?:of )?([1-4]|one|two|three|four)', 'any', (m) => {
      if (f.priority) return false;
      f.priority = count(m[1]);
    }],
    ['(?:with )?(critical|top|high|normal|medium|low)[ -]priority', 'any', (m) => {
      if (f.priority) return false;
      f.priority = { critical: 1, top: 1, high: 2, low: 4 }[m[1].toLowerCase()] ?? 3;
    }],
    ['(?:urgent|asap|as soon as possible)', 'edge', () => {
      if (f.priority) return false;
      f.priority = 1;
    }],
    ['(?:in |all in )?one (?:sitting|go)', 'any', () => void (f.whole = true)],

    // Stretches of days
    [`${LOOSE}(?:between|from) (${DAY}) (?:and|to|through|thru|until|till|-) (${DAY})`, 'any',
      (m) => range(dateOf(m[1], today), dateOf(m[2], today))],
    [`${LOOSE}(${DAY}) ?(?:to|through|thru|-) ?(${DAY})`, 'edge',
      (m) => range(dateOf(m[1], today), dateOf(m[2], today))],
    [`${LOOSE}(?:by |before )?(?:the )?(?:end of (?:the |this )?week|eow)`, 'any', () => {
      const friday = addDays(monday, 4);
      return due(friday < today ? addDays(monday, 6) : friday);
    }],
    [`(?:any ?time |some ?time )(?:during )?(this|next) week`, 'any', (m) =>
      m[1].toLowerCase() === 'next'
        ? range(addDays(monday, 7), addDays(monday, 13))
        : due(addDays(monday, 6))],
    ['(?:during )?(this|next) week', 'edge', (m) =>
      m[1].toLowerCase() === 'next'
        ? range(addDays(monday, 7), addDays(monday, 13))
        : due(addDays(monday, 6))],
    [`${LOOSE}(?:on |over |during )?(this|the|next) weekend`, 'any', (m) => {
      const add = m[1].toLowerCase() === 'next' ? 7 : 0;
      const sat = addDays(monday, 5 + add);
      return range(sat < today ? today : sat, addDays(monday, 6 + add));
    }],

    // One end of a stretch
    [`(?:due |to be done |finished )?(?:by|due(?: by| on)?|until|till|no later than) (${DAY})${PART}(?: (?:at |by )?${CLEAR})?`, 'any',
      (m) => due(dateOf(m[1], today))],
    [`(?:due )?before (${DAY})`, 'any', (m) => {
      const d = dateOf(m[1], today);
      return due(d && addDays(d, -1));
    }],
    [`within (?:the next )?(${COUNT}) (days?|weeks?)`, 'any', (m) =>
      due(addDays(today, count(m[1]) * (/^w/i.test(m[2]) ? 7 : 1)))],
    [`by ${CLEAR}`, 'any', () => due(today)],
    [`(?:starting|beginning|not before|no earlier than|on or after)(?: on| from)? (${DAY})`, 'any',
      (m) => start(dateOf(m[1], today))],
    [`${LOOSE}after (${DAY})`, 'any', (m) => {
      const d = dateOf(m[1], today);
      return start(d && addDays(d, 1));
    }],

    // How long
    [`(?:for|takes?|taking|lasting)(?: about| around| up to)? (${LENGTH})`, 'any', length],
    [`(?:about |around |~)?(${LENGTH})(?: long)?`, 'edge', length],

    // What time
    [`(?:between|from) (${TIME}) (?:and|to|until|till|-) (${TIME})`, 'any', (m) =>
      from === undefined && span(m[1], m[2])],
    [`(?:at )?(${TIME}) ?(?:to|until|till|-) ?(${CLEAR})`, 'edge', (m) =>
      from === undefined && span(m[1], m[2])],
    [`at (${TIME})(?: (?:in the |at )?(morning|afternoon|evening|night))?`, 'any', (m) => {
      if (m[2]) part = m[2].toLowerCase();
      return time(m[1]);
    }],
    [`(${CLEAR})`, 'edge', (m) => time(m[1])],

    // What day
    [`in (${COUNT}) (days?|weeks?)`, 'edge', (m) => {
      if (day) return false;
      day = addDays(today, count(m[1]) * (/^w/i.test(m[2]) ? 7 : 1));
    }],
    [`${LOOSE}on (${DAY})${PART}`, 'any', (m) => !day && on(m[1], m[2])],
    [`${LOOSE}(${DAY})${PART}`, 'edge', (m) => !day && on(m[1], m[2])],
    ['(?:in the |this )(morning|afternoon|evening)', 'edge', (m) => {
      if (part || (!day && !/this/i.test(m[0]))) return false;
      part = m[1].toLowerCase();
      day ??= today;
    }],
    ...(now.blockNames ?? []).map((name): Rule => [
      `(?:in|during) (?:my )?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: (?:time|hours|block))?`,
      'edge',
      () => void f.blocks.push(name),
    ]),
  ];

  // Go round until nothing more comes off: taking one fact off the end of the
  // line can put another there.
  const before = '(^|[\\s,;(]+)';
  const after = '(?=[\\s,;.!)]|$)';
  const compiled = rules.map(([body, where, take]) => ({
    take,
    res:
      where === 'any'
        ? [new RegExp(`${before}(?:${body})${after}`, 'iu')]
        : [
            new RegExp(`${before}(?:${body})[\\s,;.!)]*$`, 'iu'),
            new RegExp(`^([\\s,;(]*)(?:${body})${after}`, 'iu'),
          ],
  }));
  for (let changed = true; changed; ) {
    changed = false;
    for (const { res, take } of compiled) {
      for (const re of res) {
        const m = re.exec(text);
        // The rule's own groups come after the one that holds the space before it.
        if (!m || take([m[0], ...m.slice(2)]) === false) continue;
        text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
        changed = true;
        break;
      }
      if (changed) break;
    }
  }

  // "Tomorrow morning at 7": the part of the day may turn up after the time.
  if (said !== undefined) from = minutesOf(said, part) ?? from;
  if (from !== undefined) {
    // A range of days says nothing a set time does not, except which day.
    let date = day ?? f.startDate ?? f.dueDate;
    date ??= from <= now.minute ? addDays(today, 1) : today;
    f.fixedAt = `${date}T${clock(from)}`;
    if (to !== undefined) f.durationMin ??= to - from;
    delete f.startDate;
    delete f.dueDate;
  } else if (day) {
    // On a day, at no set time: planned that day.
    f.startDate ??= day;
    f.dueDate ??= day;
    if (f.startDate > f.dueDate) f.startDate = f.dueDate;
  }
  if (f.startDate && f.dueDate && f.startDate > f.dueDate) delete f.startDate;

  f.title = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;.])/g, '$1')
    .replace(/^[\s,;.]+|[\s,;]+$/g, '')
    .replace(/[,;\s]+(?:on|at|for|by|and|any ?time|some ?time)$/i, '')
    .replace(/([^.])\.$/, '$1')
    .trim();
  // A time of day with no time to go with it is worth keeping.
  if (part && part !== 'night' && from === undefined && f.title) {
    f.title += ` (${part})`;
  }
  return f;
}

/**
 * Whether what is left in the title still talks about time or effort, so the
 * rules may have missed something and it is worth asking a model.
 */
export const mayHoldMore = (title: string): boolean =>
  /\b(?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weeks?|weekends?|months?|days?|(?:in the )?(?:morning|afternoon|evening)|hours?|hrs?|minutes?|mins?|[ap]m|noon|before|after|until|between|any ?time|some ?time|asap|urgent|priority|due|deadline|quick|early|late|later|soon|once|then|starting)\b/i.test(
    title.replace(/ \((?:morning|afternoon|evening)\)$/, '')
  );
