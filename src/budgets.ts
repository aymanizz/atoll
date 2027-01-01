import { maxBudget, maxLeftOut, type BudgetRule, type Carry, type Settings } from '../shared/settings.ts';
import type { Account, Transaction } from '../shared/snapshot.ts';
import type { DashboardTransaction, LedgerState } from './dashboard-data.ts';
import { forecastTotals, type ForecastSource } from './forecast.ts';
import { median, monthIndex, monthsBefore, showsUsual } from './month-history.ts';
import { contribution, penceIn, type CategorySet } from './period-comparison.ts';
import { dateKey, datesIn, monthRange, yearRange, type DateRange } from './period.ts';
import { parseDateParts } from './dashboard-data.ts';
import { addDays } from './schedule.ts';
import { categoryName, type CategoryNames } from './readable-transactions.ts';

/** By ID. */
export type Budgets = Settings['budgets'];
type NamedAccount = Pick<Account, 'id' | 'label'>;

/** A budget runs for a calendar month, or for a year from the date it starts in Settings. */
export type BudgetPeriod = 'month' | 'year';

/** A budget with the names shown for its categories. */
export interface Budget {
  key: string;
  name: string;
  /** Pounds. */
  limit: number;
  period: BudgetPeriod;
  covers: CategorySet;
  /** IDs of the accounts whose spending counts. Null for every account. */
  accounts: string[] | null;
  /** Their names, such as "Personal and Flex". Null for every account. */
  accountNames: string | null;
  /** IDs of transactions that do not count, though their category does. */
  leftOut: Set<string>;
  carry: Carry | null;
}

/** How one budget stands this month or year, in pounds. */
export interface BudgetProgress extends Budget {
  /** The part of the limit that was not spent before. */
  carried: number;
  spent: number;
  /** Negative when over. */
  left: number;
  /** The first date of the month or year. */
  from: string;
  /** Until the month or year ends, today included. */
  daysLeft: number;
  /** The share of the month or year gone by the end of today. */
  elapsed: number;
  /** What can be spent on each of those days. */
  perDay: number;
  /** Transactions this month or year that would count if they were not left out. */
  leftOutCount: number;
  /** Expected by the end of the month or year. Null without enough history. */
  expected: number | null;
  status: 'over' | 'heading over' | 'within';
  /** Whether the month or year is about to end with money left that will not carry over. */
  endsWithSpare: boolean;
}

/** Estimates are too rough to warn about a smaller difference than this share of the limit. */
const margin = 0.05;

/** The days at the end of a month when what is left can be saved. A daily amount would invite spending it. */
export const lastDays = 3;
/** Pounds worth mentioning. */
export const spareFrom = 5;

/** Pounds a day or month, rounded down, because an exact amount invites spending all of it. */
export function roughly(pounds: number) {
  const step = pounds >= 20 ? 5 : 1;
  return Math.floor(Math.max(0, pounds) / step + 1e-9) * step;
}

/** Categories with spending, and any others to include, as imported, with the names shown for them. */
export function spendingCategories(transactions: Transaction[], names: CategoryNames, others: string[] = []) {
  const keys = new Set(
    transactions
      .filter(row => row.amountPence < 0 && !row.internalTransfer && !row.flexLabel)
      .flatMap(row => (row.split ? Object.keys(row.split) : [row.category]))
      .concat(others),
  );
  return [...keys]
    .filter(key => key.toLowerCase() !== 'income')
    .map(key => ({ key, name: categoryName(key, names) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The usual pounds spent on one or more categories in a full month, or in a year at the average of recent months.
 * Null without enough history.
 */
export function usualSpending(
  rows: DashboardTransaction[],
  category: string | CategorySet,
  today: Date,
  combined: boolean,
  period: BudgetPeriod = 'month',
) {
  const months = monthsBefore(rows, today.getFullYear() * 12 + today.getMonth());
  if (!showsUsual(months)) return null;
  const totals = new Map(months.map(month => [month, 0]));
  for (const row of rows) {
    const month = monthIndex(row.dateStr);
    if (totals.has(month)) {
      totals.set(month, totals.get(month)! + contribution(row, 'spending', combined, category));
    }
  }
  const amounts = [...totals.values()];
  // Yearly spending is often on a few things, such as holidays, which a usual month would miss.
  if (period === 'year') return (amounts.reduce((sum, pence) => sum + pence, 0) / amounts.length) * 0.12;
  return median(amounts) / 100;
}

/** Such as "Groceries, Eating out and 2 more". */
export function describeCategories({ covers, names }: CategorySet) {
  if (covers === 'except' && names.length === 0) return 'All spending';
  const shown = names.slice(0, names.length > 3 ? 2 : 3);
  const last = names.length > 3 ? `${names.length - 2} more` : shown.length > 1 ? shown.pop() : null;
  const list = shown.join(', ') + (last ? ` and ${last}` : '');
  return covers === 'except' ? `Everything except ${list}` : list;
}

export function categorySet(
  { covers, categories }: Pick<BudgetRule, 'covers' | 'categories'>,
  names: CategoryNames,
): CategorySet {
  const shown = new Set(categories.map(key => categoryName(key, names)));
  return { covers, names: [...shown].sort((a, b) => a.localeCompare(b)) };
}

/** The rows of the accounts a budget covers. */
export function inAccounts<Row extends Pick<Transaction, 'accountId'>>(rows: Row[], accounts: string[] | null) {
  return accounts ? rows.filter(({ accountId }) => accounts.includes(accountId)) : rows;
}

/** Tells apart budgets with the same categories, such as "Groceries (Joint)". */
export function fullName({ name, accountNames }: Pick<Budget, 'name' | 'accountNames'>) {
  return accountNames ? `${name} (${accountNames})` : name;
}

/** Such as "Personal and Flex". Accounts that are excluded or gone are not named. */
export function describeAccounts(ids: string[], accounts: NamedAccount[]) {
  const names = accounts.filter(({ id }) => ids.includes(id)).map(({ label }) => label);
  return names.length > 0 ? describeCategories({ covers: 'only', names }) : 'Excluded accounts';
}

/**
 * Sorts budgets by whether the accounts in view are all that they count, or wider than that. Those that count none of them are left out,
 * as are accounts that are excluded.
 */
export function budgetsInView(all: BudgetProgress[], shown: string[], inUse: Pick<Account, 'id'>[]) {
  const budgets: BudgetProgress[] = [];
  const wider: BudgetProgress[] = [];
  for (const budget of all) {
    const counted = inUse.map(({ id }) => id).filter(id => budget.accounts?.includes(id) ?? true);
    if (!counted.some(id => shown.includes(id))) continue;
    (counted.every(id => shown.includes(id)) ? budgets : wider).push(budget);
  }
  return { budgets, wider };
}

export function readBudgets(budgets: Budgets, names: CategoryNames, accounts: NamedAccount[] = []): Budget[] {
  return Object.entries(budgets).map(([key, rule]) => {
    const covers = categorySet(rule, names);
    return {
      key,
      name: rule.name || describeCategories(covers),
      limit: rule.amountPence / 100,
      period: rule.period ?? 'month',
      covers,
      accounts: rule.accounts ?? null,
      accountNames: rule.accounts ? describeAccounts(rule.accounts, accounts) : null,
      leftOut: new Set(rule.leftOut),
      carry: rule.carry ?? null,
    };
  });
}

/** The transactions a budget counts. A split payment shows only the share that counts. */
export function budgetTransactions(rows: DashboardTransaction[], set: CategorySet, combined: boolean) {
  return rows.flatMap(row => {
    if (contribution(row, 'spending', combined, set) === 0) return [];
    if (!row.split) return [row];
    const counted = Object.entries(row.split).filter(([name]) => set.names.includes(name) === (set.covers === 'only'));
    const amountPence = penceIn(row, set);
    const category = counted.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a))[0];
    return [{ ...row, category, split: Object.fromEntries(counted), amountPence, amount: amountPence / 100 }];
  });
}

/** Whether a transaction is in a budget's accounts and categories, left out or not. */
export function isInBudget(row: DashboardTransaction, { covers, accounts }: Budget, combined: boolean) {
  return (!accounts || accounts.includes(row.accountId)) && contribution(row, 'spending', combined, covers) !== 0;
}

/** Leaves a transaction out of one budget, or counts it again. */
export function leaveOut(budgets: Budgets, key: string, id: string, leave: boolean): Budgets {
  const { leftOut = [], ...rule } = budgets[key];
  const others = leftOut.filter(other => other !== id);
  // The oldest make room, because their month or year is long over.
  const next = leave ? [...others, id].slice(-maxLeftOut) : others;
  return { ...budgets, [key]: next.length > 0 ? { ...rule, leftOut: next } : rule };
}

/** Opens what counts towards a budget in the given month, or in its year so far. */
export function budgetFilters({ key, period }: Budget, month: string): Partial<LedgerState> {
  return period === 'year' ? { period: 'this-year', budget: key } : { month, budget: key };
}

/** The month or year of a budget that a date is in. */
export function budgetRange(period: BudgetPeriod, date: Date, yearStart: string) {
  return period === 'year' ? yearRange(date, yearStart) : monthRange(date.getFullYear(), date.getMonth());
}

function spentPence(
  rows: DashboardTransaction[],
  { covers, accounts, leftOut }: Budget,
  combined: boolean,
  range: DateRange,
) {
  return inAccounts(rows, accounts)
    .filter(({ id, dateStr }) => dateStr >= range.from && dateStr <= range.to && !leftOut.has(id))
    .reduce((sum, row) => sum + contribution(row, 'spending', combined, covers), 0);
}

/**
 * Pence not spent in earlier months or years. Going over uses up what was carried, but is not itself carried,
 * so that every month or year starts with at least the budget.
 */
export function carriedPence(
  rows: DashboardTransaction[],
  budget: Budget,
  combined: boolean,
  today: Date,
  yearStart: string,
) {
  const { carry, limit, period } = budget;
  if (!carry) return 0;
  const current = budgetRange(period, today, yearStart).from;
  let range = budgetRange(period, parseDateParts(carry.from), yearStart);
  let pence = carry.pence;
  while (range.from < current) {
    pence = Math.max(0, Math.round(pence + limit * 100 - spentPence(rows, budget, combined, range)));
    range = budgetRange(period, addDays(parseDateParts(range.to), 1), yearStart);
  }
  return pence;
}

/**
 * Fixes what was carried so far in budgets whose amount, categories or accounts changed, because the new ones say
 * nothing about earlier months.
 */
export function keepCarried(
  before: Budgets,
  after: Budgets,
  names: CategoryNames,
  { rows, combined, today }: Pick<ForecastSource, 'rows' | 'combined' | 'today'>,
  yearStart: string,
): Budgets {
  const old = new Map(readBudgets(before, names).map(budget => [budget.key, budget]));
  return Object.fromEntries(
    Object.entries(after).map(([key, rule]) => {
      const previous = before[key];
      const same =
        previous?.amountPence === rule.amountPence &&
        previous.covers === rule.covers &&
        JSON.stringify([previous.categories, previous.accounts]) === JSON.stringify([rule.categories, rule.accounts]);
      if (!rule.carry || !previous?.carry || same || previous.period !== rule.period) return [key, rule];
      const { from } = budgetRange(rule.period ?? 'month', today, yearStart);
      const pence = Math.min(maxBudget, carriedPence(rows, old.get(key)!, combined, today, yearStart));
      return [key, { ...rule, carry: { from, pence } }];
    }),
  );
}

/** What estimates for some of the accounts are based on. Transfers between any of the user's accounts still cancel out. */
function sourceIn(source: ForecastSource, accounts: string[] | null): ForecastSource {
  if (!accounts) return source;
  return {
    ...source,
    rows: inAccounts(source.rows, accounts),
    // One now paid from another account is not expected here again.
    subscriptions: source.subscriptions.map(series =>
      accounts.includes(series.items.at(-1)!.accountId) ? series : { ...series, ended: true },
    ),
  };
}

/** How each budget stands. The source has every account in use, whichever are in view. */
export function budgetProgress(
  budgets: Budgets,
  names: CategoryNames,
  everything: ForecastSource,
  yearStart: string,
  accounts: NamedAccount[] = [],
): BudgetProgress[] {
  const { today, combined } = everything;
  return readBudgets(budgets, names, accounts).map(budget => {
    const source = sourceIn(everything, budget.accounts);
    const { covers, leftOut, period } = budget;
    const range = budgetRange(period, today, yearStart);
    const inRange = ({ dateStr }: DashboardTransaction) => dateStr >= range.from && dateStr <= range.to;
    const rows = leftOut.size > 0 ? source.rows.filter(({ id }) => !leftOut.has(id)) : source.rows;
    const carried = carriedPence(rows, budget, combined, today, yearStart) / 100;
    const limit = budget.limit + carried;
    const spent = spentPence(rows, budget, combined, range) / 100;
    const left = Math.round((limit - spent) * 100) / 100;
    const daysLeft = datesIn({ from: dateKey(today), to: range.to }).length;
    const expected =
      daysLeft === 1 ? spent : (forecastTotals({ ...source, rows }, range, spent, 'spending', covers)?.at(-1) ?? null);
    return {
      ...budget,
      limit,
      carried,
      spent,
      left,
      from: range.from,
      daysLeft,
      elapsed: 1 - (daysLeft - 1) / datesIn(range).length,
      perDay: Math.max(0, left) / daysLeft,
      leftOutCount: source.rows.filter(row => leftOut.has(row.id) && inRange(row) && isInBudget(row, budget, combined))
        .length,
      expected,
      status: left < 0 ? 'over' : expected !== null && expected > limit * (1 + margin) ? 'heading over' : 'within',
      endsWithSpare:
        !budget.carry &&
        daysLeft <= lastDays &&
        Math.min(left, expected === null ? left : limit - expected) >= spareFrom,
    };
  });
}

const statuses: BudgetProgress['status'][] = ['over', 'heading over', 'within'];

/** Monthly budgets, then yearly ones. Those in trouble come first, then those with the largest share spent. */
export function budgetGroups(budgets: BudgetProgress[]) {
  return (['month', 'year'] as const)
    .map(period => ({
      period,
      budgets: budgets
        .filter(budget => budget.period === period)
        .sort(
          (a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status) || b.spent / b.limit - a.spent / a.limit,
        ),
    }))
    .filter(group => group.budgets.length > 0);
}
