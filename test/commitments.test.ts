import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import { commitmentMonths, commitmentsByMonth, recurringIds, summarizeCommitments } from '../src/commitments.ts';
import { accountTransactions, parseDateParts } from '../src/dashboard-data.ts';
import { recurringSeries } from '../src/subscriptions.ts';

let nextId = 0;
const row = (name: string, dateStr: string, pounds: number, category: string, fields: Partial<Transaction> = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: 'movement',
    dateStr,
    timeStr: '',
    name,
    desc: '',
    category,
    type: 'Bank transfer',
    emoji: '',
    notes: '',
    amountPence: pounds * 100,
    ...fields,
  }) as Transaction;

const months = Array.from({ length: 14 }, (_, index) =>
  new Date(Date.UTC(2025, 4 + index, 1)).toISOString().slice(0, 7),
);
const rows = accountTransactions(
  [
    ...months.flatMap((month, index) => [
      row('Employer', `${month}-01`, 2000, 'Income'),
      row('Rent', `${month}-02`, -500, 'Bills'),
      row('Market', `${month}-12`, index % 2 ? -99 : -101, 'Groceries'),
      row('Flex', `${month}-03`, -50, 'Transfers', { kind: 'repayment', internalTransfer: true }),
    ]),
    row('Cover', '2025-05-20', -120, 'Bills', { recurringId: 'cover' }),
    row('Cover', '2026-05-20', -120, 'Bills', { recurringId: 'cover' }),
    row('Market', '2026-05-25', 30, 'Groceries', { kind: 'refund' }),
  ],
  'all',
);
const series = recurringSeries(rows);
const today = parseDateParts('2026-06-20');

test('divides spending into recurring payments and the rest, without Flex repayments', () => {
  const buckets = commitmentMonths({ from: '2026-04-15', to: '2026-12-31' }, today);
  // A short period starts earlier, and nothing after today is charted.
  assert.deepEqual([buckets.length, buckets[0].key, buckets.at(-1)!.key], [6, '2026-01', '2026-06']);
  const data = commitmentsByMonth(rows, recurringIds(series), buckets, true);
  const may = data.find(({ ymKey }) => ymKey === '2026-05')!;
  assert.deepEqual(may.categories, { Fixed: 62000, Flexible: 7100 });
  for (const { categories, spendPence } of data) assert.equal(categories.Fixed + categories.Flexible, spendPence);
});

test('spreads yearly payments over the months and compares with usual income', () => {
  assert.deepEqual(summarizeCommitments(rows, series, today, true), {
    fixed: 510,
    spread: 10,
    usualIncome: 2000,
    usualFlexible: 99,
    usualLeft: 1400,
    flexRepaid: 50,
  });
  // Viewed alone, the account's repayments are spending, so they are not listed beside it.
  assert.equal(summarizeCommitments(rows, series, today, false).flexRepaid, 0);
});
