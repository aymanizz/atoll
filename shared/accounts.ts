import type { AccountId } from './snapshot.ts';

interface AccountOwners {
  id: AccountId;
  owners?: string[];
}

/** What an account is, such as "joint" for "joint-2". */
export function accountKind(id: AccountId) {
  return id.replace(/-\d+$/, '');
}

/** "joint-2" is shown as "Joint 2". */
export function accountLabel(id: AccountId) {
  return id.replace(/[-_]/g, ' ').replace(/^./, letter => letter.toUpperCase());
}

/**
 * Names accounts of the same kind after their owners, such as "Personal (Alex)", when that tells them all apart.
 * Otherwise they keep their numbers.
 */
export function accountLabels(accounts: AccountOwners[]) {
  const named = ({ id, owners = [] }: AccountOwners) =>
    owners.length > 0 ? `${accountLabel(accountKind(id))} (${owners.join(' and ')})` : null;
  return new Map(
    accounts.map(account => {
      const alike = accounts.filter(({ id }) => accountKind(id) === accountKind(account.id));
      const names = new Set(alike.map(named));
      const distinct = alike.length > 1 && names.size === alike.length && !names.has(null);
      return [account.id, (distinct && named(account)) || accountLabel(account.id)];
    }),
  );
}

/**
 * What tells an account apart from others of its kind, which have the same image: its owner's initial, or its number.
 * Null when it is the only one.
 */
export function accountMark(account: AccountOwners, accounts: AccountOwners[]) {
  const alike = accounts.filter(({ id }) => accountKind(id) === accountKind(account.id));
  if (alike.length < 2) return null;
  const initial = ({ owners }: AccountOwners) => owners?.[0]?.match(/\p{L}/u)?.[0].toUpperCase();
  const initials = new Set(alike.map(initial));
  const distinct = initials.size === alike.length && !initials.has(undefined);
  return (distinct && initial(account)) || (account.id.match(/-(\d+)$/)?.[1] ?? '1');
}

const firstKinds = ['flex', 'joint', 'personal'];

/** Personal, Joint and Flex accounts first, then the others by name. */
export function compareAccounts(a: AccountId, b: AccountId) {
  const rank = (id: AccountId) => firstKinds.indexOf(accountKind(id));
  return rank(b) - rank(a) || a.localeCompare(b, 'en', { numeric: true });
}
