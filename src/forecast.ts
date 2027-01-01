import { isPotTransfer } from '../shared/pots.ts';
import type { Account } from '../shared/snapshot.ts';
import { balanceTotals, holdings } from './balance.ts';
import { countedOn, parseDateParts, type DashboardTransaction } from './dashboard-data.ts';
import { median, monthIndex, monthsBefore, showsUsual } from './month-history.ts';
import { lateInMonth, type PaySource } from './pay.ts';
import { contribution, type CategorySet, type Measure } from './period-comparison.ts';
import { dateKey, datesIn, type DateRange } from './period.ts';
import { addDays, stepDate } from './schedule.ts';
import type { Frequency } from '../shared/settings.ts';
import { isPausedForNow, type Subscription } from './subscriptions.ts';

/** What estimates are based on, for the accounts in view. */
export interface ForecastSource {
  rows: DashboardTransaction[];
  /** Including those that have stopped, whose past payments say nothing about the months ahead. */
  subscriptions: Subscription<DashboardTransaction>[];
  /** Everyone who pays into these accounts. */
  paySources: PaySource[];
  combined: boolean;
  today: Date;
}

/** The parts of a transaction that decide what it counts as. */
type Entry = Parameters<typeof contribution>[0] & Pick<DashboardTransaction, 'desc'>;

interface Estimate {
  /** Pence expected on each date, from tomorrow. */
  daily: Map<string, number>;
  /** Usual monthly pence apart from pay and recurring payments. */
  otherPerMonth: number;
  /** How far the middle half of past months fell below and rose above that. */
  below: number;
  above: number;
}

export interface BalanceForecast {
  /** Pounds at the end of each date, starting with today. */
  dates: string[];
  values: number[];
  low: number[];
  high: number[];
  lowest: { date: string; value: number };
  /** Usual pounds a month apart from pay and recurring payments. Negative when spent. */
  otherPerMonth: number;
}

const lateDays = 14;
const averageMonth = 365.25 / 12;

/** Dates expected after today. One missed in the last two weeks is expected tomorrow. */
function expectedDates(next: Date, frequency: Frequency, today: Date, to: string) {
  const dates: string[] = [];
  if (next <= today && addDays(next, lateDays) >= today) dates.push(dateKey(addDays(today, 1)));
  for (let step = 0; ; step++) {
    const date = stepDate(next, frequency, step);
    if (dateKey(date) > to) return dates;
    if (date > today) dates.push(dateKey(date));
  }
}

/** The value below which a share of the sorted numbers fall. */
function quantile(values: number[], share: number) {
  const sorted = values.toSorted((a, b) => a - b);
  const position = (sorted.length - 1) * share;
  const below = sorted[Math.floor(position)];
  return below + (sorted[Math.ceil(position)] - below) * (position - Math.floor(position));
}

/**
 * Expected pay and recurring payments on their dates, with the usual amount of everything else
 * spread over each month. Null when there are too few full months to say what is usual.
 */
function estimate(
  { rows, subscriptions, paySources, today }: ForecastSource,
  to: string,
  value: (entry: Entry) => number,
  /** Whether pay counts when it arrives or in the month chosen in Settings. */
  timing: 'arrives' | 'counts',
): Estimate | null {
  const months = monthsBefore(rows, today.getFullYear() * 12 + today.getMonth());
  if (!showsUsual(months)) return null;

  const daily = new Map<string, number>();
  const add = (day: string, pence: number) => {
    if (day <= to) daily.set(day, (daily.get(day) ?? 0) + pence);
  };
  const expected = new Set<string>();
  const byId = new Map(rows.map(row => [row.id, row]));

  for (const subscription of subscriptions) {
    const { items, nextDue, frequency, avgAmount } = subscription;
    for (const { id } of items) expected.add(id);
    if (subscription.ended || isPausedForNow(subscription)) continue;
    const pence = value({ ...items.at(-1)!, amountPence: -Math.round(avgAmount * 100) });
    for (const day of expectedDates(nextDue, frequency, today, to)) add(day, pence);
  }

  for (const { payments, next, frequency, amount, rule } of paySources) {
    for (const { id } of payments) expected.add(id);
    const latest = payments.map(({ id }) => byId.get(id)).findLast(row => row !== undefined);
    // Pay that is more than two weeks late seems to have stopped.
    if (!latest || addDays(next, lateDays) < today) continue;
    const pence = value({ ...latest, amountPence: Math.round(amount * 100) });
    for (const day of expectedDates(next, frequency, today, to)) {
      const early =
        timing === 'counts' &&
        rule.countsTowards === 'next' &&
        frequency === 'Monthly' &&
        Number(day.slice(8)) > lateInMonth;
      const date = parseDateParts(day);
      add(early ? dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 1)) : day, pence);
    }
  }

  const totals = new Map(months.map(month => [month, 0]));
  for (const row of rows) {
    // Pay that has arrived can count in a month to come.
    if (timing === 'counts' && countedOn(row) > dateKey(today)) add(countedOn(row), value(row));
    const month = monthIndex(row.dateStr);
    if (!expected.has(row.id) && totals.has(month)) totals.set(month, totals.get(month)! + value(row));
  }
  const amounts = [...totals.values()];
  const usual = median(amounts);
  const tomorrow = dateKey(addDays(today, 1));
  for (const day of tomorrow <= to ? datesIn({ from: tomorrow, to }) : []) {
    const date = parseDateParts(day);
    add(day, usual / new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
  }
  return {
    daily,
    otherPerMonth: usual,
    below: usual - quantile(amounts, 0.25),
    above: quantile(amounts, 0.75) - usual,
  };
}

/**
 * Running totals in pounds for the dates of a range after today, continuing from what has been
 * counted so far. Null without enough history, or when no date is still to come.
 */
export function forecastTotals(
  source: ForecastSource,
  range: DateRange,
  soFar: number,
  measure: Measure,
  category: string | CategorySet | null = null,
): number[] | null {
  const now = dateKey(source.today);
  if (range.to <= now) return null;
  const parts = (measure === 'kept' ? ['income', 'spending'] : [measure]) as Measure[];
  const estimates = parts.map(part =>
    estimate(source, range.to, entry => contribution(entry, part, source.combined, category), 'counts'),
  );
  if (estimates.includes(null)) return null;
  let total = soFar * 100;
  return datesIn(range)
    .filter(day => day > now)
    .map(day => {
      const [first, spending] = estimates.map(part => part!.daily.get(day) ?? 0);
      // What is kept is income less spending.
      total += first - (spending ?? 0);
      return total / 100;
    });
}

/** Whether every account in view has a balance to start from, and at least one holds money. */
export function canForecastBalance(accounts: Account[]) {
  return holdings(accounts).length > 0 && accounts.every(({ balance }) => balance !== null);
}

/**
 * The total balance at the end of each day until a date. Money saved outside these accounts leaves it, but money
 * moved into pots does not, because the total includes them.
 */
export function forecastBalance(source: ForecastSource, accounts: Account[], to: string): BalanceForecast | null {
  if (!canForecastBalance(accounts)) return null;
  const expected = estimate(source, to, entry => (isPotTransfer(entry) ? 0 : entry.amountPence), 'arrives');
  if (!expected) return null;
  const dates = datesIn({ from: dateKey(source.today), to });
  let pence = balanceTotals(accounts).totalPence;
  const values = dates.map(day => {
    pence += expected.daily.get(day) ?? 0;
    return pence / 100;
  });
  // Good and bad months partly cancel out, so the range grows more slowly than time.
  const spread = (difference: number, index: number) => (difference * Math.sqrt(index / averageMonth)) / 100;
  const lowest = values.indexOf(Math.min(...values));
  return {
    dates,
    values,
    low: values.map((value, index) => value - spread(expected.below, index)),
    high: values.map((value, index) => value + spread(expected.above, index)),
    lowest: { date: dates[lowest], value: values[lowest] },
    otherPerMonth: expected.otherPerMonth / 100,
  };
}
