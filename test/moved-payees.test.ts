import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions, monthlyBreakdown } from '../src/dashboard-data.ts';
import { markMoved, movedPayeeKeys, transferPayees, updatePayeeRules } from '../src/moved-payees.ts';

function row(name: string, amountPence: number, category: string, fields: Partial<Transaction> = {}): Transaction {
  return {
    id: `personal:${name}:${amountPence}`,
    accountId: 'personal',
    kind: 'movement',
    dateStr: '2026-01-10',
    timeStr: '',
    name,
    desc: '',
    category,
    type: 'Bank transfer',
    emoji: '',
    notes: '',
    amountPence,
    ...fields,
  };
}

const transactions = [
  row('Employer', 300000, 'Income'),
  row('Shop', -10000, 'Shopping', { kind: 'purchase', type: 'Card payment' }),
  row('Savings account', -50000, 'Savings'),
  row('Savings account', 20000, 'Savings'),
  row('Sam', -4000, 'Transfers'),
  row('ISA', -10000, 'Transfers'),
  row('Flex', -3000, 'Transfers', { internalTransfer: true }),
];
const summarize = (keys: string[]) => {
  const rows = accountTransactions(markMoved(transactions, keys), 'all');
  const [{ income, spend, net, movedPence }] = monthlyBreakdown(rows, rows, true);
  return { income, spend, net, moved: movedPence / 100 };
};

test('offers only transfer payees and moves only savings by default', () => {
  const payees = transferPayees(transactions);
  assert.deepEqual(
    payees.map(({ name }) => name),
    ['ISA', 'Sam', 'Savings account'],
  );
  assert.deepEqual(movedPayeeKeys(payees, {}), ['savings account']);
});

test('leaves saved money out of income and spending in both directions', () => {
  const before = summarize([]);
  assert.deepEqual([before.income, before.spend, before.moved], [3000, 540, 0]);
  const after = summarize(['savings account', 'isa']);
  assert.deepEqual([after.income, after.spend, after.moved], [3000, 140, 400]);
  // The unmatched Flex debit still reduces the net.
  assert.equal(after.net, 2830);
});

test('stores only choices that differ from the defaults and keeps unlisted payees', () => {
  const payees = transferPayees(transactions);
  const rules = updatePayeeRules(payees, { gone: true }, ['isa']);
  assert.deepEqual(rules, { gone: true, isa: true, 'savings account': false });
  assert.deepEqual(movedPayeeKeys(payees, rules), ['isa']);
  assert.deepEqual(updatePayeeRules(payees, rules, ['savings account']), { gone: true });
});
