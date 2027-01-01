import assert from 'node:assert/strict';
import test from 'node:test';
import { noSettings, type WidgetRule } from '../shared/settings.ts';
import type { Account, Transaction } from '../shared/snapshot.ts';
import { demoTransactions } from '../worker/demo.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { deriveAll } from '../src/derive.ts';
import { monthDetails } from '../src/month-details.ts';
import {
  newWidget,
  widgetBars,
  widgetFigure,
  widgetLines,
  widgetTitle,
  widgetTransactions,
  type WidgetSource,
} from '../src/widgets.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, category: string, fields: object = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: 'purchase',
    dateStr,
    timeStr: '',
    name: category,
    desc: '',
    category,
    type: 'Card payment',
    emoji: '',
    notes: '',
    amountPence: Math.round(pounds * 100),
    ...fields,
  }) as Transaction & { moved?: boolean };

const account = (id: string, label: string) => ({ id, label }) as Account;
const accounts = [account('personal', 'Personal'), account('joint', 'Joint')];

const rows = [
  row('2025-02-20', 1000, 'Income', { name: 'Employer' }),
  row('2025-03-05', -40, 'Groceries', { name: 'Corner Shop' }),
  row('2025-03-25', -90, 'Groceries', { name: 'Corner Shop' }),
  row('2026-02-10', -30, 'Groceries', { name: 'Corner Shop' }),
  row('2026-02-20', 1200, 'Income', { name: 'Employer' }),
  row('2026-03-02', -50, 'Groceries', { name: 'Corner Shop', merchantGroup: 'shop' }),
  row('2026-03-03', 10, 'Groceries', { name: 'Corner Shop', merchantGroup: 'shop' }),
  row('2026-03-04', -20, 'Bills', { name: 'Corner Shop Online', merchantGroup: 'shop' }),
  row('2026-03-05', -60, 'Groceries', { name: 'Big Shop', split: { Groceries: -4500, Gifts: -1500 } }),
  row('2026-03-06', -500, 'Savings', { name: 'Saver', moved: true }),
  row('2026-03-07', -25, 'Groceries', { name: 'Market', id: 'joint:1', accountId: 'joint' }),
  row('2026-03-08', -200, 'Transfers', { internalTransfer: true }),
];

const source: WidgetSource = {
  everyRow: accountTransactions(rows, 'all'),
  accounts,
  shown: ['personal', 'joint'],
  categoryNames: {},
  today: new Date(2026, 2, 10),
  yearStart: '01-01',
};
const widget = (fields: Partial<WidgetRule>): WidgetRule => ({ ...newWidget, ...fields });
const groceries: Partial<WidgetRule> = { covers: 'only', categories: ['Groceries'] };
const total = (fields: Partial<WidgetRule>, from = source) => widgetFigure(widget(fields), from).total;
const lines = (fields: Partial<WidgetRule>, by: 'categories' | 'merchants') =>
  widgetLines(widget(fields), source, by).map(({ name, value }) => [name, value]);

test('adds up spending less refunds, and leaves out money that only moved', () => {
  assert.equal(total({}), 145);
  assert.equal(total({ measure: 'kept', period: 'last-month' }), 1170);
  assert.equal(total({ measure: 'income', period: 'last-month' }), 1200);
});

test('counts only the chosen categories, with the share of a split payment', () => {
  assert.equal(total(groceries), 110);
  assert.equal(total({ covers: 'except', categories: ['Groceries'] }), 35);
});

test('finds a merchant under each of its names', () => {
  assert.equal(total({ merchants: ['Corner Shop'] }), 60);
  assert.equal(total({ ...groceries, merchants: ['Corner Shop'] }), 40);
});

test('counts payments but not refunds', () => {
  assert.equal(total({ measure: 'count' }), 4);
  assert.equal(total({ ...groceries, measure: 'count' }), 3);
  assert.deepEqual(lines({ measure: 'count' }, 'categories'), [
    ['Groceries', 3],
    ['Gifts', 1],
    ['Bills', 1],
  ]);
});

test('follows the account filter unless it has accounts of its own', () => {
  const joint = { ...source, shown: ['joint'] };
  assert.equal(total({}, joint), 25);
  assert.equal(total({ accounts: ['personal'] }, joint), 320);
  // An excluded account does not count.
  assert.equal(total({ accounts: ['joint', 'closed'] }), 25);
  assert.equal(total({ accounts: ['closed'] }), 0);
});

test('compares the same part of an earlier period, when the history reaches it', () => {
  const figure = (fields: Partial<WidgetRule>) => widgetFigure(widget({ ...groceries, ...fields }), source);
  assert.deepEqual(figure({ compareWith: 'last-year' }), { total: 110, previous: 40, partial: true });
  assert.deepEqual(figure({ compareWith: 'before' }), { total: 110, previous: 30, partial: true });
  assert.deepEqual(figure({ period: 'last-month', compareWith: 'before' }), { total: 30, previous: 0, partial: false });
  assert.equal(figure({ period: 'this-year', compareWith: 'last-year' }).previous, null);
});

test('charts each month so far, including empty ones', () => {
  const bars = widgetBars(widget({ ...groceries, period: 'this-year' }), source);
  assert.deepEqual(
    bars.map(({ key, value }) => [key, value]),
    [
      ['2026-01', 0],
      ['2026-02', 30],
      ['2026-03', 110],
    ],
  );
  assert.deepEqual(widgetBars(widget({ period: 'all' }), { ...source, everyRow: [] }).length, 1);
});

test('lists totals by category and by merchant', () => {
  assert.deepEqual(lines({}, 'categories'), [
    ['Groceries', 110],
    ['Bills', 20],
    ['Gifts', 15],
  ]);
  assert.deepEqual(lines({ measure: 'income', period: 'last-month' }, 'merchants'), [['Employer', 1200]]);
  assert.deepEqual(lines({}, 'merchants'), [
    ['Big Shop', 60],
    ['Corner Shop Online', 60],
    ['Market', 25],
  ]);
});

test('opens the transactions that make up the figure', () => {
  for (const fields of [{}, groceries, { ...groceries, merchants: ['Big Shop'] }, { accounts: ['joint'] }]) {
    const counted = widgetTransactions(widget(fields), source);
    assert.equal(
      counted.reduce((sum, { amountPence }) => sum - amountPence, 0),
      Math.round(total(fields) * 100),
    );
  }
  assert.equal(widgetTransactions(widget({ measure: 'count' }), source).length, 4);
});

test('describes what it counts until it has a name', () => {
  const title = (fields: Partial<WidgetRule>) => widgetTitle(widget(fields), { 'Category 0000abcd1234': 'Hobbies' });
  assert.equal(title({}), 'Spending');
  assert.equal(title({ covers: 'only', categories: ['Category 0000abcd1234'] }), 'Hobbies');
  assert.equal(title({ measure: 'count', merchants: ['Corner Shop'] }), 'Payments, Corner Shop');
  assert.equal(title({ name: 'Food', ...groceries }), 'Food');
});

test('agrees with the Month page for every category and account in the demo', () => {
  const today = new Date(2026, 7, 20);
  const { accounts, transactions } = demoTransactions(today);
  const { rows: everyRow } = deriveAll(accounts, transactions, noSettings.settings);
  for (const shown of [accounts.map(({ id }) => id), ['personal'], ['joint']]) {
    const inView = everyRow.filter(({ accountId }) => shown.includes(accountId));
    const month = monthDetails(inView, '2026-08', today, shown.length > 1);
    const demo = { ...source, everyRow, accounts, shown, today };
    assert.ok(month.categories.length > 2);
    for (const { name, amount } of month.categories) {
      assert.equal(total({ covers: 'only', categories: [name] }, demo), amount, name);
    }
    assert.equal(total({}, demo), month.spend);
    assert.equal(total({ measure: 'income' }, demo), month.income);
  }
});
