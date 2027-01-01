import type { Settings, WidgetMeasure, WidgetRule } from '../shared/settings.ts';
import type { Account } from '../shared/snapshot.ts';
import { categoryParts } from './account-flows.ts';
import { budgetTransactions, categorySet, describeAccounts, describeCategories } from './budgets.ts';
import { bucketBreakdown, countedOn, type DashboardTransaction } from './dashboard-data.ts';
import { merchantKeys } from './merchants.ts';
import { chosenRange, comparePeriods, contribution, type CategorySet } from './period-comparison.ts';
import { dateKey, periodBuckets, periodRange, type DateRange } from './period.ts';
import type { CategoryNames } from './readable-transactions.ts';
import { needsAmount } from './subscriptions.ts';

/** By ID. */
export type Widgets = Settings['widgets'];

/** What widgets are worked out from. */
export interface WidgetSource {
  /** The transactions of every account in use, newest first. */
  everyRow: DashboardTransaction[];
  /** The accounts in use, whichever are in view. */
  accounts: Account[];
  /** IDs of the accounts in view. */
  shown: string[];
  categoryNames: CategoryNames;
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
}

export const measureNames: Record<WidgetMeasure, string> = {
  spending: 'Spending',
  income: 'Income',
  kept: 'Money kept',
  count: 'Payments',
};

/** A widget's name, or what it counts when it has none. */
export function widgetTitle(rule: WidgetRule, names: CategoryNames) {
  if (rule.name) return rule.name;
  const set = categorySet(rule, names);
  const narrowed = set.covers === 'only' || set.names.length > 0;
  const merchants = rule.merchants && describeCategories({ covers: 'only', names: rule.merchants });
  const categories = narrowed ? describeCategories(set) : null;
  const subject = merchants && categories ? `${merchants}: ${categories}` : (merchants ?? categories);
  if (!subject) return measureNames[rule.measure];
  return rule.measure === 'count' ? `Payments, ${subject}` : subject;
}

/** The accounts a widget counts: its own, or those in view. Excluded ones are left out. */
export function widgetAccounts(rule: WidgetRule, { accounts, shown }: Pick<WidgetSource, 'accounts' | 'shown'>) {
  const wanted = rule.accounts ?? shown;
  return accounts.filter(({ id }) => wanted.includes(id));
}

/** Such as "Joint" for a widget that always counts some accounts. Null when it follows the account filter. */
export const widgetAccountNames = (rule: WidgetRule, accounts: Account[]) =>
  rule.accounts ? describeAccounts(rule.accounts, accounts) : null;

/** The rows of its accounts, and a function that says what each adds: pence, or 1 for a payment. */
function readRule(rule: WidgetRule, source: WidgetSource) {
  const ids = widgetAccounts(rule, source).map(({ id }) => id);
  const rows = source.everyRow.filter(({ accountId }) => ids.includes(accountId));
  const combined = ids.length > 1;
  const set = categorySet(rule, source.categoryNames);
  const merchantOf = merchantKeys(source.everyRow);
  const merchants = rule.merchants && new Set(rule.merchants.map(name => merchantOf({ name })));
  const now = dateKey(source.today);
  const amountOf = (row: DashboardTransaction) => {
    if (countedOn(row) > now || (merchants && !merchants.has(merchantOf(row)))) return 0;
    if (rule.measure !== 'count') return contribution(row, rule.measure, combined, set);
    return contribution(row, 'spending', combined, set) > 0 ? 1 : 0;
  };
  return { rows, combined, set, merchantOf, amountOf };
}

const within = (row: DashboardTransaction, dates: DateRange) =>
  countedOn(row) >= dates.from && countedOn(row) <= dates.to;

/** The transactions a widget counts, newest first. A split payment shows only the share that counts. */
export function widgetTransactions(rule: WidgetRule, source: WidgetSource, period: string = rule.period) {
  const { rows, combined, set, amountOf } = readRule(rule, source);
  const dates = periodRange(period, source.today, source.yearStart);
  const counted = rows.filter(row => (!dates || within(row, dates)) && amountOf(row) !== 0);
  return rule.measure === 'income' || rule.measure === 'kept' ? counted : budgetTransactions(counted, set, combined);
}

/** Who the user paid, by the latest name of each, in alphabetical order. */
export function merchantNames(rows: DashboardTransaction[]) {
  const merchantOf = merchantKeys(rows);
  const names = new Map<string, string>();
  for (const row of rows) {
    if (row.amountPence >= 0 || row.moved || row.internalTransfer || needsAmount(row)) continue;
    const key = merchantOf(row);
    // The first is the latest.
    if (!names.has(key)) names.set(key, row.name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** One line of a list. */
export interface WidgetLine {
  name: string;
  value: number;
  /** The latest transaction, for the icon of a merchant. */
  latest: DashboardTransaction;
}

/** One bar of a chart. */
export interface WidgetBar {
  key: string;
  label: string;
  axis: { label: string; group: string };
  value: number;
}

export interface WidgetResult {
  /** Pounds, or the number of payments. */
  total: number;
  /** The same for the earlier period. Null without enough history, or when nothing is compared. */
  previous: number | null;
  /** Whether the period is not over, so that only the same part of the earlier one is compared. */
  partial: boolean;
}

/** Adds up a widget, and the period it is compared with. */
export function widgetFigure(rule: WidgetRule, source: WidgetSource): WidgetResult {
  const { rows, combined, amountOf } = readRule(rule, source);
  const scale = rule.measure === 'count' ? 1 : 100;
  const sum = (dates: DateRange) =>
    rows.reduce((total, row) => total + (within(row, dates) ? amountOf(row) : 0), 0) / scale;
  const chosen = chosenRange(rule.period, rows, source.today, source.yearStart);
  const partial = chosen.to > dateKey(source.today);
  if (!rule.compareWith) return { total: sum(chosen), previous: null, partial };
  // Every row, so that the history starts where the accounts do and not at the first payment that counts.
  const { baseline, limit } = comparePeriods(rows, chosen, rule.compareWith, source.today, combined, 'spending');
  return { total: sum(chosen), previous: limit || !baseline?.soFar ? null : sum(baseline.soFar), partial };
}

/** Totals for each week or month of the period so far. */
export function widgetBars(rule: WidgetRule, source: WidgetSource): WidgetBar[] {
  const { rows, combined, amountOf } = readRule(rule, source);
  const chosen = chosenRange(rule.period, rows, source.today, source.yearStart);
  const now = dateKey(source.today);
  const buckets = periodBuckets(chosen).filter(({ from }) => from <= now);
  const scale = rule.measure === 'count' ? 1 : 100;
  const names = bucketBreakdown([], buckets, combined);
  const totals = new Map<string, number>();
  for (const row of rows) {
    const bucket = buckets.find(dates => within(row, dates));
    if (bucket) totals.set(bucket.key, (totals.get(bucket.key) ?? 0) + amountOf(row));
  }
  return buckets.map(({ key }, index) => ({
    key,
    label: names[index].label,
    axis: names[index].axis,
    value: (totals.get(key) ?? 0) / scale,
  }));
}

/** Totals by category or by merchant, largest first. Refunds can bring one to zero, which leaves it out. */
export function widgetLines(rule: WidgetRule, source: WidgetSource, by: 'categories' | 'merchants'): WidgetLine[] {
  const { rows, set, merchantOf, amountOf } = readRule(rule, source);
  const chosen = chosenRange(rule.period, rows, source.today, source.yearStart);
  const counts = rule.measure === 'count';
  const lines = new Map<string, WidgetLine>();
  for (const row of rows) {
    const value = within(row, chosen) ? amountOf(row) : 0;
    if (value === 0) continue;
    const parts: [key: string, name: string, value: number][] =
      by === 'merchants' ? [[merchantOf(row), row.name, value]] : categoryShares(row, set, counts);
    for (const [key, name, share] of parts) {
      // The first is the latest.
      const line = lines.get(key) ?? { name, value: 0, latest: row };
      line.value += share;
      lines.set(key, line);
    }
  }
  return [...lines.values()]
    .filter(({ value }) => value > 0)
    .map(line => ({ ...line, value: counts ? line.value : line.value / 100 }))
    .sort((a, b) => b.value - a.value);
}

/** What a payment adds to each of its categories that count. */
function categoryShares(row: DashboardTransaction, set: CategorySet, counts: boolean) {
  return categoryParts(row)
    .filter(([name]) => set.names.includes(name) === (set.covers === 'only'))
    .map(([name, pence]): [string, string, number] => [name, name, counts ? Number(pence < 0) : -pence]);
}

/** A widget to start from. */
export const newWidget: WidgetRule = {
  name: '',
  measure: 'spending',
  covers: 'except',
  categories: [],
  period: 'this-month',
  show: 'figure',
};
