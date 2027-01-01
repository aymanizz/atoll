import { isFrequency, type Frequency, type PayRule } from '../shared/settings.ts';
import type { Transaction } from '../shared/snapshot.ts';
import { holdsIncome } from './account-flows.ts';
import { parseDateParts } from './dashboard-data.ts';
import { median } from './month-history.ts';
import { addDays, detectFrequency, nextOnDay, stepDate } from './schedule.ts';

export interface PaySource {
  key: string;
  name: string;
  /** The user's choice. */
  rule: PayRule;
  /** Chosen by the user, or worked out from the payments. */
  frequency: Frequency;
  /** Usual amount in pounds. */
  amount: number;
  last: Date;
  next: Date;
  accountIds: string[];
  /** Payments of the usual size, leaving out small ones such as expenses. */
  payments: PayRow[];
}

type PayRow = Transaction & { moved?: boolean };

const dayLength = 86_400_000;
/** Pay arriving after this day can count towards the next month. */
export const lateInMonth = 15;
const missedAfterDays = 14;

export const payerKey = (row: Pick<Transaction, 'name'>) => row.name.trim().toLowerCase();

/** Whether a transaction could be pay. Credits in other categories are refunds. */
export function canBePay(row: PayRow) {
  return row.amountPence > 0 && holdsIncome(row.category) && !row.internalTransfer && !row.flexLabel && !row.moved;
}

/** Everyone who could be a payer, by name. */
export function possiblePayers(rows: PayRow[]) {
  const names = new Map<string, string>();
  for (const row of rows) if (canBePay(row) && !names.has(payerKey(row))) names.set(payerKey(row), row.name);
  return [...names].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The day monthly pay usually arrives. Days either side of a month's end count as close together. */
function usualPayday(days: number[]) {
  const acrossMonths = Math.max(...days) - Math.min(...days) > lateInMonth;
  const usual = Math.round(median(days.map(day => (acrossMonths && day <= lateInMonth ? day + 31 : day))));
  return usual > 31 ? usual - 31 : usual;
}

function describeSource(key: string, rows: PayRow[], rule: PayRule): PaySource & { detected: Frequency | null } {
  const typical = median(rows.slice(-12).map(row => row.amountPence));
  const payments = rows.filter(row => row.amountPence >= typical / 2);
  const days = [...new Set(payments.map(row => row.dateStr))];
  const gaps = days.slice(1).map((day, index) => (Date.parse(day) - Date.parse(days[index])) / dayLength);
  const detected = detectFrequency(gaps);
  const frequency = isFrequency(rule.frequency) ? rule.frequency : (detected ?? 'Monthly');
  const dates = days.slice(-6).map(parseDateParts);
  const last = dates.at(-1)!;
  return {
    key,
    name: rows.at(-1)!.name,
    rule,
    frequency,
    detected,
    amount: median(payments.slice(-6).map(row => row.amountPence)) / 100,
    last,
    next:
      frequency === 'Monthly'
        ? nextOnDay(last, usualPayday(dates.map(date => date.getDate())))
        : stepDate(last, frequency),
    accountIds: [...new Set(payments.map(row => row.accountId))],
    payments,
  };
}

/**
 * The payers the user chose or, when there are none, the one that paid the most over the last year
 * in the Income category on a regular schedule.
 */
export function paySources(rows: PayRow[], rules: Record<string, PayRule>): PaySource[] {
  const groups = new Map<string, PayRow[]>();
  for (const row of rows) {
    if (!canBePay(row)) continue;
    const key = payerKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  for (const group of groups.values()) group.sort((a, b) => a.dateStr.localeCompare(b.dateStr));

  const chosen = Object.entries(rules).flatMap(([key, rule]) =>
    rule.frequency !== 'never' && groups.has(key) ? [describeSource(key, groups.get(key)!, rule)] : [],
  );
  if (chosen.length > 0) return chosen;

  const newest = rows.reduce((latest, row) => Math.max(latest, Date.parse(row.dateStr)), 0);
  const daysOld = (row: PayRow) => (newest - Date.parse(row.dateStr)) / dayLength;
  let best: { source: PaySource; total: number } | null = null;
  for (const [key, group] of groups) {
    if (rules[key]) continue;
    const income = group.filter(row => row.category.toLowerCase() === 'income');
    if (income.length < 3 || daysOld(income.at(-1)!) > 75) continue;
    const source = describeSource(key, income, { name: group[0].name, frequency: 'auto', countsTowards: 'arrival' });
    const total = income.reduce((sum, row) => sum + (daysOld(row) <= 365 ? row.amountPence : 0), 0);
    if (source.detected && source.payments.length >= 3 && total > (best?.total ?? 0)) best = { source, total };
  }
  return best ? [best.source] : [];
}

/** The next pay expected, or null when every payer seems to have stopped. */
export function nextPay(sources: PaySource[], today: Date) {
  const expected = sources
    .filter(({ next }) => addDays(next, missedAfterDays) >= today)
    .sort((a, b) => a.next.getTime() - b.next.getTime());
  return expected.length > 0 ? { ...expected[0], late: expected[0].next < today } : null;
}

/** Counts late monthly pay from the first day of the next month, where the user asked for that. */
export function countPay<Row extends PayRow>(rows: Row[], sources: PaySource[]): (Row & { countsOn?: string })[] {
  const late = new Set(
    sources
      .filter(({ rule, frequency }) => rule.countsTowards === 'next' && frequency === 'Monthly')
      .flatMap(({ payments }) => payments.filter(row => Number(row.dateStr.slice(8)) > lateInMonth).map(row => row.id)),
  );
  if (late.size === 0) return rows;
  return rows.map(row => {
    if (!late.has(row.id)) return row;
    const [year, month] = row.dateStr.split('-').map(Number);
    const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
    return { ...row, countsOn: `${next}-01` };
  });
}
