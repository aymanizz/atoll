import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { merchantTotals, smallPurchases, weekdayAverages } from '../src/merchants.ts';

let nextId = 0;
const pay = (name: string, dateStr: string, pounds: number, fields: Partial<Transaction> = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: pounds > 0 ? 'purchase' : 'refund',
    dateStr,
    timeStr: '',
    name,
    desc: '',
    category: 'Shopping',
    type: 'Card payment',
    emoji: '',
    notes: '',
    amountPence: -Math.round(pounds * 100),
    ...fields,
  }) as Transaction;
const november = { from: '2026-11-01', to: '2026-11-30' };
const october = { from: '2026-10-01', to: '2026-10-31' };

test('joins a merchant by its name or its group, across the whole history', () => {
  const rows = accountTransactions(
    [
      pay('Market', '2026-11-02', 10, { merchantGroup: 'a' }),
      pay('Market', '2026-11-03', 20, { merchantGroup: 'b' }),
      pay('Market Online', '2026-11-04', 30, { merchantGroup: 'b' }),
      // Only an old payment links these two.
      pay('Corner', '2026-11-05', 5),
      pay('Corner Shop', '2026-11-06', 6, { merchantGroup: 'c' }),
      pay('Corner', '2026-01-05', 5, { merchantGroup: 'c' }),
      pay('Other', '2026-11-07', 1),
    ],
    'all',
  );
  assert.deepEqual(
    merchantTotals(rows, november, null, false).map(({ name, total, visits }) => [name, total, visits]),
    [
      ['Market Online', 60, 3],
      ['Corner Shop', 11, 2],
      ['Other', 1, 1],
    ],
  );
});

test('takes money that came back off the total without counting a visit', () => {
  const person = { kind: 'movement', type: 'Bank transfer' } as const;
  const rows = accountTransactions(
    [
      pay('Cafe', '2026-11-02', 30, { category: 'Eating out' }),
      pay('Cafe', '2026-11-03', 10, { category: 'Eating out' }),
      // A refund, and a share of the bill that a friend paid back.
      pay('Cafe', '2026-11-04', -4, { category: 'Eating out' }),
      pay('Cafe', '2026-11-05', -15, { category: 'Eating out', kind: 'movement', type: 'Monzo payment' }),
      pay('Cafe', '2026-10-05', 8, { category: 'Eating out' }),
      pay('Sam', '2026-11-06', 100, person),
      pay('Employer', '2026-11-06', -2000, { ...person, category: 'Income' }),
    ],
    'all',
  );
  const [cafe, ...others] = merchantTotals(rows, november, october, false);
  assert.deepEqual(others, []);
  assert.deepEqual([cafe.total, cafe.visits, cafe.average, cafe.previous], [21, 2, 20, 8]);
});

test('averages each day of the week over the days in the period', () => {
  const gym = pay('Gym', '2026-11-02', 50);
  const rows = accountTransactions(
    [pay('Cafe', '2026-11-02', 10), pay('Cafe', '2026-11-09', 20), pay('Cafe', '2026-11-07', 8), gym],
    'all',
  );
  // November 2026 has five Mondays and four Saturdays.
  assert.deepEqual(weekdayAverages(rows, new Set([gym.id]), november), [6, 0, 0, 0, 0, 2, 0]);
});

test('adds up small purchases', () => {
  const fare = pay('Bus', '2026-11-02', 1.75);
  const rows = accountTransactions(
    [fare, pay('Bus', '2026-11-03', 1.75), pay('Coffee', '2026-11-03', 4.99), pay('Lunch', '2026-11-03', 5)],
    'all',
  );
  const small = smallPurchases(rows, new Set(), november);
  assert.deepEqual([small.count, small.total], [3, 8.49]);
  assert.deepEqual(
    small.merchants.map(({ name, count }) => [name, count]),
    [
      ['Bus', 2],
      ['Coffee', 1],
    ],
  );
  assert.equal(smallPurchases(rows, new Set([fare.id]), november).count, 2);
});
