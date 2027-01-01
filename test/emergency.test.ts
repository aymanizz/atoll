import assert from 'node:assert/strict';
import test from 'node:test';
import type { EmergencySettings } from '../shared/settings.ts';
import type { Account, Pot, Transaction } from '../shared/snapshot.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { emergencyCover } from '../src/emergency.ts';
import { readableTransactions } from '../src/readable-transactions.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, category: string) =>
  ({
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
    amountPence: pounds * 100,
  }) as Transaction;
const custom = 'Category 0000AbCdEfGh1234';
/** Four full months, with a yearly bill in one of them. */
const rows = [
  row('2026-01-31', -1, 'General'),
  ...['02', '03', '04', '05'].flatMap(month => [
    row(`2026-${month}-01`, -700, 'Bills'),
    row(`2026-${month}-10`, -200, 'Groceries'),
    row(`2026-${month}-12`, -500, 'Holidays'),
    row(`2026-${month}-15`, -50, custom),
  ]),
  row('2026-04-20', -400, 'Bills'),
  row('2026-06-02', -5000, 'Bills'),
];
const account = (pots: Pot[]): Account => ({
  id: 'personal',
  label: 'Personal',
  balance: { availablePence: 0, totalPence: 0, pots, asOf: '' },
});
const pot = (id: string, pounds: number): Pot => ({ id, name: id, balancePence: pounds * 100 });

const cover = (settings: EmergencySettings, pots = [pot('rainy', 2400), pot('trip', 900)], history = rows) =>
  emergencyCover(
    [account(pots)],
    accountTransactions(readableTransactions(history, { [custom]: 'Medicine' }), 'all'),
    settings,
    { [custom]: 'Medicine' },
    new Date(2026, 5, 20),
    false,
  );

test('says how long a pot would pay for an average month of essentials', () => {
  const found = cover({ pots: ['rainy'] })!;
  // The yearly bill counts, but not this month, which is not over.
  assert.deepEqual([found.saved, found.perMonth, found.months], [2400, 1000, 2.4]);
  assert.deepEqual(found.next, { months: 3, needed: 600 });
  assert.deepEqual(cover({ pots: ['rainy', 'trip'] })!.next, { months: 6, needed: 2700 });
  assert.equal(cover({ pots: ['rainy'] }, [pot('rainy', 6000)])!.next, null);
  assert.equal(cover({ pots: ['rainy'] }, [pot('rainy', 0)])!.months, 0);
});

test('counts the chosen categories by the names the user gave them', () => {
  const found = cover({ pots: ['rainy'], categories: ['Groceries', custom] })!;
  assert.deepEqual([found.perMonth, found.categories], [250, ['Groceries', 'Medicine']]);
});

test('shows nothing without a pot, essentials or enough history', () => {
  assert.equal(cover({}), null);
  assert.equal(cover({ pots: ['deleted'] }), null);
  assert.equal(cover({ pots: ['rainy'], categories: [] }), null);
  assert.equal(cover({ pots: ['rainy'], categories: ['Family'] }), null);
  assert.equal(cover({ pots: ['rainy'] }, undefined, [row('2026-05-02', -100, 'Bills')]), null);
});
