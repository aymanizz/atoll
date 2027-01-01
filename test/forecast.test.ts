import assert from 'node:assert/strict';
import test from 'node:test';
import type { PayRule } from '../shared/settings.ts';
import type { Account, Transaction } from '../shared/snapshot.ts';
import { accountTransactions } from '../src/dashboard-data.ts';
import { forecastBalance, forecastTotals, type ForecastSource } from '../src/forecast.ts';
import { countPay, paySources } from '../src/pay.ts';
import { recurringSeries } from '../src/subscriptions.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, category = 'Shopping', fields: Partial<Transaction> = {}) =>
  ({
    id: `personal:${nextId++}`,
    accountId: 'personal',
    kind: 'movement',
    dateStr,
    timeStr: '',
    name: category,
    desc: '',
    category,
    type: '',
    emoji: '',
    notes: '',
    amountPence: pounds * 100,
    ...fields,
  }) as Transaction;

const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];
const each = (make: (month: string, index: number) => Transaction) => months.map(make);
const pay = each(month => row(`${month}-20`, 2000, 'Income', { name: 'Employer' }));
const rent = each(month => row(`${month}-03`, -800, 'Bills', { name: 'Rent' }));
const shopping = each((month, index) => row(`${month}-10`, -[999, 300, 310, 320, 330][index]));
const today = new Date(2026, 4, 31);

function source(
  rows: Transaction[],
  date = today,
  rule: Partial<PayRule> = {},
  combined = false,
  holds = {},
): ForecastSource {
  const rules = { employer: { name: 'Employer', frequency: 'auto', countsTowards: 'arrival', ...rule } as PayRule };
  const sources = paySources(rows, rules);
  const counted = accountTransactions(countPay(rows, sources), 'all');
  return {
    rows: counted,
    subscriptions: recurringSeries(counted, {}, undefined, holds),
    paySources: sources,
    combined,
    today: date,
  };
}
const account = (id: Account['id'], pounds: number): Account => ({
  id,
  label: id,
  balance: { availablePence: pounds * 100, totalPence: pounds * 100, pots: [], asOf: '2026-05-31T06:00:00Z' },
});
const june = { from: '2026-06-01', to: '2026-06-30' };
const round = (value: number | undefined) => Math.round(value! * 100) / 100;
const rows = [...pay, ...rent, ...shopping];

test('counts pay and recurring payments once, on their dates, and spreads the rest', () => {
  // February to April are full months before May. The first month may be incomplete.
  const other = 310;
  const forecast = forecastBalance(source(rows), [account('personal', 1000)], '2026-06-30')!;
  const on = (date: string) => round(forecast.values[forecast.dates.indexOf(date)]);
  assert.equal(on('2026-05-31'), 1000);
  assert.equal(on('2026-06-02'), round(1000 - (other / 30) * 2));
  assert.equal(on('2026-06-03'), round(200 - (other / 30) * 3));
  assert.equal(on('2026-06-30'), 1000 - 800 + 2000 - other);
  assert.equal(forecast.lowest.date, '2026-06-19');
  assert.equal(forecast.otherPerMonth, -other);
  // The range starts at the balance and widens.
  assert.equal(forecast.low[0], forecast.high[0]);
  assert.ok(forecast.low.at(-1)! < forecast.values.at(-1)! && forecast.high.at(-1)! > forecast.values.at(-1)!);
});

test('estimates totals that add up, by measure and category', () => {
  const total = (measure: 'spending' | 'income' | 'kept', category?: string) =>
    round(forecastTotals(source(rows), june, 0, measure, category)?.at(-1));
  assert.deepEqual([total('income'), total('spending'), total('kept')], [2000, 1110, 890]);
  assert.deepEqual([total('spending', 'Bills'), total('spending', 'Shopping')], [800, 310]);

  // Continues from the amount so far, for the days after today only.
  const rest = forecastTotals(source(rows), { from: '2026-05-01', to: '2026-06-02' }, 50, 'spending')!;
  assert.deepEqual([rest.length, round(rest[1])], [2, round(50 + (310 / 30) * 2)]);
  assert.equal(forecastTotals(source(rows), { from: '2026-05-01', to: '2026-05-31' }, 0, 'spending'), null);
});

test('expects late payments tomorrow, unless they are more than two weeks late', () => {
  const withoutMay = rows.filter(({ name, dateStr }) => name !== 'Employer' || dateStr < '2026-05');
  const income = (day: number) =>
    forecastTotals(source(withoutMay, new Date(2026, 4, day)), { from: '2026-05-01', to: '2026-06-30' }, 0, 'income')!;
  assert.equal(round(income(25)[0]), 2000);
  assert.equal(round(income(25).at(-1)), 4000);
  // It seems to have stopped, and its past payments are not mistaken for other income.
  const stopped = forecastTotals(
    source(withoutMay, new Date(2026, 5, 10)),
    { from: '2026-06-01', to: '2026-06-30' },
    0,
    'income',
  )!;
  assert.equal(stopped.at(-1), 0);
});

test('counts early pay in the next month, including pay that has already arrived', () => {
  const early = source(rows, today, { countsTowards: 'next' });
  // May's pay counts on 1 June, and June's on 1 July.
  const totals = forecastTotals(early, june, 0, 'income')!;
  assert.deepEqual([round(totals[0]), round(totals.at(-1))], [2000, 2000]);
  // The balance changes only when it arrives.
  const { dates, values } = forecastBalance(early, [account('personal', 1000)], '2026-06-30')!;
  const on = (date: string) => values[dates.indexOf(date)];
  assert.ok(on('2026-06-01') < 1000 && on('2026-06-20') - on('2026-06-19') > 1900);
});

test('steps weekly pay by week', () => {
  const weeks = Array.from({ length: 20 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 16 + index * 7)).toISOString().slice(0, 10);
    return row(date, 100, 'Income', { name: 'Employer' });
  });
  const totals = forecastTotals(source([...weeks, ...shopping]), june, 0, 'income')!;
  // Every Friday in June: the 5th, 12th, 19th and 26th.
  assert.equal(round(totals.at(-1)), 400);
});

test('includes savings in the balance only, and cancels transfers between accounts in view', () => {
  const savings = each(month => row(`${month}-12`, -100, 'Savings', { moved: true } as object));
  const transfers = each(month => row(`${month}-13`, -50, 'Transfers', { internalTransfer: true } as object));
  const received = transfers.map(({ dateStr }) =>
    row(dateStr, 50, 'Transfers', { accountId: 'joint', internalTransfer: true } as object),
  );
  const all = source([...rows, ...savings, ...transfers, ...received], today, {}, true);
  assert.equal(round(forecastTotals(all, june, 0, 'spending')!.at(-1)), 1110);
  const both = [account('personal', 1000), account('joint', 500), account('flex', -200)];
  assert.equal(round(forecastBalance(all, both, '2026-06-30')!.values.at(-1)), 1300 + 890 - 100);
});

test('does not count money moved into pots as leaving, because the balance includes them', () => {
  const potted = each(month => row(`${month}-12`, -100, 'Savings', { desc: 'pot_1' }));
  const forecast = forecastBalance(source([...rows, ...potted]), [account('personal', 1000)], '2026-06-30')!;
  assert.equal(round(forecast.values.at(-1)), 1000 + 890);
  assert.equal(forecast.otherPerMonth, -310);
});

test('estimates nothing without enough history or balances', () => {
  const short = rows.filter(({ dateStr }) => dateStr >= '2026-03');
  assert.equal(forecastTotals(source(short), june, 0, 'spending'), null);
  assert.equal(forecastBalance(source(rows), [account('flex', -200)], '2026-06-30'), null);
  const unread = { ...account('joint', 0), balance: null };
  assert.equal(forecastBalance(source(rows), [account('personal', 1000), unread], '2026-06-30'), null);
});

test('expects nothing from a cancelled or paused payment, and does not count it as other spending', () => {
  const spent = (holds = {}) =>
    round(forecastTotals(source(rows, today, {}, false, holds), june, 0, 'spending')!.at(-1));
  const last = rent.at(-1)!.id;
  const usual = spent();
  assert.equal(spent({ [last]: { kind: 'cancelled' } }), usual - 800);
  assert.equal(spent({ [last]: { kind: 'paused' } }), usual - 800);
  assert.equal(spent({ [last]: { kind: 'paused', until: '2026-07-03' } }), usual - 800);
  assert.equal(spent({ [last]: { kind: 'paused', until: '2026-06-20' } }), usual);
});
