import type { Transaction } from '../shared/snapshot.ts';
import { formatDates, parseDateParts } from './dashboard-data.ts';
import { addDays, dayInMonth } from './schedule.ts';

/** Inclusive dates as YYYY-MM-DD. */
export interface DateRange {
  from: string;
  to: string;
}

export const presets = [
  { value: 'all', label: 'All time' },
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-30-days', label: 'Last 30 days' },
  { value: 'last-90-days', label: 'Last 90 days' },
  { value: 'last-12-months', label: 'Last 12 months' },
  { value: 'this-year', label: 'This year' },
  { value: 'last-year', label: 'Last year' },
] as const;

/** Offered where dates after today can be estimated. */
export const futurePresets = [
  { value: 'next-3-months', label: 'Next 3 months' },
  { value: 'next-12-months', label: 'Next 12 months' },
] as const;

export const defaultPeriod = 'last-12-months';

const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The year start used until another is chosen in Settings, as MM-DD. */
export const calendarYear = '01-01';

const range = (from: Date, to: Date): DateRange => ({ from: dateKey(from), to: dateKey(to) });

/** Whole months, counting from January of the given year. */
export const monthRange = (year: number, month: number, count = 1) =>
  range(new Date(year, month, 1), new Date(year, month + count, 0));

/** The year beginning on a start date, as MM-DD, in a calendar year. */
function yearFrom(year: number, yearStart: string) {
  const [month, day] = yearStart.split('-').map(Number);
  return range(new Date(year, month - 1, day), new Date(year + 1, month - 1, day - 1));
}

/** The user's year that today is in, or one a number of years away. */
export function yearRange(today: Date, yearStart: string, offset = 0) {
  const year = today.getFullYear();
  const started = dateKey(today).slice(5) >= yearStart;
  return yearFrom((started ? year : year - 1) + offset, yearStart);
}

/** Such as 2026 for a calendar year, or 2026/27 for one of the user's own. Null for other dates. */
export function yearName({ from, to }: DateRange, yearStart: string) {
  const year = Number(from.slice(0, 4));
  if (from === `${year}-01-01` && to === `${year}-12-31`) return String(year);
  if (from !== `${year}-${yearStart}` || to !== yearFrom(year, yearStart).to) return null;
  return `${year}/${String(year + 1).slice(2)}`;
}

/** From tomorrow to the same day of the month a number of months later. */
const monthsAhead = (count: number, today: Date) =>
  range(addDays(today, 1), dayInMonth(today.getFullYear(), today.getMonth() + count, today.getDate()));

/** A period for chosen dates, in either order. */
export function customPeriod(a: string, b: string) {
  return a <= b ? `${a}..${b}` : `${b}..${a}`;
}

/** Whether text is a preset or valid dates in order. Pass a last date to also allow presets for the days ahead. */
export function isPeriod(text: string, latest?: string) {
  if ([...presets, ...(latest ? futurePresets : [])].some(({ value }) => value === text)) return true;
  const dates = /^(\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)$/.exec(text)?.slice(1);
  if (!dates?.every(date => date >= '1900' && dateKey(parseDateParts(date)) === date)) return false;
  return dates[0] <= dates[1] && !(latest && dates[1] > latest);
}

/** The dates a period covers, or null for all of them. */
export function periodRange(period: string, today: Date, yearStart: string): DateRange | null {
  const year = today.getFullYear();
  const month = today.getMonth();
  switch (period) {
    case 'this-month':
      return monthRange(year, month);
    case 'last-month':
      return monthRange(year, month - 1);
    case 'last-30-days':
      return range(addDays(today, -29), today);
    case 'last-90-days':
      return range(addDays(today, -89), today);
    case 'last-12-months':
      return monthRange(year, month - 11, 12);
    case 'this-year':
      return yearRange(today, yearStart);
    case 'last-year':
      return yearRange(today, yearStart, -1);
    case 'next-3-months':
      return monthsAhead(3, today);
    case 'next-12-months':
      return monthsAhead(12, today);
    default: {
      const [from, to] = period.split('..');
      return from && to ? { from, to } : null;
    }
  }
}

export function filterByPeriod<Row extends Pick<Transaction, 'dateStr'>>(
  rows: Row[],
  period: string,
  today: Date,
  yearStart: string,
) {
  const dates = periodRange(period, today, yearStart);
  return dates ? rows.filter(({ dateStr }) => dateStr >= dates.from && dateStr <= dates.to) : rows;
}

/** Names a preset, a whole month or a whole year, and otherwise gives the dates. */
export function periodLabel(period: string, today: Date, yearStart: string) {
  const preset = [...presets, ...futurePresets].find(({ value }) => value === period);
  const dates = periodRange(period, today, yearStart);
  if (preset || !dates) return preset?.label ?? 'All time';
  const from = parseDateParts(dates.from);
  const year = from.getFullYear();
  if (dates.to === monthRange(year, from.getMonth()).to && from.getDate() === 1) {
    return from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }
  return yearName(dates, yearStart) ?? formatDates(dates);
}

/** Whether a range is made up of whole calendar months. */
export function isWholeMonths({ from, to }: DateRange) {
  const end = parseDateParts(to);
  return from.endsWith('-01') && to === monthRange(end.getFullYear(), end.getMonth()).to;
}

/** Every date in a range. */
export function datesIn({ from, to }: DateRange) {
  const dates: string[] = [];
  for (let date = parseDateParts(from); dateKey(date) <= to; date = addDays(date, 1)) dates.push(dateKey(date));
  return dates;
}

export interface Bucket extends DateRange {
  /** YYYY-MM for a month, or the first date for a week. */
  key: string;
  unit: 'week' | 'month';
}

const maxDaysByWeek = 70;

/** Splits a range into weeks from Monday or, when it is longer than 10 weeks, calendar months. */
export function periodBuckets(dates: DateRange): Bucket[] {
  const days = datesIn(dates);
  const unit = days.length <= maxDaysByWeek ? 'week' : 'month';
  const buckets: Bucket[] = [];
  for (const day of days) {
    const starts = unit === 'week' ? parseDateParts(day).getDay() === 1 : day.endsWith('-01');
    if (starts || buckets.length === 0) {
      buckets.push({ key: unit === 'week' ? day : day.slice(0, 7), unit, from: day, to: day });
    } else {
      buckets.at(-1)!.to = day;
    }
  }
  return buckets;
}

/** Reads one date, month, year or length of time ending today. */
function parsePart(text: string, today: Date, yearStart: string): DateRange | null {
  const length = /^(?:last )?(\d{1,4}) ?(d|days?|w|weeks?|m|months?|y|years?)$/.exec(text);
  if (length) {
    const count = Number(length[1]);
    if (count === 0) return null;
    if (length[2][0] === 'd') return range(addDays(today, 1 - count), today);
    if (length[2][0] === 'w') return range(addDays(today, 1 - count * 7), today);
    const months = length[2][0] === 'y' ? count * 12 : count;
    if (months > 1200) return null;
    return range(addDays(dayInMonth(today.getFullYear(), today.getMonth() - months, today.getDate()), 1), today);
  }

  const spanning = /^((?:19|20)\d\d)\/((?:19|20)?\d\d)$/.exec(text);
  if (spanning) {
    const year = Number(spanning[1]);
    const consecutive = String(year + 1).endsWith(spanning[2]);
    return consecutive && yearStart !== calendarYear ? yearFrom(year, yearStart) : null;
  }

  const numbers = /^((?:19|20)\d\d)(?:-(\d\d))?(?:-(\d\d))?$/.exec(text);
  if (numbers) {
    const [year, month, day] = numbers.slice(1).map(Number);
    if (!numbers[2]) return monthRange(year, 0, 12);
    if (month < 1 || month > 12) return null;
    if (!numbers[3]) return monthRange(year, month - 1);
    const date = new Date(year, month - 1, day);
    return dateKey(date) === text ? { from: text, to: text } : null;
  }

  const named = /^(?:(\d{1,2}) )?([a-z]{3,9})(?: ((?:19|20)\d\d))?$/.exec(text);
  if (!named) return null;
  const month = monthNames.indexOf(named[2].slice(0, 3));
  const fullName =
    month < 0 ? '' : new Date(2024, month, 1).toLocaleDateString('en-GB', { month: 'long' }).toLowerCase();
  if (!fullName.startsWith(named[2])) return null;
  // Without a year, the latest one that has started.
  const day = Number(named[1] ?? 1);
  const thisYear = today.getFullYear();
  const year = named[3] ? Number(named[3]) : new Date(thisYear, month, day) > today ? thisYear - 1 : thisYear;
  if (!named[1]) return monthRange(year, month);
  const date = new Date(year, month, day);
  return date.getMonth() === month && day > 0 ? range(date, date) : null;
}

/**
 * Reads a typed period such as "3 months", "Mar 2025", "2024" or "1 Mar to 15 Apr". Null when unclear.
 * "2025/26" is read only when the user's year is not the calendar year.
 * "Next 3 months" is read only where later dates are allowed.
 */
export function parsePeriod(text: string, today: Date, yearStart: string, allowFuture = false) {
  const query = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const preset = [...presets, ...(allowFuture ? futurePresets : [])].find(({ label }) => label.toLowerCase() === query);
  if (preset) return preset.value;
  const ahead = /^next (\d{1,3}) ?(d|days?|w|weeks?|m|months?|y|years?)$/.exec(query);
  if (ahead) {
    const count = Number(ahead[1]);
    if (!allowFuture || count === 0) return null;
    const unit = ahead[2][0];
    const { from, to } =
      unit === 'd' || unit === 'w'
        ? range(addDays(today, 1), addDays(today, unit === 'd' ? count : count * 7))
        : monthsAhead(unit === 'y' ? count * 12 : count, today);
    return customPeriod(from, to);
  }
  const parts = query.split(/ (?:to|-|–) /).map(part => parsePart(part, today, yearStart));
  const first = parts[0];
  const last = parts.at(-1);
  if (parts.length > 2 || !first || !last || first.from > last.to) return null;
  return customPeriod(first.from, last.to);
}

/** Up to five labels: days for a short period, and otherwise the start of months. */
export function chartTicks(days: string[]) {
  const starts = days.map((day, index) => ({ day, index })).filter(({ day }) => day.endsWith('-01'));
  const byMonth = starts.length > 2;
  const options = byMonth ? starts : days.map((day, index) => ({ day, index }));
  const step = Math.ceil(options.length / 5);
  const severalYears = days[0].slice(0, 4) !== days.at(-1)!.slice(0, 4);
  let labelled = '';
  return options
    .filter((_, index) => index % step === 0)
    .map(({ day, index }) => {
      // Months in several years show each year once.
      const year = day.slice(0, 4);
      const showYear = byMonth && severalYears && year !== labelled;
      labelled = year;
      return {
        index,
        label: parseDateParts(day).toLocaleDateString('en-GB', {
          day: byMonth ? undefined : 'numeric',
          month: 'short',
          year: showYear ? 'numeric' : undefined,
        }),
      };
    });
}
