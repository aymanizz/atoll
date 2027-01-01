import assert from 'node:assert/strict';
import test from 'node:test';
import type { Account } from '../shared/snapshot.ts';
import { transactionFlow } from '../src/account-flows.ts';
import { hiddenAccountIds, withoutHidden } from '../src/hidden-accounts.ts';
import { demoTransactions } from '../worker/demo.ts';

const { accounts, transactions } = demoTransactions(new Date('2026-12-24T12:00:00Z'));

test('hides the chosen accounts but never all of them', () => {
  const ids = (choices: Record<string, true>, from: Account[] = accounts) => [...hiddenAccountIds(from, choices)];
  assert.deepEqual(ids({}), []);
  assert.deepEqual(ids({ joint: true, gone: true }), ['joint']);
  assert.deepEqual(ids({ personal: true, joint: true, flex: true }), []);
  assert.deepEqual(ids({ personal: true }, accounts.slice(0, 1)), []);
});

test('counts transfers with a hidden account as money in or out and leaves other transfers alone', () => {
  assert.equal(withoutHidden(transactions, new Set()), transactions);
  const rows = withoutHidden(transactions, new Set(['joint']));
  assert.ok(rows.every(row => row.accountId !== 'joint'));
  const toJoint = rows.find(row => row.name === 'Joint account')!;
  assert.deepEqual(transactionFlow(toJoint, true), { income: 0, spending: 30000 });
  const repayments = rows.filter(row => row.kind === 'repayment');
  assert.equal(repayments.length, 2);
  assert.ok(repayments.every(row => transactionFlow(row, true) === null));
});

test('counts what is paid to Flex as spending when Flex is hidden', () => {
  const labelled = { ...transactions.find(row => row.accountId === 'personal')!, amountPence: -500, flexLabel: true };
  assert.equal(transactionFlow(withoutHidden([labelled], new Set(['joint']))[0], true), null);
  const [row] = withoutHidden([labelled], new Set(['flex']));
  assert.deepEqual(transactionFlow(row, true), { income: 0, spending: 500 });
});
