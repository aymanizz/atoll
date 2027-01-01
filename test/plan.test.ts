import assert from 'node:assert/strict';
import test from 'node:test';
import type { Settings } from '../shared/settings.ts';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions, parseDateParts } from '../src/dashboard-data.ts';
import { findInsights } from '../src/insights.ts';
import { countPay, paySources } from '../src/pay.ts';
import { makePlan, planBasis, savingReminder, suggestSaving } from '../src/plan.ts';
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
const save = (dateStr: string, pounds: number) => ({ ...row('Savings', dateStr, -pounds, 'Savings'), moved: true });

/** Full months from January to May 2026, before the month tested. */
const history = (payday = '01') =>
  ['01', '02', '03', '04', '05'].flatMap((month, index) => [
    row('Employer', `2026-${month}-${payday}`, 2000, 'Income'),
    row('Rent', `2026-${month}-02`, -500, 'Bills'),
    // The same amount each time would make it a bill.
    row('Market', `2026-${month}-12`, -880 - index * 10, 'Groceries'),
    save(`2026-${month}-03`, 200),
  ]);
const start = row('Start', '2025-12-01', -1, 'General');

function source(
  payments: Transaction[],
  day: string,
  { pay = {}, holds }: { pay?: Settings['pay']; holds?: Settings['holds'] } = {},
) {
  const sources = paySources([start, ...payments], pay);
  const rows = accountTransactions(countPay([start, ...payments], sources), 'all');
  const subscriptions = recurringSeries(rows, {}, undefined, holds);
  return { rows, subscriptions, paySources: sources, combined: false, today: parseDateParts(day) };
}

test('takes bills and savings off income, then what was spent on anything else', () => {
  const june = [
    row('Employer', '2026-06-01', 2100, 'Income'),
    row('Rent', '2026-06-02', -500, 'Bills'),
    save('2026-06-03', 250),
    save('2026-06-05', -50),
    row('Market', '2026-06-12', -330, 'Groceries'),
    row('Market', '2026-06-13', 30, 'Groceries', { kind: 'refund' }),
  ];
  const basis = planBasis(source([...history(), ...june], '2026-06-21'))!;
  assert.deepEqual(basis, {
    income: 2100,
    incomeIsUsual: false,
    bills: 500,
    spread: 0,
    spreadPaid: 0,
    spent: 300,
    usualSpent: 900,
    saved: 200,
    usualSaved: 200,
    usualLeft: 600,
    daysLeft: 10,
  });
  const { toSpend, left, perDay, endsWithSpare } = makePlan(basis, 300);
  // £100 a day would be exact.
  assert.deepEqual([toSpend, left, perDay, endsWithSpare], [1300, 1000, 100, false]);
  assert.equal(makePlan(basis, 320).perDay, 95);
  assert.equal(makePlan(basis, 1400).left, -100);
  assert.equal(makePlan(basis, 1400).perDay, 0);
  assert.equal(makePlan({ ...basis, daysLeft: 3 }, 300).endsWithSpare, true);
});

test('expects usual income only until pay arrives, and not once pay has stopped', () => {
  const income = (payments: Transaction[], day: string, options = {}) => {
    const basis = planBasis(source(payments, day, options))!;
    return [basis.income, basis.incomeIsUsual];
  };
  assert.deepEqual(income(history('25'), '2026-06-10'), [2000, true]);
  assert.deepEqual(income([...history('25'), row('Employer', '2026-06-25', 1500, 'Income')], '2026-06-26'), [
    1500,
    false,
  ]);
  // It was due on the 1st, which is more than two weeks ago.
  assert.deepEqual(income(history(), '2026-06-05'), [2000, true]);
  assert.deepEqual(income(history(), '2026-06-20'), [0, false]);
  // Pay that arrived in May counts in June, and the next counts in July.
  const pay = { employer: { name: 'Employer', frequency: 'Monthly', countsTowards: 'next' } } as const;
  const lower = history('25').map(item =>
    item.name === 'Employer' && item.dateStr === '2026-05-25' ? { ...item, amountPence: 180000 } : item,
  );
  assert.deepEqual(income(lower, '2026-06-10', { pay }), [1800, false]);
});

test('spreads yearly bills and counts what a cancelled one took as spending', () => {
  const cover = (date: string) => row('Cover', date, -120, 'Bills', { recurringId: 'cover' });
  const before = [cover('2025-06-08'), ...history()];
  const yearly = planBasis(source([...before, cover('2026-06-08')], '2026-06-10'))!;
  assert.deepEqual([yearly.bills, yearly.spread, yearly.spreadPaid, yearly.spent], [510, 10, 120, 0]);

  const rent = row('Rent', '2026-06-02', -500, 'Bills');
  const holds = { [rent.id]: { kind: 'cancelled' } } as const;
  const cancelled = planBasis(source([...history(), rent], '2026-06-10', { holds }))!;
  assert.deepEqual([cancelled.bills, cancelled.spent], [0, 500]);
});

test('suggests the usual savings, or half of what is usually left', () => {
  const suggest = (payments: Transaction[]) => suggestSaving(planBasis(source(payments, '2026-06-10'))!);
  assert.deepEqual(suggest(history()), { pounds: 200, from: 'saved' });

  const withoutSaving = history().filter(({ name }) => name !== 'Savings');
  assert.deepEqual(suggest(withoutSaving), { pounds: 300, from: 'left' });
  // Saving in fewer than half of the months is not usual.
  assert.deepEqual(suggest([...withoutSaving, save('2026-02-03', 500)]), { pounds: 300, from: 'left' });

  const costing = (pounds: number) => [
    ...withoutSaving,
    ...['01', '02', '03', '04', '05'].map((month, index) =>
      row('Shop', `2026-${month}-20`, -pounds - index, 'Shopping'),
    ),
  ];
  // Rounded down, so that it is never more than half.
  assert.deepEqual(suggest(costing(560)), { pounds: 15, from: 'left' });
  assert.equal(suggest(costing(595)), null);
  assert.equal(suggest(costing(900)), null);
});

test('needs three full months', () => {
  assert.equal(planBasis(source([row('Employer', '2026-05-01', 2000, 'Income')].slice(1), '2026-01-10')), null);
});

test('reminds about saving a few days after pay, once a month', () => {
  const reminder = (day: string, ...saved: Transaction[]) =>
    savingReminder(source([...history(), row('Employer', '2026-06-01', 2000, 'Income'), ...saved], day), 300);
  assert.equal(reminder('2026-06-03'), null);
  assert.equal(reminder('2026-06-04')!.pay.dateStr, '2026-06-01');
  assert.equal(reminder('2026-06-15')!.save, 300);
  assert.equal(reminder('2026-06-16'), null);
  assert.equal(reminder('2026-06-10', save('2026-06-02', 10)), null);
  // Taking it all back is not saving.
  assert.ok(reminder('2026-06-10', save('2026-06-02', 10), save('2026-06-04', -10)));

  const found = (dismissed: Record<string, string>) =>
    findInsights({
      rows: [],
      subscriptions: [],
      changes: [],
      budgets: [],
      saving: reminder('2026-06-10'),
      dismissed,
      today: parseDateParts('2026-06-10'),
    }).map(({ id }) => id);
  assert.deepEqual(found({}), ['saving:2026-06']);
  assert.deepEqual(found({ 'saving:2026-06': '2026-06-09' }), []);
});
