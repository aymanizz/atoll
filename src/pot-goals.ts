import type { Account, Pot } from '../shared/snapshot.ts';
import { holdings } from './balance.ts';

export interface PotGoal {
  key: string;
  pot: Pot;
  accountLabel: string;
  goalPence: number;
  /** Whole percent saved, from 0 to 100. Rounded down, so that only a goal that is reached shows 100. */
  percent: number;
  /** Zero once the goal is reached. */
  leftPence: number;
}

/** Open pots with a goal, in the order of their accounts. */
export function potGoals(accounts: Account[]): PotGoal[] {
  return holdings(accounts).flatMap(({ id, label, balance }) =>
    balance.pots.flatMap((pot, index) => {
      const { goalPence, balancePence } = pot;
      if (!goalPence) return [];
      return {
        key: pot.id ?? `${id} ${index}`,
        pot,
        accountLabel: label,
        goalPence,
        percent: Math.min(100, Math.max(0, Math.floor((balancePence * 100) / goalPence))),
        leftPence: Math.max(0, goalPence - balancePence),
      };
    }),
  );
}

/** The image of every pot by its ID, including deleted ones. */
export function potImages(accounts: Account[]): Record<string, string> {
  return Object.assign({}, ...accounts.map(account => account.potImages));
}
