import type { EmergencySettings } from '../shared/settings.ts';
import type { Account, Pot } from '../shared/snapshot.ts';
import { holdings } from './balance.ts';
import { categorySet, usualSpending } from './budgets.ts';
import type { DashboardTransaction } from './dashboard-data.ts';
import type { CategoryNames } from './readable-transactions.ts';

/** What most people cannot go without, as imported, until the user chooses. */
export const startingEssentials = ['Bills', 'Groceries', 'Transport'];

/** Months of essentials that guides often suggest: enough to start with, then enough for most people. */
export const coverGoals = [3, 6] as const;

export interface EmergencyCover {
  pots: Pot[];
  /** Pounds in those pots. */
  saved: number;
  /** Pounds spent on essentials in an average month. */
  perMonth: number;
  /** Names of the essential categories. */
  categories: string[];
  /** How long the pots would last, rounded down to a tenth. */
  months: number;
  /** The next number of months to aim for and the pounds still needed. Null once there is enough for the last. */
  next: { months: number; needed: number } | null;
}

/** Open pots that can be chosen, with the account of each. */
export function choosablePots(accounts: Account[]) {
  return holdings(accounts).flatMap(({ label, balance }) =>
    balance.pots.flatMap(pot => (pot.id ? [{ id: pot.id, pot, accountLabel: label }] : [])),
  );
}

/**
 * How long the chosen pots would pay for essentials. Null without a pot or enough history. The average is
 * used, unlike for other usual figures, so that a yearly bill counts.
 */
export function emergencyCover(
  accounts: Account[],
  rows: DashboardTransaction[],
  { pots: chosen = [], categories = startingEssentials }: EmergencySettings,
  names: CategoryNames,
  today: Date,
  combined: boolean,
): EmergencyCover | null {
  const pots = choosablePots(accounts).flatMap(({ id, pot }) => (chosen.includes(id) ? [pot] : []));
  if (pots.length === 0 || categories.length === 0) return null;
  const set = categorySet({ covers: 'only', categories }, names);
  const perYear = usualSpending(rows, set, today, combined, 'year');
  if (perYear === null || perYear <= 0) return null;
  const perMonth = perYear / 12;
  const saved = pots.reduce((sum, { balancePence }) => sum + balancePence, 0) / 100;
  const goal = coverGoals.find(months => saved < months * perMonth);
  return {
    pots,
    saved,
    perMonth,
    categories: set.names,
    months: Math.max(0, Math.floor((saved / perMonth) * 10 + 1e-9) / 10),
    next: goal ? { months: goal, needed: goal * perMonth - saved } : null,
  };
}

/** Such as "2.4 months" or "1 month". */
export const describeMonths = (months: number) => `${months} ${months === 1 ? 'month' : 'months'}`;
