import type { Transaction } from '../../shared/snapshot.ts';
import { bindNames, type SqlValue, type SqlValues } from './filters.ts';

export type SqlType = 'VARCHAR' | 'DATE' | 'BIGINT' | 'BOOLEAN';

export const columns: [name: string, type: SqlType, key: Exclude<keyof Transaction, 'split'>][] = [
  ['id', 'VARCHAR', 'id'],
  ['date', 'DATE', 'dateStr'],
  ['time', 'VARCHAR', 'timeStr'],
  ['account_id', 'VARCHAR', 'accountId'],
  ['name', 'VARCHAR', 'name'],
  ['category', 'VARCHAR', 'category'],
  ['type', 'VARCHAR', 'type'],
  ['kind', 'VARCHAR', 'kind'],
  ['amount_pence', 'BIGINT', 'amountPence'],
  ['description', 'VARCHAR', 'desc'],
  ['notes', 'VARCHAR', 'notes'],
  ['internal_transfer', 'BOOLEAN', 'internalTransfer'],
  ['flex_label', 'BOOLEAN', 'flexLabel'],
];

export const starterQuery = `SELECT strftime(date, '%Y-%m') AS month,
       round(sum(-amount_pence) / 100.0, 2) AS spending_gbp
FROM transactions
WHERE amount_pence < 0
  AND NOT internal_transfer AND NOT flex_label
GROUP BY month
ORDER BY month;`;

export const transactionDefinition = columns.map(([name, type]) => `"${name}" ${type}`).join(', ');
export const resultLimit = 500;
/** Every account that is not excluded. The transactions table has those in view. */
export const transactionTableName = 'all_transactions';

const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;

function literal(value: SqlValue) {
  if (value.type === 'number') return `${value.value}::DOUBLE`;
  // Without a type, DuckDB takes it for a number and refuses to compare it with a date.
  if (value.value === null) return value.type === 'date' ? 'NULL::DATE' : 'NULL::VARCHAR';
  return value.type === 'date' ? `DATE ${quote(value.value)}` : quote(value.value);
}

/** What to run before a query, so that it reads the accounts and filters it should. */
export function prepareStatements(accounts: string[], values: SqlValues) {
  // With one account in view, a transfer with another is money that came in or went out, as on other pages.
  const alone = accounts.length === 1 ? ' REPLACE (false AS internal_transfer, false AS flex_label)' : '';
  const wanted = accounts.length > 0 ? `account_id IN (${accounts.map(quote).join(', ')})` : 'false';
  return [
    `CREATE OR REPLACE VIEW transactions AS SELECT *${alone} FROM ${transactionTableName} WHERE ${wanted}`,
    ...Object.entries(values).map(([name, value]) => `SET VARIABLE "${name}" = ${literal(value)}`),
  ];
}

export function projectTransactions(transactions: Transaction[]): Record<string, string | number | boolean | null>[] {
  return transactions.map(row =>
    Object.fromEntries(
      columns.map(([name, type, key]) => [name, type === 'BOOLEAN' ? row[key] === true : (row[key] ?? null)]),
    ),
  );
}

export function resultQuery(sql: string) {
  return `SELECT * FROM query(${quote(bindNames(sql.trim()))}) LIMIT ${resultLimit + 1}`;
}
