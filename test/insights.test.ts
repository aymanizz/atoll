import assert from 'node:assert/strict';
import test from 'node:test';
import type { Settings } from '../shared/settings.ts';
import type { Transaction } from '../shared/snapshot.ts';
import type { BudgetProgress } from '../src/budgets.ts';
import { accountTransactions, parseDateParts } from '../src/dashboard-data.ts';
import { dismissInsights, findInsights } from '../src/insights.ts';
import { subscriptionChanges } from '../src/subscription-changes.ts';
import { recurringSeries } from '../src/subscriptions.ts';

let nextId = 0;
const pay = (name: string, dateStr: string, pounds: number, timeStr = '', fields: Partial<Transaction> = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: 'purchase',
    dateStr,
    timeStr,
    name,
    desc: '',
    category: 'Shopping',
    type: 'Card payment',
    emoji: '',
    notes: '',
    amountPence: -Math.round(pounds * 100),
    ...fields,
  }) as Transaction;
const start = pay('Start', '2025-01-01', 1);

function insights(
  payments: Transaction[],
  options: { today?: string; holds?: Settings['holds']; dismissed?: string[]; budgets?: object[] } = {},
) {
  const today = parseDateParts(options.today ?? '2026-12-20');
  const rows = accountTransactions([start, ...payments], 'all');
  const series = recurringSeries(rows, {}, undefined, options.holds);
  return findInsights({
    rows,
    subscriptions: series.filter(({ ended }) => !ended),
    changes: subscriptionChanges(series, parseDateParts('2025-12-20'), parseDateParts('2025-01-01')),
    budgets: (options.budgets ?? []) as BudgetProgress[],
    dismissed: Object.fromEntries((options.dismissed ?? []).map(id => [id, '2026-12-01'])),
    today,
  });
}
const kinds = (...args: Parameters<typeof insights>) => insights(...args).map(({ kind, name }) => [kind, name]);

test('notices the same payment twice in a day', () => {
  assert.deepEqual(kinds([pay('Cinema', '2026-12-10', 23, '19:04:00'), pay('Cinema', '2026-12-10', 23, '19:05:00')]), [
    ['double', 'Cinema'],
  ]);
  // Just after midnight still counts.
  assert.equal(
    kinds([pay('Cinema', '2026-12-10', 23, '23:59:00'), pay('Cinema', '2026-12-11', 23, '00:01:00')]).length,
    1,
  );
});

test('does not mistake ordinary payments for double charges', () => {
  const quiet = (...payments: Transaction[]) => assert.deepEqual(kinds(payments), []);
  // Two bus fares, two baskets seconds apart, and the same takeaway days apart.
  quiet(pay('Bus', '2026-12-10', 1.75, '09:00:00'), pay('Bus', '2026-12-10', 1.75, '17:00:00'));
  quiet(pay('Market', '2026-12-10', 12.4, '12:00:00'), pay('Market', '2026-12-10', 6.15, '12:00:28'));
  quiet(pay('Takeaway', '2026-12-08', 18, '19:00:00'), pay('Takeaway', '2026-12-10', 18, '19:00:00'));
  // It happened there before, it was refunded, or it was from another account.
  quiet(
    pay('Parking', '2026-10-10', 6, '09:00:00'),
    pay('Parking', '2026-10-10', 6, '17:00:00'),
    pay('Parking', '2026-12-10', 6, '09:00:00'),
    pay('Parking', '2026-12-10', 6, '17:00:00'),
  );
  quiet(
    pay('Shop', '2026-12-10', 9, '09:00:00'),
    pay('Shop', '2026-12-10', 9, '09:01:00'),
    pay('Shop', '2026-12-12', -9, '09:01:00', { kind: 'refund' }),
  );
  quiet(pay('Shop', '2026-12-10', 9, '09:00:00'), pay('Shop', '2026-12-10', 9, '09:01:00', { accountId: 'joint' }));
  // Money sent to a person.
  const person = { kind: 'movement', type: 'Bank transfer' } as const;
  quiet(pay('Sam', '2026-12-10', 50, '09:00:00', person), pay('Sam', '2026-12-10', 50, '09:01:00', person));
});

test('notices an unusually large payment only with enough to compare', () => {
  const visits = ['01', '04', '09', '13', '21'].map((day, index) => pay('Market', `2026-11-${day}`, 18 + index));
  assert.deepEqual(kinds([...visits, pay('Market', '2026-12-10', 80)]), [['large', 'Market']]);
  assert.deepEqual(kinds([...visits, pay('Market', '2026-12-10', 55)]), []);
  assert.deepEqual(kinds([...visits.slice(1), pay('Market', '2026-12-10', 80)]), []);
  // Three times very little is still little.
  const coffees = ['01', '04', '09', '13', '21'].map((day, index) => pay('Coffee', `2026-11-${day}`, 3 + index / 10));
  assert.deepEqual(kinds([...coffees, pay('Coffee', '2026-12-10', 14)]), []);
});

test('notices late, new and changed recurring payments', () => {
  const monthly = (name: string, months: string[], pounds: number[], day = '05') =>
    months.map((month, index) => pay(name, `2026-${month}-${day}`, pounds[index], '', { category: 'Entertainment' }));
  const music = monthly('Music', ['08', '09', '10', '11', '12'], [10, 10, 10, 10, 12]);
  assert.deepEqual(kinds(music), [['price', 'Music']]);
  const changed = insights(music)[0];
  assert.deepEqual(changed.kind === 'price' && [changed.from, changed.to, changed.yearly], [10, 12, 24]);
  assert.deepEqual(kinds(monthly('Films', ['11', '12'], [8, 8])), [['started', 'Films']]);

  const energy = monthly('Energy', ['07', '08', '09', '10', '11'], [50, 51, 52, 53, 54], '10');
  assert.deepEqual(kinds(energy), [['late', 'Energy']]);
  assert.deepEqual(kinds(energy, { today: '2026-12-12' }), []);
  assert.deepEqual(kinds(energy, { today: '2026-12-26' }), []);

  // Something else was paid since, so the data is up to date.
  const skipped = [...energy, pay('Bakery', '2026-12-28', 3)];
  assert.deepEqual(kinds(skipped, { today: '2026-12-28' }), [['missed', 'Energy']]);
  const paused = { [energy[4].id]: { kind: 'paused' as const } };
  assert.deepEqual(kinds(skipped, { today: '2026-12-28', holds: paused }), []);
  const cancelled = { [energy[3].id]: { kind: 'cancelled' as const } };
  assert.deepEqual(kinds(energy, { today: '2026-12-12', holds: cancelled }), [['charged', 'Energy']]);
});

test('lists five at most, puts budgets first and leaves out what was dismissed', () => {
  const budget = {
    key: 'a',
    name: 'Eating out',
    from: '2026-12-01',
    status: 'over',
    left: -5,
    limit: 100,
  };
  const doubles = Array.from({ length: 6 }, (_, index) => [
    pay(`Shop ${index}`, `2026-12-1${index}`, 20),
    pay(`Shop ${index}`, `2026-12-1${index}`, 20),
  ]).flat();
  const found = insights(doubles, { budgets: [budget, { ...budget, key: 'b', name: 'Bills', status: 'within' }] });
  assert.deepEqual(
    found.map(({ name }) => name),
    ['Eating out', 'Shop 5', 'Shop 4', 'Shop 3', 'Shop 2'],
  );
  const dismissed = [found[0].id, found[1].id];
  assert.deepEqual(
    insights(doubles, { budgets: [budget], dismissed }).map(({ name }) => name),
    ['Shop 4', 'Shop 3', 'Shop 2', 'Shop 1', 'Shop 0'],
  );
});

test('forgets dismissals after a yearly budget is over', () => {
  const today = parseDateParts('2026-12-20');
  assert.deepEqual(dismissInsights({ old: '2025-11-01', recent: '2026-01-02' }, ['new', 'other'], today), {
    recent: '2026-01-02',
    new: '2026-12-20',
    other: '2026-12-20',
  });
});

test('opens what counts towards a budget, and warns about a yearly one once a year', () => {
  const budget = {
    key: 'a',
    name: 'Eating out',
    period: 'month',
    from: '2026-12-01',
    status: 'over',
  };
  const find = (changes: object) =>
    insights([], { budgets: [{ ...budget, ...changes }] }).map(({ id, filters }) => [id, filters])[0];
  assert.deepEqual(find({}), ['budget:a:2026-12:over', { month: '2026-12', budget: 'a' }]);
  assert.deepEqual(find({ period: 'year', from: '2026-04-06' }), [
    'budget:a:2026:over',
    { period: 'this-year', budget: 'a' },
  ]);
});
