import { accountKind } from '../shared/accounts.ts';
import type { Account, AccountBalance } from '../shared/snapshot.ts';

export interface Holding {
  id: string;
  label: string;
  balance: AccountBalance;
}

export interface BalanceTotals {
  /** Everything held, less what is owed on Flex. */
  totalPence: number;
  /** In the accounts themselves, outside pots. */
  availablePence: number;
  potsPence: number;
  /** Negative when money is owed. Null when Flex is not in view or has not been read. */
  flexPence: number | null;
}

export const potsPence = ({ totalPence, availablePence }: AccountBalance) => totalPence - availablePence;

/** Accounts that hold money, with what they hold. Flex is credit, so it is not one of them. */
export function holdings(accounts: Account[]): Holding[] {
  return accounts.flatMap(({ id, label, balance }) =>
    accountKind(id) !== 'flex' && balance ? [{ id, label, balance }] : [],
  );
}

/** What Monzo reported for Flex. */
export function flexBalances(accounts: Account[]): AccountBalance[] {
  return accounts.flatMap(({ id, balance }) => (accountKind(id) === 'flex' && balance ? [balance] : []));
}

export function balanceTotals(accounts: Account[]): BalanceTotals {
  const held = holdings(accounts);
  const available = held.reduce((sum, { balance }) => sum + balance.availablePence, 0);
  const pots = held.reduce((sum, { balance }) => sum + potsPence(balance), 0);
  const flex = flexBalances(accounts);
  const flexPence = flex.length > 0 ? flex.reduce((sum, balance) => sum + balance.totalPence, 0) : null;
  return {
    totalPence: available + pots + (flexPence ?? 0),
    availablePence: available,
    potsPence: pots,
    flexPence,
  };
}
