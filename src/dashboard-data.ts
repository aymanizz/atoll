import type { Transaction } from '../shared/snapshot.ts';
import { formatDay } from './format.ts';
import type { Bucket, DateRange } from './period.ts';
import { categoryParts, cumulativeBalancesByMonth, summarizeMonthlyFlows, type MonthSummary } from './account-flows.ts';

export interface DashboardTransaction extends Transaction {
  /** Local midnight on the transaction's UK calendar date. */
  date: Date;
  /** The month it counts in. */
  ymKey: string;
  /** Signed pounds. */
  amount: number;
  /** Saved or moved between the user's own accounts, so neither income nor spending. */
  moved?: boolean;
  /** The date it counts from, as YYYY-MM-DD, when pay is for a later month than the one it arrived in. */
  countsOn?: string;
}

export interface MonthData extends MonthSummary {
  label: string;
  /** On the chart's axis: a short name, over the year or month it is in. */
  axis: { label: string; group: string };
  income: number;
  spend: number;
  net: number;
  netBalance: number;
}

/** One category's net spending in a month. */
export interface CategoryEntry {
  name: string;
  amountPence: number;
}

/** A date, or the first and last date of a range. */
export function formatDates({ from, to }: DateRange) {
  const start = parseDateParts(from);
  const end = parseDateParts(to);
  if (from === to) return formatDay(start, true);
  return `${formatDay(start, start.getFullYear() !== end.getFullYear())} to ${formatDay(end, true)}`;
}

export type SortField = 'date' | 'name' | 'category' | 'amount';

export interface LedgerFilters {
  search: string;
  category: string;
  type: string;
  sortField: SortField;
  sortAsc: boolean;
}

/** Ledger controls, kept in the address and by the dashboard so they survive switching tabs. */
export interface LedgerState extends LedgerFilters {
  /** A preset or chosen dates. A month replaces it. */
  period: string;
  /** Shows only the recurring payment with this key. */
  subscription: string | null;
  /** Shows only what counts towards the budget with this key. */
  budget: string | null;
  /** Shows only what this widget counts. */
  widget: string | null;
  /** Shows what counts in this month, as YYYY-MM. Set by links from other pages. */
  month: string | null;
  page: number;
}

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local midnight on a YYYY-MM-DD date. */
export function parseDateParts(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatMonthYear(ymKey: string) {
  const [year, month] = ymKey.split('-');
  return `${monthNames[Number(month) - 1]} ${year}`;
}

/** The date a transaction counts on, which decides its month and year. */
export function countedOn(row: Pick<DashboardTransaction, 'dateStr' | 'countsOn'>) {
  return row.countsOn ?? row.dateStr;
}

/** Transactions for one account, or every account for "all", newest first. */
export function accountTransactions(
  transactions: (Transaction & Pick<DashboardTransaction, 'moved' | 'countsOn'>)[],
  accountId: string,
): DashboardTransaction[] {
  return transactions
    .filter(row => accountId === 'all' || row.accountId === accountId)
    .map(row => ({
      ...row,
      date: parseDateParts(row.dateStr),
      ymKey: countedOn(row).slice(0, 7),
      amount: row.amountPence / 100,
    }))
    .sort((a, b) => b.date.getTime() - a.date.getTime() || b.timeStr.localeCompare(a.timeStr));
}

/** Monthly totals for the period, with balances accumulated over the account's whole history. */
export function monthlyBreakdown(
  periodRows: DashboardTransaction[],
  accountRows: DashboardTransaction[],
  combined: boolean,
): MonthData[] {
  const balances = cumulativeBalancesByMonth(accountRows);
  return summarizeMonthlyFlows(periodRows, combined).map(month => ({
    ...month,
    label: formatMonthYear(month.ymKey),
    axis: { label: formatMonthYear(month.ymKey).slice(0, 3), group: month.ymKey.slice(0, 4) },
    income: month.incomePence / 100,
    spend: month.spendPence / 100,
    net: month.netPence / 100,
    netBalance: balances[month.ymKey] ?? 0,
  }));
}

/** Totals for each week or month, including empty ones. Balances accumulate over the whole history. */
export function bucketBreakdown(rows: DashboardTransaction[], buckets: Bucket[], combined: boolean): MonthData[] {
  const before = rows.filter(row => !row.moved && countedOn(row) < buckets[0]?.from);
  let balancePence = before.reduce((sum, row) => sum + row.amountPence, 0);
  return buckets.map(({ key, unit, from, to }) => {
    const inside = rows.filter(row => countedOn(row) >= from && countedOn(row) <= to);
    const [month] = summarizeMonthlyFlows(
      inside.map(row => ({ ...row, ymKey: key })),
      combined,
    );
    balancePence += month?.netPence ?? 0;
    const start = parseDateParts(from);
    return {
      ...(month ?? {
        ymKey: key,
        netPence: 0,
        movedPence: 0,
        incomePence: 0,
        spendPence: 0,
        categories: {},
        txCount: 0,
      }),
      label: unit === 'month' ? formatMonthYear(key) : formatDates({ from, to }),
      axis:
        unit === 'month'
          ? { label: monthNames[start.getMonth()], group: from.slice(0, 4) }
          : { label: String(start.getDate()), group: monthNames[start.getMonth()] },
      income: (month?.incomePence ?? 0) / 100,
      spend: (month?.spendPence ?? 0) / 100,
      net: (month?.netPence ?? 0) / 100,
      netBalance: balancePence / 100,
    };
  });
}

/** How far spending exceeded income, in pounds. */
export function overspend({ spendPence, incomePence }: Pick<MonthSummary, 'spendPence' | 'incomePence'>) {
  return Math.max(0, spendPence - incomePence) / 100;
}

/** Total in pounds. */
export function categoryTotal(entries: CategoryEntry[]) {
  return entries.reduce((sum, entry) => sum + entry.amountPence, 0) / 100;
}

export function spendingCategories(transactions: (Transaction & { moved?: boolean })[]) {
  const names = new Set(
    transactions
      .filter(row => !row.moved)
      .flatMap(categoryParts)
      .filter(([category, pence]) => category && (pence < 0 || category.toLowerCase() !== 'income'))
      .map(([category]) => category),
  );
  return [...names].sort((a, b) => a.localeCompare(b));
}

/**
 * Filters and sorts the ledger. Pass transaction IDs to show one recurring payment's history. With a category
 * chosen, a split payment shows only its share.
 */
export function filterLedger(rows: DashboardTransaction[], filters: LedgerFilters, ids: Set<string> | null) {
  const query = filters.search.trim().toLowerCase();
  const direction = filters.sortAsc ? 1 : -1;
  return rows
    .map(row => (row.split && filters.category !== 'All' ? shareOf(row, filters.category) : row))
    .filter(
      row =>
        (!ids || ids.has(row.id)) &&
        (filters.category === 'All' || row.category === filters.category) &&
        (filters.type === 'All' || row.type === filters.type) &&
        // IDs start with the account, which would otherwise match searches such as "flex".
        (!query ||
          [row.name, row.notes, row.desc, row.category, row.id.slice(row.accountId.length + 1)].some(text =>
            text.toLowerCase().includes(query),
          )),
    )
    .sort((a, b) => direction * compareBy(filters.sortField, a, b));
}

function shareOf(row: DashboardTransaction, category: string): DashboardTransaction {
  const pence = row.split?.[category];
  return pence === undefined ? row : { ...row, category, amountPence: pence, amount: pence / 100 };
}

function compareBy(field: SortField, a: DashboardTransaction, b: DashboardTransaction) {
  switch (field) {
    case 'date':
      return a.date.getTime() - b.date.getTime();
    case 'amount':
      return a.amount - b.amount;
    default:
      return a[field].localeCompare(b[field]);
  }
}
