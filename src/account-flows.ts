import type { Transaction } from '../shared/snapshot.ts';

type FlowRow = Pick<Transaction, 'amountPence' | 'category' | 'split' | 'internalTransfer' | 'flexLabel'>;
type MonthRow = Pick<Transaction, 'amountPence'> & {
  ymKey: string;
  /** Saved or moved between the user's own accounts, so neither income nor spending. */
  moved?: boolean;
};

export interface MonthSummary {
  /** Calendar month as YYYY-MM. */
  ymKey: string;
  /** Every signed entry except money saved or moved. */
  netPence: number;
  /** Net amount saved or moved out. Negative when more came back. */
  movedPence: number;
  incomePence: number;
  /** Net of refunds, so it can be negative. */
  spendPence: number;
  /** Net spending in pence by category. Credits are negative. */
  categories: Record<string, number>;
  txCount: number;
}

/** Categories whose credits are money coming in. In any other category a credit is a refund of spending. */
export function holdsIncome(category: string) {
  return ['income', 'transfers'].includes(category.toLowerCase());
}

/** The signed pence in each category of a payment. An estimated payment is divided as the one it is based on. */
export function categoryParts({
  category,
  amountPence,
  split,
}: Pick<Transaction, 'category' | 'amountPence' | 'split'>): [category: string, pence: number][] {
  const parts = Object.entries(split ?? {});
  const total = parts.reduce((sum, [, pence]) => sum + pence, 0);
  if (total === 0) return [[category, amountPence]];
  return parts.map(([name, pence]) => [name, total === amountPence ? pence : (pence * amountPence) / total]);
}

/**
 * What a row adds to income and spending in pence, or null when it is between the combined accounts.
 * Refunds and repayments are taken off spending instead of counting as income.
 */
export function transactionFlow(row: FlowRow, combined: boolean) {
  if (combined && (row.internalTransfer || row.flexLabel)) return null;
  const isIncome = row.amountPence > 0 && (row.internalTransfer || row.flexLabel || holdsIncome(row.category));
  return isIncome ? { income: row.amountPence, spending: 0 } : { income: 0, spending: 0 - row.amountPence };
}

export function summarizeMonthlyFlows(transactions: (FlowRow & MonthRow)[], combined: boolean) {
  const months = new Map<string, MonthSummary>();
  for (const row of transactions) {
    if (!months.has(row.ymKey)) {
      months.set(row.ymKey, {
        ymKey: row.ymKey,
        netPence: 0,
        movedPence: 0,
        incomePence: 0,
        spendPence: 0,
        categories: Object.create(null),
        txCount: 0,
      });
    }

    const month = months.get(row.ymKey)!;
    month.txCount++;
    if (row.moved) {
      month.movedPence -= row.amountPence;
      continue;
    }
    month.netPence += row.amountPence;
    const flow = transactionFlow(row, combined);
    if (!flow) continue;
    month.incomePence += flow.income;
    month.spendPence += flow.spending;
    for (const [category, pence] of categoryParts(row)) {
      month.categories[category] = (month.categories[category] ?? 0) - pence;
    }
  }

  return [...months.values()].sort((a, b) => a.ymKey.localeCompare(b.ymKey));
}

export function cumulativeBalancesByMonth(transactions: MonthRow[]): Record<string, number> {
  const netByMonth = new Map<string, number>();
  for (const row of transactions) {
    netByMonth.set(row.ymKey, (netByMonth.get(row.ymKey) ?? 0) + (row.moved ? 0 : row.amountPence));
  }

  let runningPence = 0;
  return Object.fromEntries(
    [...netByMonth]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, netPence]) => {
        runningPence += netPence;
        return [key, runningPence / 100];
      }),
  );
}
