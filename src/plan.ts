import { isCommitted, recurringIds, summarizeCommitments } from './commitments.ts';
import { transactionFlow } from './account-flows.ts';
import { lastDays, roughly, spareFrom } from './budgets.ts';
import { countedOn, type DashboardTransaction } from './dashboard-data.ts';
import type { ForecastSource } from './forecast.ts';
import { median, monthIndex, monthsBefore } from './month-history.ts';
import { lateInMonth, type PaySource } from './pay.ts';
import { dateKey, monthRange } from './period.ts';
import { addDays, timesPerYear } from './schedule.ts';

type Row = DashboardTransaction;

/** What the plan is worked out from, before the amount to save is known. In pounds. */
export interface PlanBasis {
  income: number;
  /** Whether that is what usually comes in, because pay is still to come this month. */
  incomeIsUsual: boolean;
  /** Recurring payments a month, with yearly and quarterly ones spread out. */
  bills: number;
  /** The part of that paid less often than monthly. */
  spread: number;
  /** Paid this month towards those, which can be far more than their share. */
  spreadPaid: number;
  /** Spent this month on everything else, less refunds. */
  spent: number;
  /** The usual total of that in a full month. */
  usualSpent: number;
  /** Saved or moved out this month. Negative when more came back. */
  saved: number;
  /** The usual total of that in a full month. Never negative. */
  usualSaved: number;
  /** What a full month usually leaves after all spending, before anything is saved. Negative when it costs more. */
  usualLeft: number;
  /** Until the month ends, today included. */
  daysLeft: number;
}

export interface Plan extends PlanBasis {
  /** What to save this month. */
  save: number;
  /** What is left of income after bills and savings. Negative when they come to more. */
  toSpend: number;
  /** Negative when over. */
  left: number;
  /** Pounds a day, rounded down. */
  perDay: number;
  /** Whether the month is about to end with money left. */
  endsWithSpare: boolean;
}

const lateDays = 14;
/** How long after pay arrives to mention that nothing was saved, in days. */
const reminderDays = { from: 3, to: 14 };

const savedIn = (rows: Row[]) => rows.reduce((sum, row) => sum - (row.moved ? row.amountPence : 0), 0) / 100;

/** The month that the next pay counts in, as YYYY-MM, when it arrives on time. */
function countsBy({ next, frequency, rule }: PaySource) {
  const early = rule.countsTowards === 'next' && frequency === 'Monthly' && next.getDate() > lateInMonth;
  return dateKey(new Date(next.getFullYear(), next.getMonth() + (early ? 1 : 0), 1)).slice(0, 7);
}

/** This month before anything is set aside. Null without enough history to say what is usual. */
export function planBasis({ rows, subscriptions, paySources, combined, today }: ForecastSource): PlanBasis | null {
  const { fixed, spread, usualIncome, usualFlexible, usualLeft } = summarizeCommitments(
    rows,
    subscriptions,
    today,
    combined,
  );
  if (usualIncome === null || usualFlexible === null || usualLeft === null) return null;

  const now = dateKey(today);
  const thisMonth = now.slice(0, 7);
  const monthRows = rows.filter(row => countedOn(row).slice(0, 7) === thisMonth);

  // One that was cancelled is no longer in the bills, so what it took this month is spending.
  const committed = subscriptions.filter(isCommitted);
  const bills = recurringIds(committed);
  const spreadBills = recurringIds(committed.filter(({ frequency }) => timesPerYear[frequency] < 12));
  let income = 0;
  let spent = 0;
  let spreadPaid = 0;
  for (const row of monthRows) {
    const flow = row.moved ? null : transactionFlow(row, combined);
    if (!flow) continue;
    income += flow.income / 100;
    if (!bills.has(row.id)) spent += flow.spending / 100;
    else if (spreadBills.has(row.id)) spreadPaid += flow.spending / 100;
  }

  // Pay more than two weeks late seems to have stopped, so its usual amount is not there to spend.
  const payToCome = paySources.some(source => countsBy(source) <= thisMonth && addDays(source.next, lateDays) >= today);
  const incomeIsUsual = (payToCome || paySources.length === 0) && usualIncome > income;

  const months = monthsBefore(rows, monthIndex(now));
  const usualSaved = median(months.map(month => savedIn(rows.filter(({ dateStr }) => monthIndex(dateStr) === month))));
  return {
    income: incomeIsUsual ? usualIncome : income,
    incomeIsUsual,
    bills: fixed,
    spread,
    spreadPaid,
    spent,
    usualSpent: usualFlexible,
    saved: savedIn(monthRows),
    usualSaved: Math.max(0, usualSaved),
    usualLeft,
    daysLeft: Number(monthRange(today.getFullYear(), today.getMonth()).to.slice(8)) - today.getDate() + 1,
  };
}

/** Suggestions are rounded to this many pounds. */
const suggestionStep = 5;

export interface SavingSuggestion {
  pounds: number;
  /** What is usually saved, or a share of what is usually left. */
  from: 'saved' | 'left';
}

/** What to save each month: the usual amount, or half of what is usually left. Null when nothing is. */
export function suggestSaving({ usualSaved, usualLeft }: PlanBasis): SavingSuggestion | null {
  const saved = Math.round(usualSaved / suggestionStep) * suggestionStep;
  if (saved > 0) return { pounds: saved, from: 'saved' };
  // The other half is for months that cost more than usual.
  const share = Math.floor(usualLeft / 2 / suggestionStep) * suggestionStep;
  return share > 0 ? { pounds: share, from: 'left' } : null;
}

/** This month with an amount in pounds saved first. */
export function makePlan(basis: PlanBasis, save: number): Plan {
  const pounds = (value: number) => Math.round(value * 100) / 100;
  const toSpend = pounds(basis.income - basis.bills - save);
  const left = pounds(toSpend - basis.spent);
  const perDay = roughly(left / basis.daysLeft);
  return { ...basis, save, toSpend, left, perDay, endsWithSpare: basis.daysLeft <= lastDays && left >= spareFrom };
}

export interface SavingReminder {
  /** What arrived. */
  pay: Row;
  /** What the plan is to save each month, in pounds. */
  save: number;
}

/** The latest pay, when it came a few days ago and nothing has been saved since, or earlier this month. */
export function savingReminder({ rows, paySources, today }: ForecastSource, save: number): SavingReminder | null {
  const latest = paySources.toSorted((a, b) => b.last.getTime() - a.last.getTime())[0]?.payments.at(-1);
  const pay = latest && rows.find(({ id }) => id === latest.id);
  if (!pay || addDays(pay.date, reminderDays.from) > today || addDays(pay.date, reminderDays.to) < today) return null;
  const monthStart = `${dateKey(today).slice(0, 7)}-01`;
  const since = pay.dateStr < monthStart ? pay.dateStr : monthStart;
  return savedIn(rows.filter(({ dateStr }) => dateStr >= since)) > 0 ? null : { pay, save };
}
