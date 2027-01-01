import type { Transaction } from '../shared/snapshot.ts';

const maxMonths = 12;
const minMonths = 3;

/** Numbers months consecutively, so that they can be counted across years. */
export function monthIndex(dateStr: string) {
  return Number(dateStr.slice(0, 4)) * 12 + Number(dateStr.slice(5, 7)) - 1;
}

/**
 * Up to 12 full months before the given one. The first month of the history is left out because
 * it may be incomplete. Months without transactions are included.
 */
export function monthsBefore(rows: Pick<Transaction, 'dateStr'>[], month: number) {
  const first = rows.reduce((earliest, row) => Math.min(earliest, monthIndex(row.dateStr)), month);
  const start = Math.max(first + 1, month - maxMonths);
  return Array.from({ length: Math.max(0, month - start) }, (_, index) => start + index);
}

/** Whether there are enough months to say what is usual. */
export function showsUsual(months: number[]) {
  return months.length >= minMonths;
}

export function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
