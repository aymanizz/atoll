import { budgetFilters, fullName, type BudgetProgress } from './budgets.ts';
import type { DashboardTransaction, LedgerState } from './dashboard-data.ts';
import { isPurchase } from './merchants.ts';
import { median } from './month-history.ts';
import { dateKey } from './period.ts';
import type { SavingReminder } from './plan.ts';
import { addDays } from './schedule.ts';
import type { SubscriptionChange } from './subscription-changes.ts';
import type { Subscription } from './subscriptions.ts';

type Row = DashboardTransaction;

type InsightDetails =
  | { kind: 'price'; from: number; to: number; yearly: number; date: Date }
  | { kind: 'started'; amount: number; yearly: number; date: Date }
  | { kind: 'late'; amount: number; date: Date }
  | { kind: 'missed'; date: Date }
  | { kind: 'charged'; amount: number; date: Date }
  | { kind: 'double'; amount: number; date: Date }
  | { kind: 'large'; amount: number; usual: number; date: Date }
  | { kind: 'saving'; save: number; date: Date }
  | { kind: 'budget'; budget: BudgetProgress };

export type Insight = InsightDetails & {
  /** Stays the same between visits, so that it can be dismissed. */
  id: string;
  name: string;
  /** The payment it is about, for its icon. */
  row?: Row;
  /** Opens the transactions behind it. */
  filters: Partial<LedgerState>;
};

const maxInsights = 5;
/** How far back each kind of suggestion looks, in days. */
const changeDays = 45;
const paymentDays = 30;
/** Payments less than three days late are common around weekends. */
const lateDays = { from: 3, to: 14 };
/** How long a dismissal is kept, which is longer than anything stays worth a look. A yearly budget can stay over all year. */
const dismissedDays = 400;

const day = 86_400_000;

/** Without times, only payments on the same date can be told to be close. */
function within24Hours(a: Row, b: Row) {
  if (!a.timeStr || !b.timeStr) return a.dateStr === b.dateStr;
  const time = (row: Row) => Date.parse(`${row.dateStr}T${row.timeStr}Z`);
  return Math.abs(time(a) - time(b)) <= day;
}

/** Pairs of the same amount within a day at one merchant, oldest first. */
function repeatedPayments(payments: Row[]) {
  const latest = new Map<string, Row>();
  const pairs: Row[] = [];
  for (const row of payments) {
    const key = `${row.accountId} ${row.amountPence}`;
    const previous = latest.get(key);
    if (previous && within24Hours(previous, row)) pairs.push(row);
    latest.set(key, row);
  }
  return pairs;
}

function paymentInsights(rows: Row[], recurring: Set<string>, today: Date): Insight[] {
  const since = addDays(today, -paymentDays);
  const merchants = new Map<string, Row[]>();
  // Rows are newest first.
  for (const row of rows.toReversed()) {
    if (isPurchase(row)) merchants.set(row.name, [...(merchants.get(row.name) ?? []), row]);
  }
  const found: Insight[] = [];
  for (const [name, payments] of merchants) {
    const pairs = repeatedPayments(payments);
    const [pair] = pairs;
    // Two in a day are normal at a merchant where it has happened before.
    if (pairs.length === 1 && pair.date >= since && pair.amountPence <= -500 && !wasRefunded(rows, pair)) {
      found.push({
        kind: 'double',
        id: `double:${pair.id}`,
        name,
        amount: -pair.amount,
        date: pair.date,
        row: pair,
        filters: { month: pair.ymKey, search: name },
      });
    }
    for (const [index, row] of payments.entries()) {
      if (index < 5 || row.date < since || recurring.has(row.id)) continue;
      const usual = median(payments.slice(0, index).map(({ amount }) => -amount));
      if (-row.amount < usual * 3 || -row.amount < usual + 30) continue;
      found.push({
        kind: 'large',
        id: `large:${row.id}`,
        name,
        amount: -row.amount,
        usual,
        date: row.date,
        row,
        filters: { month: row.ymKey, search: name },
      });
    }
  }
  return found;
}

function wasRefunded(rows: Row[], payment: Row) {
  return rows.some(
    row => row.name === payment.name && row.amountPence === -payment.amountPence && row.dateStr >= payment.dateStr,
  );
}

const order: Insight['kind'][] = [
  'budget',
  'double',
  'charged',
  'late',
  'missed',
  'price',
  'saving',
  'large',
  'started',
];

/** The few things that may need attention, most pressing first. */
export function findInsights({
  rows,
  subscriptions,
  changes,
  budgets,
  saving = null,
  dismissed,
  today,
}: {
  /** The accounts in view, newest first. */
  rows: Row[];
  subscriptions: Subscription<Row>[];
  changes: SubscriptionChange<Row>[];
  budgets: BudgetProgress[];
  /** Set when pay has arrived and nothing has been saved, though the user planned to. */
  saving?: SavingReminder | null;
  /** By suggestion. */
  dismissed: Record<string, string>;
  today: Date;
}): Insight[] {
  const since = addDays(today, -changeDays);
  const month = dateKey(today).slice(0, 7);
  const found: Insight[] = [];

  for (const budget of budgets) {
    if (budget.status === 'within') continue;
    found.push({
      kind: 'budget',
      // Going over is worth another look after a dismissed warning.
      id: `budget:${budget.key}:${budget.from.slice(0, budget.period === 'year' ? 4 : 7)}:${budget.status}`,
      name: fullName(budget),
      budget,
      filters: budgetFilters(budget, month),
    });
  }

  if (saving) {
    const { pay, save } = saving;
    found.push({
      kind: 'saving',
      // Once a month is enough, however often pay arrives.
      id: `saving:${pay.dateStr.slice(0, 7)}`,
      name: pay.name,
      save,
      date: pay.date,
      row: pay,
      filters: { period: 'last-30-days', search: pay.name },
    });
  }

  for (const { key, name, nextDue, avgAmount, items, missed, afterCancelling } of subscriptions) {
    const filters = { subscription: key, period: 'all' };
    if (afterCancelling && afterCancelling.date >= since) {
      const { id, amount, date } = afterCancelling;
      found.push({ kind: 'charged', id: `charged:${id}`, name, amount: -amount, date, row: afterCancelling, filters });
    }
    if (missed) {
      found.push({
        kind: 'missed',
        id: `missed:${key}:${dateKey(missed)}`,
        name,
        date: missed,
        row: items.at(-1)!,
        filters,
      });
      continue;
    }
    const late = Math.round((today.getTime() - nextDue.getTime()) / day);
    if (late < lateDays.from || late > lateDays.to) continue;
    found.push({
      kind: 'late',
      id: `late:${key}:${dateKey(nextDue)}`,
      name,
      amount: avgAmount,
      date: nextDue,
      row: items.at(-1)!,
      filters,
    });
  }

  for (const change of changes) {
    const { kind, key, name, yearly, date, row } = change;
    const filters = { subscription: key, period: 'all' };
    if (kind === 'price' && date >= since) {
      const { from, to } = change;
      found.push({ kind, id: `price:${row.id}`, name, from, to, yearly, date, row, filters });
    }
    if (kind === 'started') {
      // It shows as recurring only once it has repeated.
      const items = subscriptions.find(subscription => subscription.key === key)?.items ?? [];
      if (items.length > 3 || items[1] === undefined || items.at(-1)!.date < since) continue;
      if (date < addDays(since, -changeDays)) continue;
      found.push({ kind, id: `started:${row.id}`, name, amount: change.amount, yearly, date, row, filters });
    }
  }

  const recurring = new Set(subscriptions.flatMap(({ items }) => items.map(({ id }) => id)));
  found.push(...paymentInsights(rows, recurring, today));

  const recency = (insight: Insight) => (insight.kind === 'budget' ? 0 : insight.date.getTime());
  return found
    .filter(({ id }) => !Object.hasOwn(dismissed, id))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || recency(b) - recency(a))
    .slice(0, maxInsights);
}

/** Records dismissals and forgets old ones, which nothing can bring back. */
export function dismissInsights(dismissed: Record<string, string>, ids: string[], today: Date): Record<string, string> {
  const oldest = dateKey(addDays(today, -dismissedDays));
  const kept = Object.entries(dismissed).filter(([, date]) => date >= oldest);
  return Object.fromEntries([...kept, ...ids.map(id => [id, dateKey(today)])]);
}
