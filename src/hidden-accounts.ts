import { accountKind } from '../shared/accounts.ts';
import type { Account, AccountId, Transaction } from '../shared/snapshot.ts';

/** The accounts to leave out. None when that would leave nothing to show. */
export function hiddenAccountIds(accounts: Account[], choices: Record<AccountId, true>): Set<AccountId> {
  const hidden = accounts.map(({ id }) => id).filter(id => Object.hasOwn(choices, id));
  return new Set(hidden.length < accounts.length ? hidden : []);
}

/**
 * Leaves out the transactions of hidden accounts. A transfer with a hidden account is money that came in or went out,
 * because its other side is no longer there to cancel it.
 */
export function withoutHidden(transactions: Transaction[], hidden: Set<AccountId>): Transaction[] {
  if (hidden.size === 0) return transactions;
  const flexHidden = [...hidden].some(id => accountKind(id) === 'flex');
  return transactions
    .filter(row => !hidden.has(row.accountId))
    .map(row => {
      const withHidden = row.transferAccountId !== undefined && hidden.has(row.transferAccountId);
      if (!withHidden && !(flexHidden && row.flexLabel)) return row;
      const { internalTransfer, transferAccountId, flexLabel, ...rest } = row;
      return {
        ...rest,
        ...(!withHidden && internalTransfer && { internalTransfer, transferAccountId }),
        ...(!flexHidden && flexLabel && { flexLabel }),
      };
    });
}
