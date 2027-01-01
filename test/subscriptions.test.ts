import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecurringRule, type RecurringRule } from '../shared/settings.ts';
import {
  annualCost,
  detectSubscriptions,
  findRecurringRule,
  priceChanges,
  recurringCategoryNames,
  recurringKey,
  recurringSeries,
  upcomingPayments,
  type RecurringRules,
} from '../src/subscriptions.ts';

test('estimates weekly subscriptions and ignores expired or irregular merchant history', () => {
  const makeRow = (dateStr: string, name = 'Example Music', amountPence = -100) => ({
    dateStr,
    date: new Date(`${dateStr}T12:00:00`),
    name,
    amountPence,
    category: 'Entertainment',
  });
  const subscriptions = detectSubscriptions([
    makeRow('2026-04-01'),
    makeRow('2026-04-08'),
    makeRow('2026-04-15'),
    makeRow('2025-12-01', 'Example Films'),
    makeRow('2026-01-01', 'Example Films'),
    makeRow('2026-04-11', 'Unrelated'),
    makeRow('2026-04-12', 'Unrelated'),
  ]);
  assert.equal(subscriptions.length, 1);
  assert.equal(subscriptions[0].name, 'Example Music');
  assert.equal(subscriptions[0].frequency, 'Weekly');
  assert.equal(subscriptions[0].annualRunRate, 52);
  assert.equal(subscriptions[0].nextDue.getDate(), 22);
});

test('detects recurring Bills and Entertainment debits and ignores credits and changing amounts elsewhere', () => {
  const checks = [
    { name: 'Example Energy', category: 'Bills', amountPence: -4500 },
    { name: 'Example Cinema', category: 'Entertainment', amountPence: -800 },
    { name: 'Example Market', category: 'Shopping', amountPence: -1900 },
  ];
  const rows = ['2026-09-05', '2026-10-05', '2026-11-05'].flatMap(dateStr =>
    checks.map(row => ({ ...row, dateStr, date: new Date(dateStr) })),
  );
  for (const [index, row] of rows.filter(({ category }) => category === 'Shopping').entries()) {
    row.amountPence -= index * 50;
  }
  rows.push({ ...rows[0], dateStr: '2026-11-08', date: new Date('2026-11-08'), amountPence: 150 });
  const results = detectSubscriptions(rows);
  assert.deepEqual(
    results.map(sub => [sub.name, sub.frequency, sub.avgAmount]),
    [
      ['Example Energy', 'Monthly', 45],
      ['Example Cinema', 'Monthly', 8],
    ],
  );
});

test('finds payments with changing amounts only in the chosen categories, by the names shown for them', () => {
  const custom = 'Category 0000abcdefgh';
  const rows = ['2026-09-05', '2026-10-05', '2026-11-05'].flatMap((dateStr, index) =>
    [
      ['Example Energy', 'Bills'],
      ['Example Climbing', 'Hobbies'],
    ].map(([name, category]) => ({
      name,
      category,
      amountPence: -1000 - index * 50,
      dateStr,
      date: new Date(dateStr),
    })),
  );
  const found = (chosen: Record<string, true>) =>
    detectSubscriptions(rows, {}, recurringCategoryNames(chosen, { [custom]: 'Hobbies' })).map(({ name }) => name);
  assert.deepEqual(found({ Bills: true }), ['Example Energy']);
  assert.deepEqual(found({ [custom]: true }), ['Example Climbing']);
  assert.deepEqual(found({}), []);
});

test('lists each weekly payment due in the next days and each late payment once', () => {
  const payment = (name: string, frequency: 'Weekly' | 'Monthly', nextDue: Date) => ({
    name,
    frequency,
    nextDue,
    avgAmount: 1,
    items: [name],
  });
  const upcoming = upcomingPayments(
    [
      payment('Overdue monthly', 'Monthly', new Date(2026, 11, 20)),
      payment('Overdue weekly', 'Weekly', new Date(2026, 11, 22)),
      payment('Today', 'Monthly', new Date(2026, 11, 23)),
      payment('Last day', 'Monthly', new Date(2027, 0, 6)),
      payment('Too late', 'Monthly', new Date(2027, 0, 7)),
    ],
    new Date(2026, 11, 23),
    14,
  );
  assert.deepEqual(
    upcoming.map(({ latest, date, late }) => [latest, date.getDate(), late]),
    [
      ['Overdue monthly', 20, true],
      ['Overdue weekly', 22, true],
      ['Today', 23, false],
      ['Overdue weekly', 29, false],
      ['Overdue weekly', 5, false],
      ['Last day', 6, false],
    ],
  );
});

test('keeps forecasting after a late monthly payment', () => {
  const late = {
    name: 'Energy',
    frequency: 'Monthly' as const,
    nextDue: new Date(2026, 11, 27),
    avgAmount: 1,
    items: [],
  };
  assert.deepEqual(
    upcomingPayments([late], new Date(2026, 11, 28), 30).map(({ date, late }) => [
      date.getMonth(),
      date.getDate(),
      late,
    ]),
    [
      [11, 27, true],
      [0, 27, false],
    ],
  );
});

test('expects monthly payments on their usual day', () => {
  const nextDue = (...dates: string[]) => {
    const [subscription] = detectSubscriptions(
      dates.map(dateStr => ({
        dateStr,
        date: new Date(`${dateStr}T00:00:00`),
        name: 'Housing',
        amountPence: -100,
        category: 'Bills',
      })),
    );
    return [subscription.nextDue.getMonth() + 1, subscription.nextDue.getDate()];
  };
  assert.deepEqual(nextDue('2026-10-02', '2026-11-02', '2026-12-02'), [1, 2]);
  // The last payment moved past a weekend, then before one.
  assert.deepEqual(nextDue('2026-09-01', '2026-10-01', '2026-11-03'), [12, 1]);
  assert.deepEqual(nextDue('2026-08-01', '2026-09-01', '2026-10-01', '2026-10-30'), [12, 1]);
  // Shorter months use their last day.
  assert.deepEqual(nextDue('2026-12-31', '2027-01-31'), [2, 28]);
  assert.deepEqual(nextDue('2026-12-31', '2027-01-31', '2027-02-28'), [3, 31]);
  // Payments every 30 days do not follow the calendar.
  assert.deepEqual(nextDue('2026-07-04', '2026-08-03', '2026-09-02'), [10, 2]);
});

test('follows rent through a new payee name and one early payment', () => {
  const pay = (name: string, dateStr: string, amountPence = -60000, kind: 'movement' | 'purchase' = 'movement') => ({
    name,
    dateStr,
    date: new Date(`${dateStr}T00:00:00`),
    amountPence,
    category: 'Bills',
    kind,
  });
  const old = ['05', '06', '07', '08', '09'].map(month => pay('Old reference', `2026-${month}-05`));
  const [rent, ...others] = detectSubscriptions([
    pay('New reference', '2025-01-08', -45000),
    ...old,
    pay('New reference', '2026-10-29'),
    pay('New reference', '2026-11-05'),
    pay('New reference', '2026-12-05'),
  ]);
  assert.deepEqual(others, []);
  assert.deepEqual([rent.name, rent.frequency, rent.avgAmount, rent.count], ['New reference', 'Monthly', 600, 8]);
  assert.deepEqual([rent.nextDue.getMonth(), rent.nextDue.getDate()], [0, 5]);

  // Two shops that charge the same are not one payment that changed its name.
  const shops = detectSubscriptions([
    ...['07', '08', '09'].map(month => pay('Shop A', `2026-${month}-03`, -999, 'purchase')),
    ...['10', '11', '12'].map(month => pay('Shop B', `2026-${month}-03`, -999, 'purchase')),
  ]);
  assert.deepEqual(
    shops.map(({ name, count }) => [name, count]),
    [['Shop B', 3]],
  );
});

test('follows the choices made for a payee or for one amount', () => {
  const pay = (name: string, dateStr: string, amountPence: number, category = 'Shopping') => ({
    name,
    dateStr,
    date: new Date(`${dateStr}T00:00:00`),
    amountPence,
    category,
  });
  const rows = [
    ...['10', '11', '12'].map(month => pay('Marketplace', `2026-${month}-08`, -899)),
    // Twice in one month, so it does not repeat by itself.
    pay('Marketplace', '2026-12-10', -899),
    pay('Marketplace', '2026-12-10', -4250),
    pay('Insurer', '2026-03-31', -30000),
    ...['10', '11', '12'].map(month => pay('Cafe', `2026-${month}-05`, -500, 'Entertainment')),
  ];
  const choose = (name: string, frequency: RecurringRule['frequency'], amountPence: number | null = null) => ({
    [recurringKey({ name, amountPence: amountPence ?? 0 }, amountPence !== null)]: { name, frequency, amountPence },
  });
  const found = (rules: RecurringRules) =>
    detectSubscriptions(rows, rules).map(sub => [
      sub.name,
      sub.frequency,
      sub.annualRunRate,
      sub.count,
      sub.nextDue.getMonth() + 1,
      sub.nextDue.getDate(),
    ]);

  assert.deepEqual(found({}), [['Cafe', 'Monthly', 60, 3, 1, 5]]);
  assert.deepEqual(found(choose('Cafe', 'never')), []);
  // One payment is enough once the user says how often it repeats.
  assert.deepEqual(found({ ...choose('Cafe', 'never'), ...choose('Insurer', 'Yearly') }), [
    ['Insurer', 'Yearly', 300, 1, 3, 31],
  ]);
  assert.deepEqual(found({ ...choose('Cafe', 'never'), ...choose('Insurer', 'Every 3 months') }), [
    // The ones in June and September were missed.
    ['Insurer', 'Every 3 months', 1200, 1, 12, 30],
  ]);
  // Other payments to the same shop are left out.
  assert.deepEqual(found({ ...choose('Cafe', 'never'), ...choose('Marketplace', 'Monthly', -899) }), [
    ['Marketplace', 'Monthly', 107.88, 4, 1, 8],
  ]);
  assert.equal(findRecurringRule(choose('Marketplace', 'Monthly', -899), rows[4]), null);

  assert.ok(isRecurringRule(Object.values(choose('Cafe', 'Every 2 weeks'))[0]));
  assert.equal(isRecurringRule({ name: 'Cafe', frequency: 'Daily', amountPence: null }), false);
});

const paid = (
  name: string,
  dateStr: string,
  pence: number,
  fields: { category?: string; recurringId?: string } = {},
) => ({
  name,
  dateStr,
  date: new Date(`${dateStr}T00:00:00`),
  amountPence: -pence,
  category: 'Shopping',
  ...fields,
});
const monthly = (name: string, months: string[], pence: number, fields = {}) =>
  months.map(month => paid(name, `2026-${month}-05`, pence, fields));

test('finds a steady monthly price in any category, but not regular visits to a shop', () => {
  const rows = [
    ...monthly('Parcels', ['09', '10', '11', '12'], 799),
    // One shop with a subscription and other purchases.
    ...monthly('Market', ['09', '10', '11', '12'], 899),
    paid('Market', '2026-11-20', 2350),
    // Not three at one price, and coffees that happen to cost the same.
    ...monthly('Barber', ['11', '12'], 2000),
    ...['01', '03', '08', '14'].map(day => paid('Coffee', `2026-12-${day}`, 350)),
    ...monthly('Food', ['10', '11', '12'], 5000).map((row, index) => ({ ...row, amountPence: -5000 - index })),
  ];
  assert.deepEqual(
    detectSubscriptions(rows).map(({ key, frequency, amountPence }) => [key, frequency, amountPence]),
    [
      ['market -899', 'Monthly', -899],
      ['parcels', 'Monthly', null],
    ],
  );
});

test("uses Monzo's marks for repeating payments, but only once they repeat", () => {
  const rows = [
    paid('Water', '2026-06-10', 4200, { recurringId: 'a' }),
    paid('Water', '2026-09-10', 4200, { recurringId: 'a' }),
    paid('Water', '2026-12-10', 4200, { recurringId: 'a' }),
    paid('Cover', '2025-11-20', 18000, { recurringId: 'b' }),
    paid('Cover', '2026-11-20', 18600, { recurringId: 'b' }),
    paid('Once', '2026-12-01', 500, { recurringId: 'c' }),
    // Three months between two repairs is not a pattern.
    paid('Plumber', '2026-09-01', 9000, { category: 'Bills' }),
    paid('Plumber', '2026-12-01', 9000, { category: 'Bills' }),
  ];
  assert.deepEqual(
    detectSubscriptions(rows).map(({ name, frequency, avgAmount, nextDue }) => [
      name,
      frequency,
      avgAmount,
      nextDue.getMonth() + 1,
    ]),
    [
      ['Cover', 'Yearly', 186, 11],
      ['Water', 'Every 3 months', 42, 3],
    ],
  );
});

test('separates subscriptions that one company takes side by side', () => {
  const rows = [
    ...monthly('Company', ['10', '11', '12'], 500, { recurringId: 'a' }),
    ...['10', '11', '12'].map(month => paid('Company', `2026-${month}-18`, 900, { recurringId: 'b' })),
    // Started again under another ID, so it is one series.
    ...monthly('Gym', ['08', '09'], 2000, { recurringId: 'c' }),
    ...monthly('Gym', ['10', '11', '12'], 2000, { recurringId: 'd' }),
  ];
  assert.deepEqual(
    detectSubscriptions(rows).map(({ key, avgAmount, count }) => [key, avgAmount, count]),
    [
      ['gym', 20, 5],
      ['company b', 9, 3],
      ['company a', 5, 3],
    ],
  );
  const rule: RecurringRule = { name: 'Company', frequency: 'never', amountPence: null };
  assert.deepEqual(
    detectSubscriptions(rows, { 'company b': rule }).map(({ key }) => key),
    ['gym', 'company a'],
  );
});

test('estimates from the new price after a steady one changes', () => {
  const amount = (...pence: number[]) =>
    detectSubscriptions(
      pence.map((value, index) =>
        paid('Music', `2026-${String(index + 1).padStart(2, '0')}-05`, value, { category: 'Entertainment' }),
      ),
    )[0];
  assert.equal(amount(1000, 1000, 1000, 1200).avgAmount, 12);
  assert.equal(amount(1000, 1000, 1000, 1200, 1200).avgAmount, 12);
  // Bills that always differ keep their average.
  assert.equal(amount(1000, 1100, 1200, 1300).avgAmount, 11.5);

  const changes = (...pence: number[]) =>
    priceChanges(amount(...pence).items, 'Monthly').map(({ from, to, row }) => [from, to, row.dateStr.slice(5, 7)]);
  assert.deepEqual(changes(1000, 1000, 1000, 1200), [[10, 12, '04']]);
  assert.deepEqual(changes(1000, 1000, 1000, 1200, 1000, 1000, 1000), []);
  assert.deepEqual(changes(1000, 1100, 1200, 1300), []);
  assert.deepEqual(changes(1000, 1000, 1000, 1200, 1200, 1200, 900), [
    [10, 12, '04'],
    [12, 9, '07'],
  ]);
});

test('lists stopped payments only when asked for them', () => {
  const rows = [...monthly('Box', ['02', '03', '04', '05'], 1500), ...monthly('Parcels', ['10', '11', '12'], 799)];
  assert.deepEqual(
    detectSubscriptions(rows).map(({ name }) => name),
    ['Parcels'],
  );
  assert.deepEqual(
    recurringSeries(rows).map(({ name, ended }) => [name, ended]),
    [
      ['Box', true],
      ['Parcels', false],
    ],
  );
});

test('expects regular saving only when the user says so', () => {
  const rows = monthly('Savings', ['09', '10', '11', '12'], 10000).map(row => ({ ...row, moved: true }));
  assert.deepEqual(recurringSeries(rows), []);
  const rule: RecurringRule = { name: 'Savings', frequency: 'Monthly', amountPence: null };
  assert.equal(detectSubscriptions(rows, { savings: rule }).length, 1);
});

test('keeps a payment that resumes after missed months', () => {
  const resumed = (months: string[], fields: object = {}, day = '10') => {
    const rows = [
      ...monthly('Box', ['01', '02', '03', '04', '05', '06'], 899),
      ...monthly('Box', months, 899).map(row => ({
        ...row,
        dateStr: `${row.dateStr.slice(0, 8)}${day}`,
        date: new Date(`${row.dateStr.slice(0, 8)}${day}T00:00:00`),
      })),
    ].map(row => ({ ...row, ...fields }));
    return recurringSeries(rows).map(({ frequency, count, ended, breaks }) => [frequency, count, ended, breaks.length]);
  };
  const sameDay = monthly('Box', ['01'], 899)[0].dateStr.slice(8);
  for (const fields of [{}, { recurringId: 'sub_box' }, { category: 'Shopping' }]) {
    for (const months of [['08'], ['08', '09'], ['08', '09', '10'], ['08', '09', '10', '11'], ['10'], ['10', '11']]) {
      assert.deepEqual(resumed(months, fields, sameDay), [['Monthly', 6 + months.length, false, 1]]);
    }
  }
  // Several breaks, and a billing day that moved.
  assert.deepEqual(resumed(['08', '10', '11'], {}, sameDay), [['Monthly', 9, false, 2]]);
  assert.deepEqual(resumed(['08'], { recurringId: 'sub_box' }, '23'), [['Monthly', 7, false, 1]]);
});

test('expects the next payment on the day it resumed', () => {
  const at = (dateStr: string, recurringId = 'sub_box') => ({
    name: 'Box',
    category: 'General',
    amountPence: -899,
    dateStr,
    date: new Date(`${dateStr}T00:00:00`),
    recurringId,
  });
  const old = ['2026-01-10', '2026-02-10', '2026-03-10', '2026-04-10'].map(date => at(date));
  const next = (...rows: ReturnType<typeof at>[]) => {
    const [{ nextDue }] = recurringSeries([...old, ...rows]);
    return [nextDue.getMonth() + 1, nextDue.getDate()];
  };
  assert.deepEqual(next(at('2026-07-23')), [8, 23]);
  assert.deepEqual(next(at('2026-07-23'), at('2026-08-23')), [9, 23]);
  // Started again under a new ID.
  assert.deepEqual(next(at('2026-08-10', 'sub_again')), [9, 10]);
  // A yearly payment that skipped a year.
  const [yearly] = recurringSeries([at('2023-03-01'), at('2024-03-01'), at('2026-03-01')]);
  assert.deepEqual([yearly.frequency, yearly.nextDue.getFullYear()], ['Yearly', 2027]);
});

test('does not mistake occasional visits for payments that resumed', () => {
  const visits = (category: string, dates: string[], pence: number[]) =>
    recurringSeries(
      dates.map((dateStr, index) => ({
        name: 'Cinema',
        category,
        amountPence: -pence[index],
        dateStr,
        date: new Date(`${dateStr}T00:00:00`),
      })),
    );
  const dates = ['2026-01-10', '2026-02-07', '2026-05-22', '2026-06-20', '2026-09-03'];
  assert.deepEqual(visits('Entertainment', dates, [1100, 1100, 1100, 1100, 1100]), []);
  const weekly = ['2026-01-10', '2026-01-17', '2026-01-24', '2026-04-04'];
  assert.deepEqual(visits('Entertainment', weekly, [1100, 1250, 1100, 2300]), []);
  const steady = ['2026-01-10', '2026-02-10', '2026-03-10', '2026-05-24'];
  assert.deepEqual(visits('Shopping', steady, [1100, 1100, 1100, 1100]), []);
});

test('follows what the user says about a payment that did not arrive', () => {
  const box = monthly('Box', ['01', '02', '03', '04', '05', '06'], 1000).map((row, index) => ({
    ...row,
    id: `box${index}`,
  }));
  const on = (date: string) => ({ ...paid('Market', date, 100), id: 'other' });
  const read = (rows: typeof box, holds = {}, rules: RecurringRules = {}) => {
    const [found] = recurringSeries(rows, rules, undefined, holds);
    const date = (value: Date | null) => value && [value.getMonth() + 1, value.getDate()];
    return { ...found, due: date(found.nextDue), gone: date(found.missed), cost: annualCost([found]) };
  };

  // Late, then missed, then stopped.
  assert.equal(read([...box, on('2026-07-15')]).gone, null);
  const missed = read([...box, on('2026-07-25')]);
  assert.deepEqual([missed.status, missed.gone, missed.due, missed.cost], ['active', [7, 5], [8, 5], 120]);
  assert.equal(read([...box, on('2026-08-25')]).status, 'stopped');

  const until = { box5: { kind: 'paused', until: '2026-10-05' } };
  const dated = read([...box, on('2026-08-25')], until);
  assert.deepEqual([dated.status, dated.due, dated.cost, dated.ended], ['paused', [10, 5], 120, false]);
  assert.equal(upcomingPayments([dated], new Date(2026, 7, 25), 30).length, 0);
  assert.equal(upcomingPayments([dated], new Date(2026, 8, 25), 30).length, 1);
  // Nothing arrived after the pause either.
  assert.deepEqual(read([...box, on('2026-10-25')], until).gone, [10, 5]);
  assert.equal(read([...box, on('2026-12-25')], until).status, 'stopped');

  const open = read([...box, on('2026-12-25')], { box5: { kind: 'paused' } });
  assert.deepEqual([open.status, open.cost, open.ended], ['paused', 0, false]);
  assert.deepEqual(upcomingPayments([open], new Date(2026, 11, 25), 30), []);

  const cancelled = { box5: { kind: 'cancelled' } };
  assert.deepEqual([read(box, cancelled).status, read(box, cancelled).ended], ['cancelled', true]);
  // It also ends one whose schedule the user chose, which never stops by itself.
  const rules: RecurringRules = { box: { name: 'Box', frequency: 'Monthly', amountPence: null } };
  assert.deepEqual(
    [read([...box, on('2026-12-25')], {}, rules).status, read(box, cancelled, rules).ended],
    ['active', true],
  );

  // A newer payment ends both.
  const again = { ...paid('Box', '2026-08-05', 1000), id: 'again' };
  assert.equal(read([...box, again], until).status, 'active');
  const charged = read([...box, again], cancelled);
  assert.deepEqual([charged.status, charged.afterCancelling?.id], ['active', 'again']);
});
