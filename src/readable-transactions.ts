import { isPotTransfer } from '../shared/pots.ts';
import type { Transaction } from '../shared/snapshot.ts';

/** Names the user gave to custom categories, by the category as imported. */
export type CategoryNames = Record<string, string>;

export interface CustomCategory {
  /** The category as imported. */
  key: string;
  /** Payees seen most often in it, to help recognise it. */
  examples: string[];
  count: number;
}

export const unnamedPayment = 'Payment without a name';

/** Monzo sends an ID in place of the name of a category that the user created. */
const customCategory = /^Category [0-9][0-9a-z]{9,}$/i;
/** References that payment services put in place of a payee, and long numbers such as card numbers. */
const bareReference = /^(?:(?:pp|pisp)\d{6,}|\d{12,})$/i;
const longNumber = /^\d{12,}$/;

const ending = (text: string) => text.slice(-4);

function readablePayee(row: Transaction): Pick<Transaction, 'name' | 'desc' | 'notes'> {
  const { name, desc, notes } = row;
  // Monzo names its own plans only "Extra" or "Perks".
  if (row.type === 'Monzo plan' && !/monzo/i.test(name)) return { name: `Monzo ${name}`, desc, notes };
  if (isPotTransfer(row)) return { name: 'Pot transfer', desc, notes };
  if (!bareReference.test(name)) return { name, desc: longNumber.test(desc) ? `Ending ${ending(desc)}` : desc, notes };
  const reference = longNumber.test(name) ? `Ending ${ending(name)}` : name;
  return { name: unnamedPayment, desc: reference, notes: notes || `Reference ${reference}` };
}

/** Two categories given the same name become one. */
function renameParts(split: Record<string, number>, rename: (category: string) => string) {
  const parts = new Map<string, number>();
  for (const [category, pence] of Object.entries(split)) {
    parts.set(rename(category), (parts.get(rename(category)) ?? 0) + pence);
  }
  return Object.fromEntries(parts);
}

/** The names after some were edited. An empty one goes back to having none. */
export function renameCategories(names: CategoryNames, edited: CategoryNames): CategoryNames {
  const all = Object.entries({ ...names, ...edited }).map(([key, name]) => [key, name.trim()]);
  return Object.fromEntries(all.filter(([, name]) => name));
}

/** The name shown for a custom category. */
export function categoryLabel(key: string, names: CategoryNames) {
  return names[key] || `Unnamed category ${ending(key)}`;
}

/** The name shown for any category as imported. */
export function categoryName(key: string, names: CategoryNames) {
  return customCategory.test(key) ? categoryLabel(key, names) : key;
}

/** Replaces IDs and references with something a person can read, and gives pot transfers the pot's image. */
export function readableTransactions(
  transactions: Transaction[],
  names: CategoryNames,
  /** By the pot's ID. */
  potImages: Record<string, string> = {},
): Transaction[] {
  const readable = (category: string) => categoryName(category, names);
  return transactions.map(row => ({
    ...row,
    ...readablePayee(row),
    ...(isPotTransfer(row) && potImages[row.desc] && { logo: potImages[row.desc] }),
    category: readable(row.category),
    ...(row.split && { split: renameParts(row.split, readable) }),
  }));
}

/** Custom categories in the imported transactions, most used first. */
export function customCategories(transactions: Transaction[]): CustomCategory[] {
  const categories = new Map<string, { count: number; payees: Map<string, number> }>();
  for (const row of transactions) {
    for (const category of new Set([row.category, ...Object.keys(row.split ?? {})])) {
      if (!customCategory.test(category)) continue;
      const entry = categories.get(category) ?? { count: 0, payees: new Map<string, number>() };
      const { name } = readablePayee(row);
      entry.count++;
      entry.payees.set(name, (entry.payees.get(name) ?? 0) + 1);
      categories.set(category, entry);
    }
  }
  return [...categories]
    .map(([key, { count, payees }]) => ({
      key,
      count,
      examples: [...payees]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => name),
    }))
    .sort((a, b) => b.count - a.count);
}
