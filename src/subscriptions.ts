import { frequencies, noSettings, type Frequency, type RecurringRule, type Settings } from '../shared/settings.ts';
import type { Transaction } from '../shared/snapshot.ts';
import { categoryName, unnamedPayment, type CategoryNames } from './readable-transactions.ts';
import { parseDateParts } from './dashboard-data.ts';
import { addDays, detectFrequency, nextOnDay, stepDate, timesPerYear } from './schedule.ts';

export type RecurringRules = Record<string, RecurringRule>;

type SubscriptionRow = Pick<Transaction, 'name' | 'category' | 'amountPence' | 'dateStr' | 'internalTransfer'> & {
  id?: string;
  kind?: Transaction['kind'];
  recurringId?: string;
  flexLabel?: boolean;
  /** Saved or moved between the user's own accounts. */
  moved?: boolean;
  date: Date;
};

export interface Subscription<Row> {
  key: string;
  name: string;
  category: string;
  frequency: Frequency;
  /** What the next payment should be, in pounds: the average of the latest ones, or the new price after a change. */
  avgAmount: number;
  annualRunRate: number;
  count: number;
  lastPaid: Date;
  nextDue: Date;
  /** Oldest first. */
  items: Row[];
  /** Set when only payments of this exact amount belong to it. */
  amountPence: number | null;
  /** Paused and cancelled are the user's choices. Stopped means that nothing has been paid for a while. */
  status: 'active' | 'paused' | 'cancelled' | 'stopped';
  /** Whether it is cancelled or stopped. */
  ended: boolean;
  /** When payments start again after a pause, if the user said. */
  until: Date | null;
  /** The first date in a row that a payment was expected and did not arrive, once it is too late to be a delay. */
  missed: Date | null;
  /** The first payment after the user marked it as cancelled. */
  afterCancelling: Row | null;
  /** Where payments were missed before they carried on, such as for a free month or a pause. Oldest first. */
  breaks: { last: Row; resumed: Row }[];
}

interface Group<Row> {
  name: string;
  /** Set when the group holds only payments of this amount. */
  amountPence?: number;
  items: Row[];
  rule?: RecurringRule;
}

/** The names shown for the categories chosen in Settings. */
export function recurringCategoryNames(chosen: Settings['recurringCategories'], names: CategoryNames) {
  return new Set(Object.keys(chosen).map(key => categoryName(key, names)));
}

const startingCategories = recurringCategoryNames(noSettings.settings.recurringCategories, {});

/** How many days after the last payment a series counts as stopped. */
const endsAfter: Record<Frequency, number> = {
  Weekly: 21,
  'Every 2 weeks': 42,
  'Every 4 weeks': 75,
  Monthly: 75,
  'Every 3 months': 150,
  Yearly: 430,
};

/** How many days late a payment can be before it counts as missed. */
const latestDelay = 14;

const daysApart = (frequency: Frequency) => 365.25 / timesPerYear[frequency];

/** Whether a gap is long enough for a payment to have been missed. */
const isBreak = (days: number, frequency: Frequency) => days > daysApart(frequency) * 1.5;

/** Whether payments kept to their schedule through a gap, as they do after a free month. */
function isWholeCycles(days: number, frequency: Frequency) {
  const cycle = daysApart(frequency);
  return Math.abs(days - Math.round(days / cycle) * cycle) <= 5;
}

const monthLong = (days: number) => days >= 20 && days <= 40;

/** Whether payments are monthly. With a longer history, one that came early or late does not matter. */
function isMonthly(intervals: number[]) {
  if (intervals.slice(-3).every(monthLong)) return true;
  const recent = intervals.slice(-6);
  const average = recent.reduce((sum, days) => sum + days, 0) / recent.length;
  return recent.length === 6 && recent.filter(monthLong).length >= 4 && average >= 26 && average <= 35;
}

/**
 * Joins a bank payment that carries on under another payee name, such as rent after its reference
 * changes. The amount and category must stay the same. Expects each group's items in date order.
 */
function joinRenamed<Row extends SubscriptionRow>(groups: Map<string, Group<Row>>) {
  for (const [oldKey, old] of groups) {
    const last = old.items.at(-1)!;
    if (last.kind === 'purchase' || old.items.length < 2 || old.rule?.amountPence) continue;
    for (const [key, group] of groups) {
      if (key === oldKey || group.rule?.amountPence) continue;
      const later = group.items.filter(row => row.date > last.date);
      const next = later[0];
      if (!next || next.kind === 'purchase' || next.category !== last.category) continue;
      const gap = calendarDay(next) - calendarDay(last);
      if (gap < 20 || gap > 62 || later.some(row => row.amountPence !== last.amountPence)) continue;
      group.items = [...old.items, ...later];
      group.rule ??= old.rule;
      groups.delete(oldKey);
      break;
    }
  }
}

/** Payments without a name can only be told apart by amount. */
export function needsAmount(row: Pick<Transaction, 'name'>) {
  return row.name === unnamedPayment;
}

export function recurringKey(row: Pick<Transaction, 'name' | 'amountPence'>, byAmount: boolean) {
  const payee = row.name.toLowerCase();
  return byAmount ? `${payee} ${row.amountPence}` : payee;
}

/** One of a payee's several subscriptions, which Monzo tells apart. */
const seriesKey = (row: Pick<Transaction, 'name' | 'recurringId'>) => `${row.name.toLowerCase()} ${row.recurringId}`;

/** The choice that applies to a payment. One for its exact amount comes first. */
export function findRecurringRule(
  rules: RecurringRules,
  row: Pick<Transaction, 'name' | 'amountPence' | 'recurringId'>,
) {
  const keys = [recurringKey(row, true), seriesKey(row), recurringKey(row, false)];
  const key = keys.find(key => Object.hasOwn(rules, key));
  return key === undefined ? null : { key, rule: rules[key] };
}

/** Payees with subscriptions that run side by side, rather than one that started again under a new ID. */
function sideBySide(rows: SubscriptionRow[]) {
  const marked = rows.filter(row => row.recurringId).toSorted((a, b) => a.dateStr.localeCompare(b.dateStr));
  const several = new Set<string>();
  for (const [payee, items] of groupRows(marked, row => recurringKey(row, false))) {
    const spans = [...groupRows(items, row => row.recurringId!).values()];
    // They are in order of their first payment, so it is enough to compare each with the next.
    if (spans.some((span, index) => span.at(-1)!.dateStr >= (spans[index + 1]?.[0].dateStr ?? '9'))) several.add(payee);
  }
  return several;
}

/** Whether a payment that Monzo does not mark keeps the same price every month, unlike visits to a shop. */
function isSteadyMonthly(items: SubscriptionRow[]) {
  const recent = items.slice(-6);
  // Payments between breaks, which must be whole months for a payment that nothing marks.
  const stretches: SubscriptionRow[][] = [recent.slice(0, 1)];
  for (const [index, row] of recent.slice(1).entries()) {
    const days = calendarDay(row) - calendarDay(recent[index]);
    if (days >= 26 && days <= 35) stretches.at(-1)!.push(row);
    else if (isBreak(days, 'Monthly') && isWholeCycles(days, 'Monthly')) stretches.push([row]);
    else return false;
  }
  return stretches.some(stretch => priceRuns(stretch).some(run => run.count >= 3));
}

/** Groups payments that nothing marks as recurring, by payee when all of them fit and otherwise by amount. */
function steadyGroups<Row extends SubscriptionRow>(rows: Row[]) {
  const found = new Map<string, Group<Row>>();
  const byDate = rows.toSorted((a, b) => a.date.getTime() - b.date.getTime());
  for (const [key, items] of groupRows(byDate, row => recurringKey(row, false))) {
    const name = items[0].name;
    if (!needsAmount(items[0]) && isSteadyMonthly(items)) {
      found.set(key, { name, items });
      continue;
    }
    for (const [amountKey, same] of groupRows(items, row => recurringKey(row, true))) {
      if (isSteadyMonthly(same)) found.set(amountKey, { name, items: same, amountPence: same[0].amountPence });
    }
  }
  return found;
}

function groupRows<Row>(rows: Row[], keyOf: (row: Row) => string) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (groups.has(key)) groups.get(key)!.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

interface PriceRun<Row> {
  /** Pence, as a positive number. */
  pence: number;
  count: number;
  /** The first payment at this price. */
  first: Row;
}

/** Payments in a row at the same price. */
function priceRuns<Row extends SubscriptionRow>(items: Row[]) {
  const runs: PriceRun<Row>[] = [];
  for (const row of items) {
    const last = runs.at(-1);
    if (last?.pence === -row.amountPence) last.count++;
    else runs.push({ pence: -row.amountPence, count: 1, first: row });
  }
  return runs;
}

export interface PriceChange<Row> {
  /** The first payment at the new price. */
  row: Row;
  /** Pounds. */
  from: number;
  to: number;
}

/** Changes from one steady price to another, oldest first. Bills that differ every time have none. */
export function priceChanges<Row extends SubscriptionRow>(items: Row[], frequency: Frequency): PriceChange<Row>[] {
  // A year is long enough for one payment to count as the price.
  const steady = frequency === 'Yearly' ? 1 : frequency === 'Every 3 months' ? 2 : 3;
  const runs = priceRuns(items);
  const changes: PriceChange<Row>[] = [];
  let price: PriceRun<Row> | null = null;
  for (const [index, run] of runs.entries()) {
    const latest = index === runs.length - 1;
    // The latest price may not have had time to repeat. One in the middle that did not was a one-off.
    if (run.count < steady && !(latest && price && runs[index - 1] === price)) continue;
    if (price && price.pence !== run.pence) {
      changes.push({ row: run.first, from: price.pence / 100, to: run.pence / 100 });
    }
    price = run;
  }
  return changes;
}

/** How often a group repeats, judged by the days between payments. Null when it does not. */
function repeats(items: SubscriptionRow[], intervals: number[]): Frequency | null {
  const latest = intervals.slice(-3);
  if (latest.length === 0) return null;
  if (latest.every(days => days >= 5 && days <= 10)) return 'Weekly';
  if (isMonthly(intervals)) return 'Monthly';
  // Longer gaps between two payments say little unless Monzo marks them as one series.
  if (intervals.length < 2 && !items.at(-1)!.recurringId) return null;
  const [frequency, ...others] = new Set(latest.map(days => detectFrequency([days])));
  return others.length === 0 ? frequency : null;
}

/** Whether payments followed a schedule, missed some, and then carried on. */
function resumes(items: SubscriptionRow[], frequency: Frequency): boolean {
  const days = [...new Set(items.map(calendarDay))];
  const gaps = days.slice(1).map((day, index) => day - days[index]);
  const index = gaps.findLastIndex(gap => isBreak(gap, frequency));
  if (index < 0 || gaps.slice(index + 1).some(gap => gap < daysApart(frequency) * 0.6)) return false;
  const before = items.filter(row => calendarDay(row) <= days[index]);
  const next = items[before.length];
  if (!next.recurringId) {
    // Without a mark from Monzo, a late visit to a shop must not look like a payment that resumed.
    const samePrice = next.amountPence === before.at(-1)!.amountPence;
    const onSchedule = timesPerYear[frequency] <= 12 && isWholeCycles(gaps[index], frequency);
    if (index < 2 || (!samePrice && !onSchedule)) return false;
  }
  return repeats(before, gaps.slice(0, index)) === frequency || resumes(before, frequency);
}

/** Finds payments that repeat, including those that have stopped. The user's choices come first. */
export function recurringSeries<Row extends SubscriptionRow>(
  transactions: Row[],
  rules: RecurringRules = {},
  /** Names of the categories where the amount can change. */
  categories: Set<string> = startingCategories,
  /** What the user paused or cancelled, by the ID of the last payment. */
  holds: Settings['holds'] = {},
): Subscription<Row>[] {
  const groups = new Map<string, Group<Row>>();
  const newest = transactions.reduce((latest, row) => Math.max(latest, calendarDay(row)), 0);
  const debits = transactions.filter(row => row.amountPence < 0 && !row.internalTransfer);
  const several = sideBySide(debits);
  // Monzo's marks can be missing, so a payment without one belongs with marked ones of the same amount.
  const marked = new Set(debits.filter(row => row.recurringId).map(row => recurringKey(row, true)));
  const unmarked: Row[] = [];

  for (const row of debits) {
    const chosen = findRecurringRule(rules, row);
    // Regular saving is not a cost, unless the user says to expect it.
    if ((row.moved || row.flexLabel) && !chosen) continue;
    if (!chosen && !row.recurringId && !marked.has(recurringKey(row, true)) && !categories.has(row.category)) {
      unmarked.push(row);
      continue;
    }

    const payee = recurringKey(row, false);
    const key = chosen?.key ?? (row.recurringId && several.has(payee) ? seriesKey(row) : payee);
    if (!groups.has(key)) groups.set(key, { name: row.name, items: [], rule: chosen?.rule });
    groups.get(key)!.items.push(row);
  }

  for (const { items } of groups.values()) items.sort((a, b) => a.date.getTime() - b.date.getTime());
  joinRenamed(groups);
  for (const [key, group] of steadyGroups(unmarked)) if (!groups.has(key)) groups.set(key, group);

  const series: Subscription<Row>[] = [];
  for (const [key, { name, items, rule, amountPence }] of groups) {
    if (rule?.frequency === 'never') continue;
    const latest = items.at(-1)!;
    const calendarDays = [...new Set(items.map(calendarDay))];
    const intervals = calendarDays.slice(1).map((day, index) => day - calendarDays[index]);
    const frequency =
      rule?.frequency ?? repeats(items, intervals) ?? frequencies.find(choice => resumes(items, choice));
    if (!frequency) continue;
    const holdOn = (row: Row) => (row.id !== undefined && Object.hasOwn(holds, row.id) ? holds[row.id] : null);
    const hold = holdOn(latest);
    const until = hold?.kind === 'paused' && hold.until ? parseDateParts(hold.until) : null;
    // One that starts again on a date is judged as if it was last paid one cycle before.
    const silentSince = until ? dayNumber(until) - daysApart(frequency) : calendarDays.at(-1)!;
    // One whose schedule the user chose lasts until they change it.
    const stopped = !rule && newest - silentSince > endsAfter[frequency];
    const status =
      hold?.kind === 'cancelled'
        ? 'cancelled'
        : hold && (!until || dayNumber(until) > newest)
          ? 'paused'
          : stopped
            ? 'stopped'
            : 'active';
    // Two similar gaps long ago can be chance.
    if (status === 'stopped' && !latest.recurringId && items.length < 4) continue;

    const expected = until ?? nextDate(items, frequency, Boolean(rule));
    const missed = status === 'active' && newest - dayNumber(expected) > latestDelay ? expected : null;
    let nextDue = expected;
    // A payment was skipped, so the next one is a cycle or more later.
    for (let step = 1; missed && newest - dayNumber(nextDue) > latestDelay; step++) {
      nextDue = stepDate(expected, frequency, step);
    }
    const cancelled = items.findLastIndex(row => holdOn(row)?.kind === 'cancelled');

    const recent = items.slice(-4);
    const changed = priceChanges(items, frequency).at(-1);
    const avgAmount =
      changed && Math.round(changed.to * 100) === -latest.amountPence
        ? changed.to
        : recent.reduce((sum, row) => sum - row.amountPence, 0) / recent.length / 100;
    series.push({
      key,
      name,
      category: latest.category,
      frequency,
      avgAmount,
      annualRunRate: avgAmount * timesPerYear[frequency],
      count: items.length,
      lastPaid: latest.date,
      nextDue,
      items,
      amountPence: rule?.amountPence ?? amountPence ?? null,
      status,
      ended: status === 'cancelled' || status === 'stopped',
      until,
      missed,
      afterCancelling: cancelled < 0 ? null : (items[cancelled + 1] ?? null),
      breaks: items
        .slice(1)
        .map((resumed, index) => ({ last: items[index], resumed }))
        .filter(({ last, resumed }) => isBreak(calendarDay(resumed) - calendarDay(last), frequency)),
    });
  }
  return series.sort((a, b) => b.annualRunRate - a.annualRunRate);
}

/** When the next payment is expected. The gaps between payments do not matter for a frequency the user chose. */
function nextDate(items: SubscriptionRow[], frequency: Frequency, chosen: boolean) {
  const days = items.map(calendarDay);
  // A subscription that was paused often resumes on another day, so what came before says little.
  const start = days.findLastIndex((day, index) => index > 0 && isBreak(day - days[index - 1], frequency));
  const recent = items.slice(Math.max(start, 0));
  const latest = items.at(-1)!.date;
  const usualDay = frequency === 'Monthly' ? usualDayOfMonth(recent) : null;
  if (usualDay) return nextOnDay(latest, usualDay);
  const dates = [...new Set(recent.map(calendarDay))].slice(-4);
  if (chosen || timesPerYear[frequency] < 12 || dates.length < 2) return stepDate(latest, frequency);
  return addDays(latest, Math.round((dates.at(-1)! - dates[0]) / (dates.length - 1)));
}

/** Payments that repeat and are still being paid, or that the user says repeat. */
export function detectSubscriptions<Row extends SubscriptionRow>(
  transactions: Row[],
  rules: RecurringRules = {},
  categories?: Set<string>,
  holds?: Settings['holds'],
) {
  return recurringSeries(transactions, rules, categories, holds).filter(({ ended }) => !ended);
}

type Pause = Partial<Pick<Subscription<unknown>, 'status' | 'until'>>;

/** Whether it is paused and nobody knows when it starts again, so nothing can be expected. */
export function isPausedForNow({ status, until }: Pause) {
  return status === 'paused' && !until;
}

export interface UpcomingPayment<Row> {
  name: string;
  /** Pounds. */
  amount: number;
  date: Date;
  /** Expected before today but not seen yet. */
  late: boolean;
  /** The last time it was paid. */
  latest: Row;
}

/**
 * Payments expected from today until the given number of days ahead, soonest first. A payment
 * that has not arrived is listed once, on the date it was first expected.
 */
export function upcomingPayments<Row>(
  subscriptions: (Pick<Subscription<Row>, 'name' | 'frequency' | 'avgAmount' | 'nextDue' | 'items'> & Pause)[],
  today: Date,
  days: number,
): UpcomingPayment<Row>[] {
  const end = addDays(today, days);
  return subscriptions
    .filter(subscription => !isPausedForNow(subscription))
    .flatMap(({ name, frequency, avgAmount, nextDue, items }) => {
      const payments: UpcomingPayment<Row>[] = [];
      const payment = { name, amount: avgAmount, latest: items.at(-1)! };
      if (nextDue < today) payments.push({ ...payment, date: nextDue, late: true });
      for (let step = 0; ; step++) {
        const date = stepDate(nextDue, frequency, step);
        if (date > end) return payments;
        if (date >= today) payments.push({ ...payment, date, late: false });
      }
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Pounds a year. One that is paused counts only when it is known to start again. */
export function annualCost(subscriptions: (Pick<Subscription<unknown>, 'annualRunRate'> & Pause)[]) {
  return subscriptions
    .filter(subscription => !isPausedForNow(subscription))
    .reduce((sum, subscription) => sum + subscription.annualRunRate, 0);
}

/** The day most of the latest payments share, or null when they do not follow the calendar. */
function usualDayOfMonth(items: Pick<SubscriptionRow, 'date'>[]) {
  const counts = new Map<number, number>();
  for (const { date } of items.slice(-6)) counts.set(date.getDate(), (counts.get(date.getDate()) ?? 0) + 1);
  const [day, count] = [...counts].reduce((best, entry) => (entry[1] >= best[1] ? entry : best));
  return count > 1 ? day : null;
}

/** Counts days like calendarDay does, for a local date. */
function dayNumber(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

function calendarDay(row: SubscriptionRow) {
  return Date.parse(row.dateStr) / 86_400_000;
}
