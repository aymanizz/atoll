import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import {
  spendingCategories,
  budgetGroups,
  budgetProgress,
  budgetsInView,
  budgetTransactions,
  keepCarried,
  readBudgets,
  roughly,
  leaveOut,
  usualSpending,
  type Budgets,
} from '../src/budgets.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { recurringSeries } from '../src/subscriptions.ts';
import { readableTransactions } from '../src/readable-transactions.ts';

let nextId = 0;
const row = (
  dateStr: string,
  pounds: number,
  category = 'Groceries',
  fields: Partial<Transaction> = {},
): Transaction => ({
  id: `personal:${nextId++}`,
  accountId: 'personal',
  kind: 'purchase',
  dateStr,
  timeStr: '',
  name: 'Shop',
  desc: '',
  category,
  type: 'Card payment',
  emoji: '',
  notes: '',
  amountPence: Math.round(pounds * 100),
  ...fields,
});
/** A budget for each category, in pence. */
const each = (amounts: Record<string, number>): Budgets =>
  Object.fromEntries(
    Object.entries(amounts).map(([category, amountPence]) => [
      `for ${category}`,
      { name: '', amountPence, covers: 'only', categories: [category] },
    ]),
  );
const custom = 'Category 0000AbCdEfGh1234';
const history = ['01', '02', '03', '04', '05'].map(month => row(`2026-${month}-10`, -310));
const today = new Date(2026, 5, 21);
const progress = (rows: Transaction[], budgets: Budgets, names = {}, yearStart = '01-01') =>
  budgetProgress(
    budgets,
    names,
    {
      rows: accountTransactions(readableTransactions(rows, names), 'all'),
      subscriptions: [],
      paySources: [],
      combined: false,
      today,
    },
    yearStart,
  );

test('says what is left, how much a day, and whether the month is heading over', () => {
  const rows = [...history, row('2026-06-02', -220), row('2026-06-03', 20)];
  const [within] = progress(rows, each({ Groceries: 40000 }));
  assert.deepEqual(
    [within.spent, within.left, within.perDay, within.status],
    // Ten days are left, with today.
    [200, 200, 20, 'within'],
  );
  assert.equal(Math.round(within.expected!), 293);
  assert.equal(progress(rows, each({ Groceries: 25000 }))[0].status, 'heading over');
  assert.equal(progress(rows, each({ Groceries: 19000 }))[0].status, 'over');
  assert.equal(progress(rows, each({ Groceries: 19000 }))[0].left, -10);
  // An estimate just above the limit is not a warning.
  assert.equal(progress(rows, each({ Groceries: 28500 }))[0].status, 'within');
});

test('works without enough history and for a category with no spending', () => {
  const [budget] = progress([row('2026-06-02', -50)], each({ Groceries: 10000 }));
  assert.deepEqual([budget.expected, budget.status], [null, 'within']);
  assert.equal(progress([], each({ Travel: 10000 }))[0].left, 100);
});

test('counts only the share of a split payment', () => {
  const split = row('2026-06-02', -100, 'Groceries', { split: { Groceries: -7000, Household: -3000 } });
  assert.deepEqual(
    progress([split], each({ Groceries: 10000, Household: 10000 })).map(({ spent }) => spent),
    [70, 30],
  );
});

test('stays with a category when it is renamed', () => {
  const rows = [row('2026-06-02', -40, custom), row('2026-06-03', -10, 'Hobbies')];
  assert.deepEqual(
    progress(rows, each({ [custom]: 6000 }), { [custom]: 'Crafts' }).map(({ name, spent }) => [name, spent]),
    [['Crafts', 40]],
  );
  // Two given the same name are one category.
  assert.deepEqual(
    progress(rows, each({ [custom]: 6000, Hobbies: 1000 }), { [custom]: 'Hobbies' }).map(budget => [
      budget.name,
      budget.limit,
      budget.spent,
    ]),
    [
      ['Hobbies', 60, 50],
      ['Hobbies', 10, 50],
    ],
  );
  assert.deepEqual(spendingCategories([...rows, row('2026-06-04', 5, 'Income')], { [custom]: 'Crafts' }), [
    { key: custom, name: 'Crafts' },
    { key: 'Hobbies', name: 'Hobbies' },
  ]);
});

test('suggests the usual month', () => {
  const rows = accountTransactions(history, 'all');
  assert.equal(usualSpending(rows, 'Groceries', today, false), 310);
  assert.equal(usualSpending(rows.slice(0, 2), 'Groceries', today, false), null);
});

const together = (covers: 'only' | 'except', categories: string[], amountPence = 10000, name = '') => ({
  one: { name, amountPence, covers, categories },
});

test('covers several categories, or everything except some', () => {
  const rows = [
    row('2026-06-02', -30, 'Groceries'),
    row('2026-06-03', -20, 'Eating out'),
    row('2026-06-04', -500, 'Bills'),
    // Split between one that counts and one that does not.
    row('2026-06-05', -100, 'Groceries', { split: { Groceries: -7000, Bills: -3000 } }),
    row('2026-06-06', 5, 'Eating out'),
    // Money coming in, and between accounts, is not spending.
    row('2026-06-07', 2000, 'Income'),
    row('2026-06-08', 50, 'Transfers', { kind: 'movement' }),
  ];
  const [only] = progress(rows, together('only', ['Groceries', 'Eating out']));
  assert.deepEqual([only.name, only.spent, only.left, only.status], ['Eating out and Groceries', 115, -15, 'over']);
  const [except] = progress(rows, together('except', ['Bills'], 20000, 'Fun'));
  assert.deepEqual([except.name, except.spent, except.left], ['Fun', 115, 85]);
  const [all] = progress(rows, together('except', []));
  assert.deepEqual([all.name, all.spent], ['All spending', 645]);

  const counted = budgetTransactions(accountTransactions(rows, 'all'), except.covers, false);
  assert.deepEqual(
    counted.map(({ amount }) => amount),
    [5, -70, -20, -30],
  );
});

test('estimates a budget from the categories it covers', () => {
  const rows = [...history, ...history.map(({ dateStr }) => row(dateStr, -100, 'Bills')), row('2026-06-02', -220)];
  const [except] = progress(rows, together('except', ['Bills'], 25000));
  const [single] = progress(rows, each({ Groceries: 25000 }));
  assert.equal(except.expected, single.expected);
  assert.equal(except.status, 'heading over');
  assert.equal(usualSpending(accountTransactions(rows, 'all'), { covers: 'except', names: [] }, today, false), 410);
});

test('keeps a budget with its categories when they are renamed', () => {
  const rows = [row('2026-06-02', -40, custom), row('2026-06-03', -10, 'Hobbies')];
  const [budget] = progress(rows, together('only', [custom, 'Hobbies']), { [custom]: 'Crafts' });
  assert.deepEqual([budget.name, budget.spent], ['Crafts and Hobbies', 50]);
});

test('runs a yearly budget from January to December', () => {
  const rows = [row('2025-12-30', -999), ...history, row('2026-06-02', -220)];
  const budgets: Budgets = {
    ...each({ Groceries: 400000 }),
    year: { ...together('only', ['Groceries'], 400000).one, period: 'year' },
  };
  const [month, year] = progress(rows, budgets);
  assert.deepEqual([month.period, month.spent], ['month', 220]);
  assert.deepEqual([year.period, year.spent, year.left], ['year', 1770, 2230]);
  // From 21 June, with today.
  assert.equal(year.daysLeft, 194);
  assert.deepEqual(
    [month, year].map(({ elapsed }) => elapsed.toFixed(6)),
    [21 / 30, 172 / 365].map(share => share.toFixed(6)),
  );
  assert.equal(year.perDay, 2230 / 194);
  // The rest of June, then six usual months.
  assert.ok(Math.abs(year.expected! - (1770 + (310 * 9) / 30 + 6 * 310)) < 0.1);
  assert.equal(year.status, 'within');
  assert.equal(progress(rows, { year: { ...budgets.year, amountPence: 300000 } })[0].status, 'heading over');
});

test('suggests a year from the average month, which counts occasional spending', () => {
  const rows = accountTransactions([...history, row('2026-03-01', -600, 'Holidays')], 'all');
  assert.equal(usualSpending(rows, 'Holidays', today, false), 0);
  // The first month of the history is left out, so £600 over four months.
  assert.equal(Math.round(usualSpending(rows, 'Holidays', today, false, 'year')!), 1800);
});

test('leaves a transaction out of one budget only', () => {
  const [gift, food] = [row('2026-06-02', -80), row('2026-06-03', -20)];
  const old = row('2026-05-02', -500);
  const budgets = { ...each({ Groceries: 10000 }), ...together('except', [], 50000) };
  let changed = leaveOut(budgets, 'for Groceries', gift.id, true);
  changed = leaveOut(changed, 'for Groceries', old.id, true);
  const [groceries, all] = progress([gift, food, old], changed);
  // One from another month is not counted as left out of this one.
  assert.deepEqual([groceries.spent, groceries.left, groceries.leftOutCount], [20, 80, 1]);
  assert.deepEqual([all.spent, all.leftOutCount], [100, 0]);
  changed = leaveOut(changed, 'for Groceries', gift.id, false);
  assert.deepEqual(changed['for Groceries'].leftOut, [old.id]);
  // Nothing is stored once every transaction counts again.
  assert.deepEqual(leaveOut(changed, 'for Groceries', old.id, false), budgets);
});

test('leaves a transaction out of the estimate too', () => {
  const large = row('2026-05-12', -3000);
  const budgets = each({ Groceries: 40000 });
  const without = progress([...history, row('2026-06-02', -100)], budgets)[0].expected;
  const rows = [...history, large, row('2026-06-02', -100)];
  assert.equal(progress(rows, leaveOut(budgets, 'for Groceries', large.id, true))[0].expected, without);
});

test('groups budgets by period, with those in trouble first', () => {
  const rows = [...history, row('2026-06-02', -220), row('2026-06-03', -30, 'Travel')];
  const budgets: Budgets = {
    ...each({ Travel: 100000, Groceries: 60000 }),
    heading: { name: 'Heading', amountPence: 25000, covers: 'only', categories: ['Groceries'] },
    over: { name: 'Over', amountPence: 19000, covers: 'only', categories: ['Groceries'] },
    year: { name: 'Year', amountPence: 900000, covers: 'only', categories: ['Groceries'], period: 'year' },
  };
  const groups = budgetGroups(progress(rows, budgets));
  assert.deepEqual(
    groups.map(group => [group.period, group.budgets.map(({ name }) => name)]),
    [
      ['month', ['Over', 'Heading', 'Groceries', 'Travel']],
      ['year', ['Year']],
    ],
  );
  assert.deepEqual(budgetGroups([]), []);
});

test('runs a yearly budget from the date the year starts', () => {
  const rows = [...history, row('2026-04-05', -40), row('2026-04-06', -60)];
  const budgets: Budgets = { year: { ...together('only', ['Groceries'], 400000).one, period: 'year' } };
  const [year] = progress(rows, budgets, {}, '04-06');
  // The payments on 10 April and 10 May, and the one on 6 April.
  assert.deepEqual([year.from, year.spent], ['2026-04-06', 680]);
  // From 21 June to 5 April, with today.
  assert.equal(year.daysLeft, 289);
});

const carrying = (amountPence: number, from: string, pence = 0, period?: 'year'): Budgets => ({
  food: {
    name: '',
    amountPence,
    covers: 'only',
    categories: ['Groceries'],
    carry: { from, pence },
    ...(period && { period }),
  },
});

test('carries over what was not spent, but not what went over', () => {
  // £310 was spent in each month before.
  const [saved] = progress([...history, row('2026-06-02', -100)], carrying(35000, '2026-04-01'));
  assert.deepEqual([saved.carried, saved.limit, saved.left], [80, 430, 330]);
  // Turned on this month, so earlier ones do not count.
  assert.equal(progress(history, carrying(35000, '2026-06-01'))[0].carried, 0);
  assert.equal(progress(history, carrying(30000, '2026-01-01'))[0].carried, 0);
  // Going over uses up what was carried.
  const over = [...history, row('2026-05-20', -60)];
  assert.equal(progress(over, carrying(35000, '2026-04-01'))[0].carried, 20);
  assert.equal(progress(over, carrying(35000, '2026-04-01', 1000))[0].carried, 30);
  // A transaction left out of the budget was not spent from it.
  const budgets = leaveOut(carrying(35000, '2026-04-01'), 'food', over.at(-1)!.id, true);
  assert.equal(progress(over, budgets)[0].carried, 80);
});

test('carries a year over from the date that years start', () => {
  const budgets = carrying(200000, '2025-04-06', 0, 'year');
  const [year] = progress([row('2025-05-01', -1500), row('2026-05-01', -100)], budgets, {}, '04-06');
  assert.deepEqual([year.carried, year.left], [500, 2400]);
});

test('keeps what was carried when the budget changes', () => {
  const before = carrying(35000, '2026-04-01');
  const rows = accountTransactions(history, 'all');
  const change = (after: Budgets) => keepCarried(before, after, {}, { rows, combined: false, today }, '01-01').food;
  // £40 was left in each of two months, whatever the new amount.
  assert.deepEqual(change(carrying(90000, '2026-04-01')).carry, { from: '2026-06-01', pence: 8000 });
  assert.deepEqual(change({ food: { ...before.food, name: 'Food' } }).carry, before.food.carry);
  const { carry: _, ...without } = before.food;
  assert.equal(change({ food: { ...without, amountPence: 90000 } }).carry, undefined);
  assert.equal(readBudgets({ food: without }, {})[0].carry, null);
});

test('suggests saving what is left only in the last days, unless it carries over or is still needed', () => {
  const on = (day: number, rows: Transaction[], budgets: Budgets) =>
    budgetProgress(
      budgets,
      {},
      {
        rows: accountTransactions(rows, 'all'),
        subscriptions: [],
        paySources: [],
        combined: false,
        today: new Date(2026, 5, day),
      },
      '01-01',
    )[0].endsWithSpare;
  const budgets = each({ Groceries: 40000 });
  assert.deepEqual(
    [27, 28, 30].map(day => on(day, history, budgets)),
    [false, true, true],
  );
  assert.equal(on(30, history, carrying(40000, '2026-06-01')), false);
  assert.equal(on(30, [...history, row('2026-06-02', -397)], budgets), false);
  // About £20 more is expected in two days, which leaves too little.
  assert.equal(on(28, [...history, row('2026-06-02', -376)], budgets), false);
});

test('rounds daily amounts down', () => {
  assert.deepEqual([0.9, 12.7, 20, 38.99, 101, -4].map(roughly), [0, 12, 20, 35, 100, 0]);
});

const inUse = [
  { id: 'personal', label: 'Personal' },
  { id: 'joint', label: 'Joint' },
  { id: 'flex', label: 'Flex' },
];
const food = { name: '', amountPence: 40000, covers: 'only' as const, categories: ['Groceries'] };
const jointRow = (dateStr: string, pounds: number, category?: string, fields: Partial<Transaction> = {}) =>
  row(dateStr, pounds, category, { accountId: 'joint', ...fields });
const household = (rows: Transaction[], budgets: Budgets, on = today) => {
  const all = accountTransactions(rows, 'all');
  const source = { rows: all, subscriptions: recurringSeries(all), paySources: [], combined: true, today: on };
  return budgetProgress(budgets, {}, source, '01-01', inUse);
};

test('counts only the accounts a budget covers', () => {
  const rows = [
    row('2026-06-02', -30),
    jointRow('2026-06-03', -50),
    row('2026-06-04', -7, 'Groceries', { accountId: 'flex' }),
    // Moving money to the joint account is not spending it.
    row('2026-06-05', -500, 'Transfers', { internalTransfer: true }),
  ];
  const budgets = household(rows, {
    all: food,
    joint: { ...food, accounts: ['joint'] },
    two: { ...food, accounts: ['personal', 'flex'] },
    everything: { ...food, covers: 'except', categories: [], accounts: ['personal'] },
  });
  assert.deepEqual(
    budgets.map(({ key, spent, accountNames }) => [key, spent, accountNames]),
    [
      ['all', 87, null],
      ['joint', 50, 'Joint'],
      ['two', 37, 'Personal and Flex'],
      ['everything', 30, 'Personal'],
    ],
  );
});

test('estimates and carries over from the accounts a budget covers', () => {
  // Equal amounts would look like a recurring payment.
  const rows = [290, 300, 310, 320, 310].flatMap((pounds, index) => [
    row(`2026-0${index + 1}-10`, -3 * pounds),
    jointRow(`2026-0${index + 1}-11`, -pounds),
  ]);
  const joint = { ...food, accounts: ['joint'], carry: { from: '2026-05-01', pence: 0 } };
  const [budget] = household([...rows, jointRow('2026-06-02', -200)], { joint });
  assert.deepEqual([budget.carried, budget.limit, budget.spent], [90, 490, 200]);
  // The usual 310 spread over June leaves 93 for the last nine days.
  assert.equal(Math.round(budget.expected!), 293);

  // A change of accounts keeps what was carried before it.
  const source = { rows: accountTransactions(rows, 'all'), combined: true, today };
  const kept = keepCarried({ joint }, { joint: { ...joint, accounts: ['personal'] } }, {}, source, '01-01');
  assert.deepEqual(kept.joint.carry, { from: '2026-06-01', pence: 9000 });
});

test('expects a recurring payment only from the account that last paid it', () => {
  const bill = (accountId: string) =>
    ['01', '02', '03', '04', '05'].map((month, index) =>
      row(`2026-${month}-25`, -100, 'Bills', { name: 'Water', accountId: index < 3 ? 'personal' : accountId }),
    );
  const bills = { ...food, categories: ['Bills'], accounts: ['personal'] };
  const history = months(-20);
  assert.equal(Math.round(household([...history, ...bill('personal')], { bills })[0].expected!), 100);
  assert.equal(Math.round(household([...history, ...bill('joint')], { bills })[0].expected!), 0);
});

/** Shopping in each month so far, so that there is enough history. */
function months(pounds: number) {
  return ['01', '02', '03', '04', '05'].map((month, index) => row(`2026-${month}-0${index + 1}`, pounds - index));
}

test('sorts budgets by whether they count accounts out of view', () => {
  const all = household([], {
    all: food,
    joint: { ...food, accounts: ['joint'] },
    two: { ...food, accounts: ['personal', 'joint'] },
    flex: { ...food, accounts: ['flex'] },
    hidden: { ...food, accounts: ['old'] },
    partlyHidden: { ...food, accounts: ['joint', 'old'] },
  });
  const view = (shown: string[]) => {
    const { budgets, wider } = budgetsInView(all, shown, inUse);
    return [budgets.map(({ key }) => key), wider.map(({ key }) => key)];
  };
  assert.deepEqual(view(['joint']), [
    ['joint', 'partlyHidden'],
    ['all', 'two'],
  ]);
  assert.deepEqual(view(['personal', 'joint', 'flex']), [['all', 'joint', 'two', 'flex', 'partlyHidden'], []]);
});
