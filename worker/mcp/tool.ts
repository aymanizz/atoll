import { z } from 'zod';
import type { MonzoSnapshot } from '../../shared/snapshot.ts';
import { dateKey, deriveAll, type Derived } from './calculations.ts';

/** Something the assistant can put right. Its message is shown to it. */
export class Refusal extends Error {}

export const pounds = (pence: number) => Math.round(pence) / 100;
export const rounded = (amount: number) => pounds(amount * 100);

export const readAll = ({ accounts, transactions, settings }: MonzoSnapshot) =>
  deriveAll(accounts, transactions, settings.settings);

/** A name to look up, in any mix of capitals. */
export const nameInput = (description: string) => z.string().trim().min(1).max(200).describe(description);

export const dateInput = (description: string) =>
  z
    .string()
    .refine(text => /^\d{4}-\d{2}-\d{2}$/.test(text) && isRealDate(text), 'Use a date that exists, as YYYY-MM-DD.')
    .describe(`${description}, as YYYY-MM-DD`);

function isRealDate(text: string) {
  const [year, month, day] = text.split('-').map(Number);
  return dateKey(new Date(year, month - 1, day)) === text;
}

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Lists a few choices for an error message. */
export const listNames = (names: string[]) => names.slice(0, 60).join(', ') || 'none';

export function findAccount(accounts: Derived['accounts'], wanted: string) {
  const found = accounts.find(({ id, label }) => sameName(id, wanted) || sameName(label, wanted));
  if (!found)
    throw new Refusal(`No account is called that. Accounts: ${listNames(accounts.map(({ label }) => label))}.`);
  return found;
}
