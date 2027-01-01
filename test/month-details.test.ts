import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { monthDetails, monthKeys } from '../src/month-details.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, category = 'Shopping', fields: object = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: 'movement',
    dateStr,
    timeStr: '',
    name: category,
    desc: '',
    category,
    type: 'Card payment',
    emoji: '',
    notes: '',
    amountPence: pounds * 100,
    ...fields,
  }) as Transaction & { moved?: boolean };

const rows = accountTransactions(
  [
    row('2025-12-20', -999),
    row('2026-01-05', -100),
    row('2026-01-25', -100),
    row('2026-02-05', -200),
    row('2026-02-06', -30, 'Transport'),
    row('2026-03-05', -300),
    row('2026-03-06', -20, 'Transport'),
    row('2026-04-02', 1000, 'Income'),
    row('2026-04-03', -250, 'Shopping', { name: 'Shop' }),
    row('2026-04-04', -50, 'Shopping', { name: 'Shop' }),
    row('2026-04-05', 40, 'Shopping', { name: 'Shop' }),
    row('2026-04-06', -500, 'Savings', { moved: true }),
  ],
  'all',
);

test('compares a month in progress with the same days of earlier months', () => {
  const month = monthDetails(rows, '2026-04', new Date(2026, 3, 10), false);
  assert.deepEqual([month.income, month.spend, month.net, month.moved], [1000, 260, 740, 500]);
  assert.equal(month.throughDay, 10);
  assert.deepEqual(month.usual, { income: 0, spend: 230, net: -230 });
  // Refunds are taken off the category. Usual categories without spending are kept.
  assert.deepEqual(month.categories, [
    { name: 'Shopping', amount: 260, usual: 200 },
    { name: 'Transport', amount: 0, usual: 20 },
  ]);
  assert.deepEqual(month.merchants, [{ name: 'Shop', amount: 260, count: 2 }]);
  assert.deepEqual(
    month.payments.map(({ amount }) => amount),
    [-250, -50],
  );
});

test('compares a finished month with full months and only those before it', () => {
  const april = monthDetails(rows, '2026-04', new Date(2026, 4, 3), false);
  assert.equal(april.throughDay, null);
  assert.equal(april.usual!.spend, 230);
  assert.equal(monthDetails(rows, '2026-04', new Date(2026, 3, 30), false).throughDay, null);

  const march = monthDetails(rows, '2026-03', new Date(2026, 4, 3), false);
  assert.equal(march.usual, null);
  assert.equal(march.categories[0].usual, null);
});

test('lists every month up to the current one, including months without transactions', () => {
  assert.deepEqual(monthKeys(rows, '2026-05'), ['2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12']);
  assert.deepEqual(monthKeys([], '2026-05'), ['2026-05']);
});

test('does not list money coming in as negative spending, but does list refunds', () => {
  const credits = accountTransactions(
    [
      row('2026-04-02', 1000, 'Income'),
      row('2026-04-02', 300, 'Transfers', { type: 'Bank transfer' }),
      row('2026-04-03', 25),
    ],
    'all',
  );
  const { categories, income, spend } = monthDetails(credits, '2026-04', new Date(2026, 4, 3), false);
  assert.deepEqual([income, spend], [1300, -25]);
  assert.deepEqual(categories, [{ name: 'Shopping', amount: -25, usual: null }]);
});
