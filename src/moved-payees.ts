import { isPotTransfer } from '../shared/pots.ts';
import type { Transaction } from '../shared/snapshot.ts';

/** The user's choices by payee key. Payees without one use the default. */
export type PayeeRules = Record<string, boolean>;

export interface TransferPayee {
  key: string;
  name: string;
  /** Whether money sent to or from this payee is saved or moved unless the user says otherwise. */
  savedByDefault: boolean;
}

const payeeKey = (row: Pick<Transaction, 'name'>) => row.name.trim().toLowerCase();

/** Purchases, income and Flex activity already have their own treatment. */
function isTransfer(row: Transaction) {
  return (
    row.kind === 'movement' &&
    row.type !== 'Card payment' &&
    row.category.toLowerCase() !== 'income' &&
    !row.internalTransfer &&
    !row.flexLabel
  );
}

function looksSaved(row: Transaction) {
  return row.category.toLowerCase() === 'savings' || isPotTransfer(row);
}

/** Payees that can be marked as saved or moved, by name. */
export function transferPayees(transactions: Transaction[]): TransferPayee[] {
  const payees = new Map<string, TransferPayee>();
  for (const row of transactions) {
    if (!isTransfer(row)) continue;
    const key = payeeKey(row);
    const payee = payees.get(key);
    if (payee) payee.savedByDefault &&= looksSaved(row);
    else payees.set(key, { key, name: row.name, savedByDefault: looksSaved(row) });
  }
  return [...payees.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function movedPayeeKeys(payees: TransferPayee[], rules: PayeeRules) {
  return payees.filter(({ key, savedByDefault }) => rules[key] ?? savedByDefault).map(({ key }) => key);
}

/** Records only the choices that differ from the defaults, keeping those for payees not listed. */
export function updatePayeeRules(payees: TransferPayee[], rules: PayeeRules, selected: string[]): PayeeRules {
  const next = new Map(Object.entries(rules));
  for (const { key, savedByDefault } of payees) {
    const moved = selected.includes(key);
    if (moved === savedByDefault) next.delete(key);
    else next.set(key, moved);
  }
  return Object.fromEntries(next);
}

export function markMoved(transactions: Transaction[], keys: string[]) {
  const moved = new Set(keys);
  return transactions.map(row => ({ ...row, moved: isTransfer(row) && moved.has(payeeKey(row)) }));
}
