import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import {
  accountTransactions,
  filterLedger,
  monthlyBreakdown,
  spendingCategories,
  type LedgerFilters,
} from '../src/dashboard-data.ts';

function row(id: string, dateStr: string, amountPence: number, fields: Partial<Transaction> = {}): Transaction {
  const accountId = fields.accountId ?? 'personal';
  return {
    id: `${accountId}:${id}`,
    accountId,
    kind: 'movement',
    dateStr,
    timeStr: '',
    name: id,
    desc: '',
    category: 'Shopping',
    type: 'Card payment',
    emoji: '',
    notes: '',
    amountPence,
    ...fields,
  };
}

const noFilters: LedgerFilters = { search: '', category: 'All', type: 'All', sortField: 'date', sortAsc: false };
const names = (rows: Transaction[]) => rows.map(({ name }) => name);

test('selects an account and orders its transactions newest first', () => {
  const transactions = [
    row('morning', '2026-03-01', -100, { timeStr: '08:00:00' }),
    row('evening', '2026-03-01', -100, { timeStr: '20:00:00' }),
    row('flex', '2026-03-02', -100, { accountId: 'flex' }),
  ];
  assert.deepEqual(names(accountTransactions(transactions, 'all')), ['flex', 'evening', 'morning']);
  assert.deepEqual(names(accountTransactions(transactions, 'personal')), ['evening', 'morning']);
});

test('summarises a period while carrying the balance from earlier months', () => {
  const rows = accountTransactions(
    [
      row('opening', '2025-12-10', 50000),
      row('pay', '2026-01-01', 100000, { category: 'Income' }),
      row('rent', '2026-01-02', -60000),
      row('food', '2026-02-02', -20000),
    ],
    'all',
  );
  const months = monthlyBreakdown(
    rows.filter(row => row.ymKey >= '2026'),
    rows,
    false,
  );
  assert.deepEqual(
    months.map(month => [month.label, month.income, month.spend, month.net, month.netBalance]),
    [
      ['Jan 2026', 1000, 600, 400, 900],
      ['Feb 2026', 0, 200, -200, 700],
    ],
  );
});

test('lists categories with spending', () => {
  assert.deepEqual(
    spendingCategories([
      row('pay', '2026-01-01', 1, { category: 'Income' }),
      row('tram', '2026-01-01', 1, { category: 'Transport' }),
      row('rent', '2026-01-01', -1, { category: 'Bills' }),
    ]),
    ['Bills', 'Transport'],
  );
});

test('filters, searches and sorts the ledger', () => {
  const rows = accountTransactions(
    [
      row('Cafe', '2026-01-01', -500, { category: 'Eating out', notes: 'With Sam' }),
      row('Bus', '2026-01-02', -200, { category: 'Transport' }),
      row('Refund', '2026-01-03', 900, { type: 'Refund', accountId: 'flex' }),
    ],
    'all',
  );
  const ledger = (filters: Partial<LedgerFilters>, ids: Set<string> | null = null) =>
    names(filterLedger(rows, { ...noFilters, ...filters }, ids));
  assert.deepEqual(ledger({}), ['Refund', 'Bus', 'Cafe']);
  assert.deepEqual(ledger({ sortField: 'amount', sortAsc: true }), ['Cafe', 'Bus', 'Refund']);
  assert.deepEqual(ledger({ sortField: 'name', sortAsc: true }), ['Bus', 'Cafe', 'Refund']);
  assert.deepEqual(ledger({ search: ' sam ' }), ['Cafe']);
  assert.deepEqual(ledger({ search: 'flex' }), []);
  assert.deepEqual(ledger({ category: 'Transport' }), ['Bus']);
  assert.deepEqual(ledger({ type: 'Refund' }), ['Refund']);
  assert.deepEqual(ledger({}, new Set(['personal:Bus'])), ['Bus']);
  assert.deepEqual(names(rows), ['Refund', 'Bus', 'Cafe']);
});

test('finds a split payment in each of its categories and shows only that share', () => {
  const split = row('Market', '2026-03-01', -1000, {
    category: 'Groceries',
    split: { Groceries: -700, Household: -300 },
  });
  const rows = accountTransactions([split, row('Bus', '2026-03-02', -200)], 'all');
  const filters: LedgerFilters = { search: '', category: 'All', type: 'All', sortField: 'date', sortAsc: false };
  const amounts = (category: string) =>
    filterLedger(rows, { ...filters, category }, null).map(({ name, amount }) => [name, amount]);
  assert.deepEqual(amounts('Household'), [['Market', -3]]);
  assert.deepEqual(amounts('Groceries'), [['Market', -7]]);
  assert.deepEqual(amounts('Shopping'), [['Bus', -2]]);
  assert.deepEqual(spendingCategories([split]), ['Groceries', 'Household']);
});
