import { categoryParts, holdsIncome, transactionFlow } from './account-flows.ts';
import { countedOn, parseDateParts, type DashboardTransaction } from './dashboard-data.ts';
import { monthIndex } from './month-history.ts';
import {
  dateKey,
  datesIn,
  isWholeMonths,
  monthRange,
  periodBuckets,
  periodRange,
  type Bucket,
  type DateRange,
} from './period.ts';
import { addDays, dayInMonth } from './schedule.ts';

export const measures = ['spending', 'income', 'kept'] as const;
export type Measure = (typeof measures)[number];

export const comparisons = [
  { value: 'last-year', label: 'Same dates last year' },
  { value: 'before', label: 'Period before' },
  { value: 'none', label: 'Nothing' },
] as const;
export type CompareWith = (typeof comparisons)[number]['value'];

/** Pounds in the chosen period and the one it is compared with, if any. */
export interface PeriodPair {
  current: number;
  previous: number | null;
}

export interface PeriodComparison extends PeriodPair {
  /** The dates charted. Starts later than chosen when the history does not reach far enough to compare. */
  range: DateRange;
  /** The dates with figures so far, or null when the period is still to come. */
  soFar: DateRange | null;
  /** The whole period compared with, and the part of it that matches the dates so far. */
  baseline: (DateRange & { soFar: DateRange | null }) | null;
  /** Why there is no comparison, or why it starts late. */
  limit: 'history' | 'longer-than-a-year' | null;
  /** Every date charted. */
  days: string[];
  /** Running totals in pounds by date. Each stops at the last date that has happened. */
  running: { current: number[]; previous: number[] | null };
  /** What makes up the total or its change, largest first. */
  drivers: (PeriodPair & { name: string })[];
  /** Weeks or months so far. The first and last can be partial. */
  buckets: (PeriodPair & Bucket)[];
}

/** The dates a page covers. All time runs from the first transaction until today. */
export function chosenRange(
  period: string,
  transactions: DashboardTransaction[],
  today: Date,
  yearStart: string,
): DateRange {
  const now = dateKey(today);
  return periodRange(period, today, yearStart) ?? { from: transactions.at(-1)?.dateStr ?? now, to: now };
}

/** The first date with a full record: the start of the history, or of the next month when it starts partway. */
function historyStart(rows: DashboardTransaction[]) {
  if (rows.length === 0) return null;
  const { date } = rows.reduce((earliest, row) => (row.dateStr < earliest.dateStr ? row : earliest));
  return new Date(date.getFullYear(), date.getMonth() + (date.getDate() > 1 ? 1 : 0), 1);
}

/** Some categories, or every one except those named. Uses the names shown. */
export interface CategorySet {
  covers: 'only' | 'except';
  names: string[];
}

/** The signed pence of a row in a set of categories. */
export function penceIn(row: Pick<DashboardTransaction, 'amountPence' | 'category' | 'split'>, set: CategorySet) {
  return categoryParts(row)
    .filter(([name]) => set.names.includes(name) === (set.covers === 'only'))
    .reduce((sum, [, pence]) => sum + pence, 0);
}

/** A row's contribution in pence. Category figures are net, so refunds reduce them. */
export function contribution(
  row: Pick<DashboardTransaction, 'amountPence' | 'category' | 'split' | 'internalTransfer' | 'flexLabel' | 'moved'>,
  measure: Measure,
  combined: boolean,
  category: string | CategorySet | null,
) {
  if (row.moved) return 0;
  if (measure === 'kept') return row.amountPence;
  const flow = transactionFlow(row, combined);
  if (!flow) return 0;
  if (measure === 'income') return flow.income;
  if (category) {
    const set: CategorySet = typeof category === 'string' ? { covers: 'only', names: [category] } : category;
    // Money coming in is not a refund of everything else.
    return set.covers === 'except' && flow.income > 0 ? 0 : 0 - penceIn(row, set);
  }
  return flow.spending;
}

/** The parts of a change that a row belongs to, with its contribution to each in pence. */
function driverParts(row: DashboardTransaction, measure: Measure, combined: boolean): [name: string, pence: number][] {
  if (row.moved) return [];
  const flow = transactionFlow(row, combined);
  if (measure === 'kept') {
    if (!flow) return [['Flex entries', row.amountPence]];
    return [[flow.income > 0 ? 'Income' : 'Spending', row.amountPence]];
  }
  if (!flow) return [];
  if (measure === 'income') return flow.income > 0 ? [[row.name, flow.income]] : [];
  return categoryParts(row).map(([category, pence]) => [category, -pence]);
}

/** The matching date a year earlier. The end of February matches the end of February. */
function yearBefore(day: string) {
  const date = parseDateParts(day);
  const isMonthEnd = addDays(date, 1).getDate() === 1;
  return dateKey(dayInMonth(date.getFullYear() - 1, date.getMonth(), isMonthEnd ? 31 : date.getDate()));
}

/** The date each day is compared with. Together they cover the earlier period, whatever its length. */
function matchDays(days: string[], compareWith: CompareWith) {
  if (compareWith === 'last-year') return { from: yearBefore(days[0]), ends: days.map(yearBefore) };
  const chosen = { from: days[0], to: days.at(-1)! };
  const start = parseDateParts(chosen.from);
  const months = monthIndex(chosen.to) - monthIndex(chosen.from) + 1;
  const anniversary = (years: number) => dayInMonth(start.getFullYear() + years, start.getMonth(), start.getDate());
  const { from, to } = isWholeMonths(chosen)
    ? monthRange(start.getFullYear(), start.getMonth() - months, months)
    : {
        from: dateKey(
          // A year that starts partway through a month follows one that can be a day longer or shorter.
          chosen.to === dateKey(addDays(anniversary(1), -1)) ? anniversary(-1) : addDays(start, -days.length),
        ),
        to: dateKey(addDays(start, -1)),
      };
  const earlier = datesIn({ from, to });
  return { from, ends: days.map((_, index) => (index === days.length - 1 ? to : (earlier[index] ?? to))) };
}

/**
 * Totals a period up to today, and compares it with the same part of an earlier one. The
 * comparison starts where the history does.
 */
export function comparePeriods(
  rows: DashboardTransaction[],
  chosen: DateRange,
  compareWith: CompareWith,
  today: Date,
  combined: boolean,
  measure: Measure,
  category: string | null = null,
): PeriodComparison {
  const now = dateKey(today);
  let days = datesIn(chosen);
  let limit: PeriodComparison['limit'] = null;
  let match: ReturnType<typeof matchDays> | null = null;
  if (compareWith === 'last-year' && yearBefore(chosen.to) >= chosen.from) {
    limit = 'longer-than-a-year';
  } else if (compareWith !== 'none') {
    match = matchDays(days, compareWith);
    const start = historyStart(rows);
    if (!start || match.from < dateKey(start)) {
      limit = 'history';
      const first = start ? match.ends.findIndex(day => day >= dateKey(start)) : -1;
      // At least one date that has happened must be left to compare.
      if (first === -1 || (days[0] <= now && days[first] > now)) {
        match = null;
      } else {
        days = days.slice(first);
        match = { from: match.ends[first], ends: match.ends.slice(first) };
      }
    }
  }
  const range = { from: days[0], to: days.at(-1)! };
  const daysSoFar = days.filter(day => day <= now).length;
  const soFar = daysSoFar > 0 ? { from: range.from, to: days[daysSoFar - 1] } : null;
  const baseline = match && {
    from: match.from,
    to: match.ends.at(-1)!,
    soFar: daysSoFar > 0 ? { from: match.from, to: match.ends[daysSoFar - 1] } : null,
  };

  const daily = new Map<string, number>();
  const drivers = new Map<string, { name: string; current: number; previous: number }>();
  const within = (day: string, dates: DateRange | null | undefined) => dates && day >= dates.from && day <= dates.to;
  for (const row of rows) {
    const day = countedOn(row);
    if (day > now) continue;
    daily.set(day, (daily.get(day) ?? 0) + contribution(row, measure, combined, category));
    const side = within(day, soFar) ? 'current' : within(day, baseline?.soFar) ? 'previous' : null;
    if (!side) continue;
    for (const [name, pence] of driverParts(row, measure, combined)) {
      if (!drivers.has(name)) drivers.set(name, { name, current: 0, previous: 0 });
      drivers.get(name)![side] += pence;
    }
  }

  /** Running pence at each end date, which are in order and can repeat. */
  const running = (from: string, ends: string[]) => {
    const dates = ends.length > 0 ? datesIn({ from, to: ends.at(-1)! }) : [];
    let total = 0;
    let next = 0;
    return ends.map(end => {
      for (; next < dates.length && dates[next] <= end; next++) total += daily.get(dates[next]) ?? 0;
      return total;
    });
  };
  const current = running(range.from, days.slice(0, daysSoFar));
  const previous =
    match &&
    running(
      match.from,
      match.ends.filter(day => day <= now),
    );
  const pounds = (pence: number) => pence / 100;

  let start = 0;
  const started = periodBuckets(range).filter(bucket => soFar && bucket.from <= soFar.to);
  const buckets = started.map(bucket => {
    const end = Math.min(days.indexOf(bucket.to), daysSoFar - 1);
    const total = (line: number[]) => ((line[end] ?? 0) - (start > 0 ? line[start - 1] : 0)) / 100;
    const pair = { ...bucket, to: days[end], current: total(current), previous: previous && total(previous) };
    start = end + 1;
    return pair;
  });

  return {
    range,
    soFar,
    baseline,
    limit,
    days,
    current: (current.at(-1) ?? 0) / 100,
    previous: previous && (daysSoFar > 0 ? previous[daysSoFar - 1] / 100 : 0),
    running: { current: current.map(pounds), previous: previous?.map(pounds) ?? null },
    drivers: [...drivers.values()]
      .filter(
        ({ name, current, previous }) =>
          (current !== 0 || previous !== 0) &&
          // Categories hold every row, and income is not spending.
          (measure !== 'spending' || !holdsIncome(name) || current > 0 || previous > 0),
      )
      .map(({ name, current, previous }) => ({
        name,
        current: current / 100,
        previous: baseline && previous / 100,
      }))
      .sort((a, b) => Math.abs(b.current - (b.previous ?? 0)) - Math.abs(a.current - (a.previous ?? 0))),
    buckets,
  };
}
