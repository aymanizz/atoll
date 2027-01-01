import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { comparePeriods } from '../src/period-comparison.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, category = 'Bills', fields: object = {}) =>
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
const sorted = (rows: Transaction[]) => accountTransactions(rows, 'all');

const rows = sorted([
  row('2025-01-01', 1000, 'Income'),
  row('2025-01-31', -100),
  row('2025-03-10', -50, 'Groceries'),
  row('2025-03-11', -400),
  row('2025-12-31', -7),
  row('2026-01-01', 1200, 'Income'),
  row('2026-01-31', -150),
  row('2026-02-01', 30),
  row('2026-03-10', -90, 'Groceries'),
  row('2026-03-10', -500, 'Savings', { moved: true }),
  row('2026-03-10', -5, 'Transfers', { flexLabel: true }),
]);
const today = new Date(2026, 2, 10);
const year = (number: number) => ({ from: `${number}-01-01`, to: `${number}-12-31` });
const pairs = (buckets: { key: string; current: number; previous: number | null }[]) =>
  buckets.map(({ key, current, previous }) => [key, current, previous]);

test('compares spending over the same dates in both years', () => {
  const result = comparePeriods(rows, year(2026), 'last-year', today, true, 'spending');
  assert.deepEqual(result.soFar, { from: '2026-01-01', to: '2026-03-10' });
  assert.deepEqual(result.baseline?.soFar, { from: '2025-01-01', to: '2025-03-10' });
  // The refund in February is taken off spending.
  assert.deepEqual([result.current, result.previous], [210, 150]);
  assert.deepEqual(result.drivers, [
    { name: 'Groceries', current: 90, previous: 50 },
    { name: 'Bills', current: 120, previous: 100 },
  ]);
  assert.deepEqual(pairs(result.buckets), [
    ['2026-01', 150, 100],
    ['2026-02', -30, 0],
    ['2026-03', 90, 50],
  ]);
  // The current year stops today. The earlier year continues to its end.
  assert.equal(result.running.current.length, 31 + 28 + 10);
  assert.equal(result.running.previous!.length, 365);
  assert.equal(result.running.previous!.at(-1), 557);
});

test('compares one category net of refunds, income by source, and money kept', () => {
  const bills = comparePeriods(rows, year(2026), 'last-year', today, true, 'spending', 'Bills');
  assert.deepEqual([bills.current, bills.previous], [120, 100]);

  const income = comparePeriods(rows, year(2026), 'last-year', today, true, 'income');
  assert.deepEqual([income.current, income.previous], [1200, 1000]);
  assert.deepEqual(income.drivers[0], { name: 'Income', current: 1200, previous: 1000 });

  const kept = comparePeriods(rows, year(2026), 'last-year', today, true, 'kept');
  assert.deepEqual([kept.current, kept.previous], [985, 850]);
  assert.deepEqual(kept.drivers, [
    { name: 'Income', current: 1200, previous: 1000 },
    { name: 'Spending', current: -210, previous: -150 },
    { name: 'Flex entries', current: -5, previous: 0 },
  ]);
});

test('compares full earlier years, including a leap day', () => {
  const leap = sorted([row('2023-01-01', -1), row('2024-02-29', -10), row('2024-12-31', -5)]);
  const result = comparePeriods(leap, year(2024), 'last-year', today, false, 'spending');
  assert.deepEqual([result.soFar?.to, result.current, result.previous], ['2024-12-31', 15, 1]);
});

test('starts at the first full month when the history begins partway through the earlier year', () => {
  const partial = sorted([
    row('2025-04-15', -999),
    row('2025-05-01', -10),
    row('2026-02-01', -50),
    row('2026-05-02', -20),
  ]);
  const result = comparePeriods(partial, year(2026), 'last-year', new Date(2026, 4, 3), false, 'spending');
  assert.deepEqual([result.range.from, result.current, result.previous], ['2026-05-01', 20, 10]);
  assert.equal(result.limit, 'history');
  assert.deepEqual(pairs(result.buckets), [['2026-05', 20, 10]]);
});

test('totals the whole period without a comparison when the history is too short', () => {
  const recent = sorted([row('2025-04-15', -1), row('2026-02-01', -5)]);
  for (const compareWith of ['last-year', 'none'] as const) {
    const result = comparePeriods(recent, year(2026), compareWith, today, false, 'spending');
    assert.deepEqual([result.range.from, result.current, result.previous], ['2026-01-01', 5, null]);
    assert.equal(result.limit, compareWith === 'none' ? null : 'history');
    assert.equal(result.running.previous, null);
    assert.deepEqual(result.drivers, [{ name: 'Bills', current: 5, previous: null }]);
  }
  const long = comparePeriods(rows, { from: '2025-01-01', to: '2026-03-10' }, 'last-year', today, true, 'spending');
  assert.deepEqual([long.limit, long.previous], ['longer-than-a-year', null]);
});

test('compares with the period before, by whole months or by the same number of days', () => {
  const march = comparePeriods(rows, { from: '2026-03-01', to: '2026-03-31' }, 'before', today, true, 'spending');
  assert.deepEqual([march.baseline?.from, march.baseline?.to], ['2026-02-01', '2026-02-28']);
  assert.deepEqual(march.baseline?.soFar, { from: '2026-02-01', to: '2026-02-10' });
  assert.deepEqual([march.current, march.previous], [90, -30]);
  // February is shorter, so its last days repeat its total.
  assert.equal(march.running.previous!.length, 31);

  // A longer month before is counted in full by the last day.
  const february = comparePeriods(rows, { from: '2026-02-01', to: '2026-02-28' }, 'before', today, true, 'spending');
  assert.deepEqual([february.current, february.previous], [-30, 150]);

  const days = comparePeriods(rows, { from: '2026-02-01', to: '2026-02-10' }, 'before', today, true, 'spending');
  assert.deepEqual(days.baseline?.soFar, { from: '2026-01-22', to: '2026-01-31' });
  assert.deepEqual(pairs(days.buckets), [
    ['2026-02-01', -30, 0],
    ['2026-02-02', 0, 0],
    ['2026-02-09', 0, 150],
  ]);
});

test('matches the end of February in leap years', () => {
  const leap = sorted([row('2024-01-01', -1), row('2024-02-29', -10), row('2025-02-28', -3)]);
  const result = comparePeriods(leap, { from: '2025-02-01', to: '2025-03-05' }, 'last-year', today, false, 'spending');
  assert.deepEqual([result.running.previous![26], result.running.previous![27]], [0, 10]);
});

test('has nothing so far in a period still to come', () => {
  const result = comparePeriods(rows, { from: '2026-04-01', to: '2026-04-30' }, 'before', today, true, 'spending');
  assert.deepEqual([result.soFar, result.current, result.buckets.length], [null, 0, 0]);
  // The period before stops today.
  assert.equal(result.running.previous!.length, 10);
});

test('divides split payments between their categories', () => {
  const split = [
    row('2026-01-01', 10, 'Income'),
    row('2026-03-02', -100, 'Groceries', { split: { Groceries: -7000, Shopping: -3000 } }),
  ];
  const compare = (category: string | null) =>
    comparePeriods(sorted(split), year(2026), 'none', today, true, 'spending', category);
  assert.equal(compare('Shopping').current, 30);
  assert.deepEqual(
    compare(null).drivers.map(({ name, current }) => [name, current]),
    [
      ['Groceries', 70],
      ['Shopping', 30],
    ],
  );
});

test('compares a year that starts partway through a month with the whole one before', () => {
  const old = sorted([row('2020-01-01', -1)]);
  // 2023/24 has a leap day, so the year before it is a day shorter.
  const result = comparePeriods(old, { from: '2023-04-06', to: '2024-04-05' }, 'before', today, false, 'spending');
  assert.deepEqual([result.baseline?.from, result.baseline?.to], ['2022-04-06', '2023-04-05']);
});
