import type { Transaction } from '../shared/snapshot.ts';
import { addDays, timesPerYear } from './schedule.ts';
import { priceChanges, type Subscription } from './subscriptions.ts';

type Row = Pick<Transaction, 'id' | 'name' | 'amountPence' | 'dateStr' | 'category' | 'merchantGroup' | 'cardCheck'> & {
  date: Date;
};

interface Change<R> {
  /** The recurring payment's key. */
  key: string;
  name: string;
  date: Date;
  /** Pounds more a year. Negative when it costs less. */
  yearly: number;
  /** The payment that shows the change. */
  row: R;
}

export type SubscriptionChange<R> = Change<R> &
  (
    | { kind: 'started'; amount: number }
    | { kind: 'stopped'; cancelled: boolean }
    | { kind: 'resumed' }
    | { kind: 'price'; from: number; to: number }
  );

/** A new series is only known to be new when the history starts well before it. */
const settledDays = 45;

/** Recurring payments that started, stopped, resumed or changed price since a date, latest first. */
export function subscriptionChanges<R extends Row>(
  /** Including those that have stopped. */
  series: Subscription<R>[],
  since: Date,
  /** The date of the first transaction. */
  historyStart: Date,
): SubscriptionChange<R>[] {
  const changes = series.flatMap(({ key, name, frequency, avgAmount, annualRunRate, items, ended, status, breaks }) => {
    const found: SubscriptionChange<R>[] = [];
    const first = items[0];
    const last = items.at(-1)!;
    if (ended) {
      const cancelled = status === 'cancelled';
      found.push({ kind: 'stopped', cancelled, key, name, date: last.date, yearly: -annualRunRate, row: last });
      return found;
    }
    // A yearly payment seen once a year may be older than the history.
    const settled = addDays(historyStart, Math.max(settledDays, 400 / timesPerYear[frequency]));
    if (first.date > settled) {
      found.push({
        kind: 'started',
        key,
        name,
        date: first.date,
        yearly: annualRunRate,
        amount: avgAmount,
        row: first,
      });
    }
    // Only the latest, because some payments skip a month now and then.
    const resumed = breaks.at(-1)?.resumed;
    if (resumed) found.push({ kind: 'resumed', key, name, date: resumed.date, yearly: 0, row: resumed });
    for (const { row, from, to } of priceChanges(items, frequency)) {
      found.push({
        kind: 'price',
        key,
        name,
        date: row.date,
        yearly: (to - from) * timesPerYear[frequency],
        from,
        to,
        row,
      });
    }
    return found;
  });
  return changes.filter(({ date }) => date >= since).sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** The latest card check at each merchant that has never been paid. It may be a free trial. */
export function unpaidCardChecks<R extends Row>(rows: R[], since: Date): R[] {
  const paid = new Set<string>();
  const identities = (row: R) => [row.name.toLowerCase(), ...(row.merchantGroup ? [row.merchantGroup] : [])];
  for (const row of rows) if (row.amountPence !== 0) for (const identity of identities(row)) paid.add(identity);
  const latest = new Map<string, R>();
  for (const row of rows) {
    if (!row.cardCheck || row.date < since || identities(row).some(identity => paid.has(identity))) continue;
    const [name] = identities(row);
    if (row.date > (latest.get(name)?.date ?? since)) latest.set(name, row);
  }
  return [...latest.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
}
