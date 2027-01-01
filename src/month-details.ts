import { categoryParts, holdsIncome, transactionFlow } from './account-flows.ts';
import { countedOn, type DashboardTransaction } from './dashboard-data.ts';
import { median, monthIndex, monthsBefore, showsUsual } from './month-history.ts';

/** A category's net spending in pounds. Categories in credit are negative. */
export interface CategoryComparison {
  name: string;
  amount: number;
  /** Null without enough history. */
  usual: number | null;
}

export interface Merchant {
  name: string;
  amount: number;
  count: number;
}

export interface MonthDetails {
  /** Pounds. */
  income: number;
  spend: number;
  net: number;
  /** Net amount saved or moved out. */
  moved: number;
  /** Pay counted this month that arrived the month before. */
  earlyPay: number;
  /** Pay that arrived this month and counts in the next. */
  laterPay: number;
  /** What usually comes in and goes out, by the same day when the month is in progress. */
  usual: { income: number; spend: number; net: number } | null;
  /** The day usual figures stop at, or null when they cover full months. */
  throughDay: number | null;
  categories: CategoryComparison[];
  /** Largest first. */
  merchants: Merchant[];
  payments: DashboardTransaction[];
  txCount: number;
}

interface Totals {
  income: number;
  spend: number;
  categories: Map<string, number>;
}

function totalFlows(rows: DashboardTransaction[], combined: boolean): Totals {
  const totals: Totals = { income: 0, spend: 0, categories: new Map() };
  for (const row of rows) {
    const flow = row.moved ? null : transactionFlow(row, combined);
    if (!flow) continue;
    totals.income += flow.income;
    totals.spend += flow.spending;
    for (const [category, pence] of categoryParts(row)) {
      totals.categories.set(category, (totals.categories.get(category) ?? 0) - pence);
    }
  }
  return totals;
}

/** One month's figures beside the median of the full months before it. */
export function monthDetails(
  rows: DashboardTransaction[],
  monthKey: string,
  today: Date,
  combined: boolean,
): MonthDetails {
  const selected = monthIndex(monthKey);
  const inProgress = selected === today.getFullYear() * 12 + today.getMonth();
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const throughDay = inProgress && today.getDate() < lastDay ? today.getDate() : null;

  const months = monthsBefore(rows, selected);
  const history = new Map(months.map(month => [month, [] as DashboardTransaction[]]));
  const monthRows: DashboardTransaction[] = [];
  let laterPay = 0;
  for (const row of rows) {
    const month = monthIndex(row.ymKey);
    if (month !== selected && monthIndex(row.dateStr) === selected) laterPay += row.amount;
    if (month === selected) monthRows.push(row);
    else if (throughDay === null || Number(countedOn(row).slice(8)) <= throughDay) history.get(month)?.push(row);
  }

  const totals = totalFlows(monthRows, combined);
  const before = showsUsual(months) ? [...history.values()].map(month => totalFlows(month, combined)) : null;
  const usual = (value: (totals: Totals) => number) => (before ? median(before.map(value)) / 100 : null);

  const names = new Set([totals, ...(before ?? [])].flatMap(month => [...month.categories.keys()]));
  const categories = [...names]
    .map(name => ({
      name,
      amount: (totals.categories.get(name) ?? 0) / 100,
      usual: usual(month => month.categories.get(name) ?? 0),
    }))
    .filter(({ name, amount, usual }) => amount > 0 || (usual ?? 0) > 0 || (amount < 0 && !holdsIncome(name)))
    .sort((a, b) => b.amount - a.amount || (b.usual ?? 0) - (a.usual ?? 0));

  const payments = monthRows
    .filter(row => !row.moved && (transactionFlow(row, combined)?.spending ?? 0) > 0)
    .sort((a, b) => a.amountPence - b.amountPence);
  const merchants = new Map<string, Merchant>();
  for (const { name } of payments) {
    const merchant = merchants.get(name) ?? { name, amount: 0, count: 0 };
    merchant.count++;
    merchants.set(name, merchant);
  }
  for (const row of monthRows) {
    const merchant = merchants.get(row.name);
    // Refunds are taken off what was paid to the same merchant.
    if (merchant && !row.moved) merchant.amount += (transactionFlow(row, combined)?.spending ?? 0) / 100;
  }

  return {
    income: totals.income / 100,
    spend: totals.spend / 100,
    net: monthRows.reduce((sum, row) => sum + (row.moved ? 0 : row.amountPence), 0) / 100,
    moved: monthRows.reduce((sum, row) => sum - (row.moved ? row.amountPence : 0), 0) / 100,
    earlyPay: monthRows.reduce((sum, row) => sum + (row.countsOn ? row.amount : 0), 0),
    laterPay,
    usual: before && {
      income: usual(month => month.income)!,
      spend: usual(month => month.spend)!,
      net: usual(month => month.income - month.spend)!,
    },
    throughDay,
    categories,
    merchants: [...merchants.values()].filter(({ amount }) => amount > 0).sort((a, b) => b.amount - a.amount),
    payments,
    txCount: monthRows.length,
  };
}

/** Every month from the first transaction to the current one, newest first, as YYYY-MM. */
export function monthKeys(rows: DashboardTransaction[], currentMonth: string) {
  const current = monthIndex(currentMonth);
  const first = rows.reduce((earliest, row) => Math.min(earliest, monthIndex(row.dateStr)), current);
  return Array.from({ length: current - first + 1 }, (_, index) => {
    const month = current - index;
    return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`;
  });
}
