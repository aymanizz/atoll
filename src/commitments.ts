import { accountKind } from '../shared/accounts.ts';
import { transactionFlow } from './account-flows.ts';
import { bucketBreakdown, countedOn, type DashboardTransaction, type MonthData } from './dashboard-data.ts';
import { median, monthIndex, monthsBefore, showsUsual } from './month-history.ts';
import { dateKey, monthRange, type Bucket, type DateRange } from './period.ts';
import { timesPerYear } from './schedule.ts';
import { annualCost, isPausedForNow, type Subscription } from './subscriptions.ts';

type Row = DashboardTransaction;

const shortestChart = 6;

/** Every payment that belongs to a recurring one, including those that have stopped. */
export function recurringIds(series: { items: { id: string }[] }[]) {
  return new Set(series.flatMap(({ items }) => items.map(({ id }) => id)));
}

/** The calendar months of a period so far. A short one starts earlier, because a pattern needs several months. */
export function commitmentMonths({ from, to }: DateRange, today: Date): Bucket[] {
  const now = dateKey(today);
  const last = monthIndex(to < now ? to : now);
  const first = Math.min(monthIndex(from), last - shortestChart + 1);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const month = first + index;
    const dates = monthRange(Math.floor(month / 12), month % 12);
    return { key: dates.from.slice(0, 7), unit: 'month' as const, ...dates };
  });
}

/** Spending in each month as two categories, Fixed for recurring payments and Flexible for everything else. */
export function commitmentsByMonth(
  rows: Row[],
  recurring: Set<string>,
  months: Bucket[],
  combined: boolean,
): MonthData[] {
  const parts = new Map(months.map(({ key }) => [key, { Fixed: 0, Flexible: 0 }]));
  for (const row of rows) {
    const month = parts.get(countedOn(row).slice(0, 7));
    const flow = row.moved ? null : transactionFlow(row, combined);
    if (month && flow) month[recurring.has(row.id) ? 'Fixed' : 'Flexible'] += flow.spending;
  }
  return bucketBreakdown(rows, months, combined).map(month => ({ ...month, categories: parts.get(month.ymKey)! }));
}

export interface CommitmentSummary {
  /** Pounds a month for recurring payments, with yearly and quarterly ones spread out. */
  fixed: number;
  /** The part of that paid less often than monthly. */
  spread: number;
  /** Null without enough history. */
  usualIncome: number | null;
  usualFlexible: number | null;
  /** What a month usually leaves of its income after all spending. Money that was saved is still in it. */
  usualLeft: number | null;
  /** The usual total of Flex repayments in a month, which is not part of either. Zero when there are none. */
  flexRepaid: number;
}

/** Whether a recurring payment counts towards the fixed amount now. */
export function isCommitted(series: Subscription<Row>) {
  // The user can choose to expect regular saving, which is still not spending.
  return !series.ended && !isPausedForNow(series) && !series.items.at(-1)!.moved;
}

export function summarizeCommitments(
  rows: Row[],
  /** Including those that have stopped. */
  series: Subscription<Row>[],
  today: Date,
  combined: boolean,
): CommitmentSummary {
  const active = series.filter(isCommitted);
  const months = monthsBefore(rows, monthIndex(dateKey(today)));
  const buckets = months.map((month): Bucket => {
    const dates = monthRange(Math.floor(month / 12), month % 12);
    return { key: dates.from.slice(0, 7), unit: 'month', ...dates };
  });
  const data = showsUsual(months) ? commitmentsByMonth(rows, recurringIds(series), buckets, combined) : null;
  const repaid = buckets.map(({ from, to }) =>
    rows
      .filter(row => row.dateStr >= from && row.dateStr <= to && combined && isFlexRepayment(row))
      .reduce((sum, row) => sum - row.amount, 0),
  );
  return {
    fixed: annualCost(active) / 12,
    spread: annualCost(active.filter(({ frequency }) => timesPerYear[frequency] < 12)) / 12,
    usualIncome: data && median(data.map(({ income }) => income)),
    usualFlexible: data && median(data.map(({ categories }) => categories.Flexible)) / 100,
    usualLeft:
      data && median(data.map(({ income, categories }) => income - (categories.Fixed + categories.Flexible) / 100)),
    flexRepaid: repaid.length > 0 ? median(repaid) : 0,
  };
}

/** Money sent to Flex from another account. The purchases already count as spending. */
export function isFlexRepayment(row: Row) {
  return (
    row.amountPence < 0 && accountKind(row.accountId) !== 'flex' && (row.kind === 'repayment' || Boolean(row.flexLabel))
  );
}
