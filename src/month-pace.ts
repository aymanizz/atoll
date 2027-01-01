import type { Transaction } from '../shared/snapshot.ts';
import { transactionFlow } from './account-flows.ts';
import { median, monthIndex, monthsBefore, showsUsual } from './month-history.ts';

type PaceRow = Pick<Transaction, 'dateStr' | 'amountPence' | 'category' | 'internalTransfer' | 'flexLabel'> & {
  moved?: boolean;
};

export interface MonthPace {
  /** Pounds spent by the end of each day so far, starting with the 1st. */
  spent: number[];
  /** Pounds usually spent by the end of each day of the month, or null without enough history. */
  usual: number[] | null;
  /** Full months behind the usual figures. */
  monthsUsed: number;
}

/** Compares this month's running spending with the median of the latest full months. */
export function monthPace(rows: PaceRow[], today: Date, combined: boolean): MonthPace {
  const current = today.getFullYear() * 12 + today.getMonth();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();

  const daily = new Map<number, number[]>();
  for (const row of rows) {
    const spending = row.moved ? 0 : (transactionFlow(row, combined)?.spending ?? 0);
    if (!spending) continue;
    const month = monthIndex(row.dateStr);
    if (!daily.has(month)) daily.set(month, Array(31).fill(0));
    daily.get(month)![Number(row.dateStr.slice(8)) - 1] += spending;
  }

  /** Pence spent by the end of each day. The last day includes any later days of a longer month. */
  const running = (month: number) => {
    let total = 0;
    const totals = (daily.get(month) ?? Array<number>(31).fill(0)).map(amount => (total += amount));
    return [...totals.slice(0, daysInMonth - 1), total];
  };

  const history = monthsBefore(rows, current);
  const totals = history.map(running);
  return {
    spent: running(current)
      .slice(0, today.getDate())
      .map(pence => pence / 100),
    usual: !showsUsual(history)
      ? null
      : Array.from({ length: daysInMonth }, (_, day) => median(totals.map(month => month[day])) / 100),
    monthsUsed: history.length,
  };
}
