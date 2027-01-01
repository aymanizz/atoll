import { transactionFlow } from './account-flows.ts';
import { countedOn, parseDateParts, type DashboardTransaction } from './dashboard-data.ts';
import { datesIn, type DateRange } from './period.ts';
import { needsAmount } from './subscriptions.ts';

type Row = DashboardTransaction;

export interface MerchantTotal {
  name: string;
  /** Pounds, less refunds and shares of bills that were paid back. */
  total: number;
  visits: number;
  /** What was paid each time, before refunds. */
  average: number;
  /** The total in the earlier period, or null without one. */
  previous: number | null;
  /** The latest payment, for the icon. */
  latest: Row;
}

/** Below this many pence, a purchase counts as small. */
export const smallPence = 500;

/** Payments to shops and companies. Transfers to people are not. */
export function isPurchase(row: Row) {
  return (
    row.amountPence < 0 &&
    !row.moved &&
    !row.internalTransfer &&
    !row.flexLabel &&
    !needsAmount(row) &&
    (row.kind === 'purchase' || row.type === 'Card payment' || row.type === 'Direct Debit')
  );
}

/** Gives rows of one merchant the same key when either their name or Monzo's group matches, across the history. */
export function merchantKeys(rows: Row[]): (row: Pick<Row, 'name'>) => string {
  const parents = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parents.has(root)) root = parents.get(root)!;
    // Later searches take one step.
    for (let next = key; next !== root; ) {
      const parent = parents.get(next)!;
      parents.set(next, root);
      next = parent;
    }
    return root;
  };
  const nameKey = (row: Pick<Row, 'name'>) => `name ${row.name.toLowerCase()}`;
  for (const row of rows) {
    if (!row.merchantGroup) continue;
    const group = find(`group ${row.merchantGroup}`);
    const name = find(nameKey(row));
    if (group !== name) parents.set(group, name);
  }
  return row => find(nameKey(row));
}

const inside = (row: Row, { from, to }: DateRange) => countedOn(row) >= from && countedOn(row) <= to;

/** What was spent at each merchant in a period, largest first. */
export function merchantTotals(
  rows: Row[],
  period: DateRange,
  earlier: DateRange | null,
  combined: boolean,
): MerchantTotal[] {
  const keyOf = merchantKeys(rows);
  const merchants = new Map<string, { total: number; previous: number; paid: number; payments: Row[] }>();
  for (const row of rows) {
    const current = inside(row, period);
    if (!current && !(earlier && inside(row, earlier))) continue;
    const spending = row.moved || needsAmount(row) ? 0 : (transactionFlow(row, combined)?.spending ?? 0);
    if (!spending || (spending > 0 && !isPurchase(row))) continue;
    const key = keyOf(row);
    const merchant = merchants.get(key) ?? { total: 0, previous: 0, paid: 0, payments: [] };
    merchant[current ? 'total' : 'previous'] += spending;
    // Money that comes back is not a visit.
    if (current && spending > 0) {
      merchant.paid += spending;
      merchant.payments.push(row);
    }
    merchants.set(key, merchant);
  }
  return [...merchants.values()]
    .filter(({ payments }) => payments.length > 0)
    .map(({ total, previous, paid, payments }) => {
      const latest = payments.reduce((newest, row) => (row.dateStr > newest.dateStr ? row : newest));
      return {
        name: latest.name,
        total: total / 100,
        visits: payments.length,
        average: paid / payments.length / 100,
        previous: earlier && previous / 100,
        latest,
      };
    })
    .sort((a, b) => b.total - a.total);
}

/** Average pounds spent on each day of the week, Monday first. Recurring payments choose their own day. */
export function weekdayAverages(rows: Row[], recurring: Set<string>, period: DateRange): number[] {
  const index = (dateStr: string) => (parseDateParts(dateStr).getDay() + 6) % 7;
  const days = Array<number>(7).fill(0);
  const totals = Array<number>(7).fill(0);
  for (const day of datesIn(period)) days[index(day)]++;
  for (const row of rows) {
    if (isPurchase(row) && inside(row, period) && !recurring.has(row.id)) totals[index(row.dateStr)] -= row.amount;
  }
  return totals.map((total, day) => (days[day] > 0 ? total / days[day] : 0));
}

export interface SmallPurchases {
  count: number;
  /** Pounds. */
  total: number;
  /** Where most of them were, by number. */
  merchants: { name: string; count: number; total: number; latest: Row }[];
}

export function smallPurchases(rows: Row[], recurring: Set<string>, period: DateRange): SmallPurchases {
  const small = rows.filter(
    row => isPurchase(row) && inside(row, period) && -row.amountPence < smallPence && !recurring.has(row.id),
  );
  const keyOf = merchantKeys(rows);
  const merchants = new Map<string, SmallPurchases['merchants'][number]>();
  for (const row of small) {
    const key = keyOf(row);
    // Rows are newest first, so the first one is the latest.
    const merchant = merchants.get(key) ?? { name: row.name, count: 0, total: 0, latest: row };
    merchant.count++;
    merchant.total -= row.amount;
    merchants.set(key, merchant);
  }
  return {
    count: small.length,
    total: small.reduce((sum, row) => sum - row.amountPence, 0) / 100,
    merchants: [...merchants.values()].sort((a, b) => b.count - a.count || b.total - a.total),
  };
}
