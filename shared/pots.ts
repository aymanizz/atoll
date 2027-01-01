import type { Transaction } from './snapshot.ts';

/** Monzo describes money moved in or out of a pot with only the pot's ID. */
export function isPotTransfer({ desc }: Pick<Transaction, 'desc'>) {
  return desc.startsWith('pot_');
}
