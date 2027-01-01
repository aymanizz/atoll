import assert from 'node:assert/strict';
import test from 'node:test';
import { categoryParts, cumulativeBalancesByMonth, summarizeMonthlyFlows } from '../src/account-flows.ts';

test('credits offset spending in the same category and month while preserving cash-flow signs', () => {
  const row = (ymKey: string, category: string, amountPence: number, extra?: { internalTransfer: boolean }) => ({
    ymKey,
    category,
    amountPence,
    ...extra,
  });
  const rows = [
    row('2026-10', 'Bills', 200),
    row('2026-11', 'Bills', -50000),
    row('2026-11', 'Bills', 150),
    row('2026-11', 'Entertainment', -5000),
    row('2026-11', 'Entertainment', 1000),
    row('2026-11', 'Transport', 400),
    row('2026-11', 'Income', 100000),
    row('2026-11', 'Bills', -1000, { internalTransfer: true }),
  ];
  const [, month] = summarizeMonthlyFlows(rows, true);
  assert.deepEqual({ ...month.categories }, { Bills: 49850, Entertainment: 4000, Transport: -400, Income: -100000 });
  // Only income counts as income. The other credits are refunds.
  assert.equal(month.spendPence, 53450);
  assert.equal(month.incomePence, 100000);
  assert.equal(month.netPence, 45550);
});

test('net and cumulative flow sum every signed entry independently of combined inflow and outflow', () => {
  const rows = [
    { ymKey: '2026-01', accountId: 'personal', kind: 'repayment', internalTransfer: true, amountPence: -4000 },
    { ymKey: '2026-02', accountId: 'flex', kind: 'repayment', internalTransfer: true, amountPence: 4000 },
    { ymKey: '2026-01', accountId: 'personal', kind: 'movement', category: 'Income', amountPence: 100000 },
    { ymKey: '2026-01', accountId: 'flex', kind: 'purchase', category: 'Shopping', amountPence: -12000 },
    { ymKey: '2026-02', accountId: 'personal', kind: 'flex_movement', flexLabel: true, amountPence: -600 },
    { ymKey: '2026-02', accountId: 'flex', kind: 'refund', amountPence: 2000 },
    { ymKey: '2026-02', accountId: 'personal', kind: 'repayment', amountPence: -500 },
  ].map(row => ({ category: 'General', ...row }));
  const months = summarizeMonthlyFlows(rows, true);
  assert.deepEqual(
    months.map(month => [month.incomePence, month.spendPence, month.netPence]),
    [
      [100000, 12000, 84000],
      [0, -1500, 4900],
    ],
  );
  const personal = cumulativeBalancesByMonth(rows.filter(row => row.accountId === 'personal'));
  const flex = cumulativeBalancesByMonth(rows.filter(row => row.accountId === 'flex'));
  const combined = cumulativeBalancesByMonth(rows);
  assert.deepEqual(combined, { '2026-01': 840, '2026-02': 889 });
  assert.equal(combined['2026-02'], personal['2026-02'] + flex['2026-02']);
});

test('counts each part of a split payment in its own category', () => {
  const split = { category: 'Groceries', amountPence: -1000, split: { Groceries: -700, Shopping: -300 } };
  const [month] = summarizeMonthlyFlows([{ ymKey: '2026-01', ...split }], true);
  assert.deepEqual({ ...month.categories }, { Groceries: 700, Shopping: 300 });
  assert.equal(month.spendPence, 1000);
  // An estimate for another amount is divided in the same way.
  assert.deepEqual(categoryParts({ ...split, amountPence: -2000 }), [
    ['Groceries', -1400],
    ['Shopping', -600],
  ]);
  assert.deepEqual(categoryParts({ category: 'Bills', amountPence: -5 }), [['Bills', -5]]);
});
