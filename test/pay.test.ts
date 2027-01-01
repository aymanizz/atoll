import assert from 'node:assert/strict';
import test from 'node:test';
import { isPayRule, type PayRule } from '../shared/settings.ts';
import type { Transaction } from '../shared/snapshot.ts';
import { accountTransactions, monthlyBreakdown } from '../src/dashboard-data.ts';
import { monthDetails } from '../src/month-details.ts';
import { countPay, nextPay, paySources, possiblePayers } from '../src/pay.ts';
import { comparePeriods } from '../src/period-comparison.ts';

let nextId = 0;
const row = (dateStr: string, pounds: number, fields: Partial<Transaction> = {}): Transaction => ({
  id: `personal:${nextId++}`,
  accountId: 'personal',
  kind: 'movement',
  dateStr,
  timeStr: '',
  name: 'Employer',
  desc: '',
  category: 'Income',
  type: 'Bank transfer',
  emoji: '',
  notes: '',
  amountPence: pounds * 100,
  ...fields,
});
const pays = (dates: string[], fields?: Partial<Transaction>, pounds = 1000) =>
  dates.map(date => row(date, pounds, fields));
const rule = (changes: Partial<PayRule> = {}): PayRule => ({
  name: 'Employer',
  frequency: 'auto',
  countsTowards: 'arrival',
  ...changes,
});
const day = (date: Date) => [date.getMonth() + 1, date.getDate()];
const schedule = (dates: string[]) => {
  const [source] = paySources(pays(dates), {});
  return [source.frequency, ...day(source.next)];
};

test('works out weekly, fortnightly, four-weekly and monthly pay', () => {
  assert.deepEqual(schedule(['2026-12-04', '2026-12-11', '2026-12-18']), ['Weekly', 12, 25]);
  assert.deepEqual(schedule(['2026-11-20', '2026-12-04', '2026-12-18']), ['Every 2 weeks', 1, 1]);
  assert.deepEqual(schedule(['2026-09-25', '2026-10-23', '2026-11-20', '2026-12-18']), ['Every 4 weeks', 1, 15]);
  assert.deepEqual(schedule(['2026-09-28', '2026-10-28', '2026-11-26']), ['Monthly', 12, 28]);
  assert.deepEqual(schedule(['2026-10-01', '2026-11-02', '2026-12-01']), ['Monthly', 1, 1]);
  // Weekends move pay for the 1st into the month before.
  assert.deepEqual(schedule(['2026-07-31', '2026-09-01', '2026-10-01', '2026-10-30', '2026-12-01']), ['Monthly', 1, 1]);
});

test('finds the main payer unless the user chooses others', () => {
  const months = ['2026-09-28', '2026-10-28', '2026-11-27'];
  const rows = [
    ...pays(months),
    row('2026-11-10', 9),
    ...pays(months, { name: 'Lodger' }, 300),
    ...pays(months, { name: 'Friend', category: 'Transfers' }, 5000),
    ...pays(months, { name: 'Shop', category: 'Shopping' }, 9000),
  ];
  const names = (rules: Record<string, PayRule>) => paySources(rows, rules).map(({ name }) => name);
  assert.deepEqual(names({}), ['Employer']);
  // Small payments such as expenses do not change the schedule.
  assert.deepEqual(day(paySources(rows, {})[0].last), [11, 27]);
  assert.deepEqual(names({ friend: rule(), lodger: rule() }), ['Friend', 'Lodger']);
  assert.deepEqual(names({ employer: rule({ frequency: 'never' }) }), ['Lodger']);
  assert.equal(paySources(rows, { employer: rule({ frequency: 'Weekly' }) })[0].frequency, 'Weekly');
  assert.deepEqual(
    possiblePayers(rows).map(({ name }) => name),
    ['Employer', 'Friend', 'Lodger'],
  );
});

test('expects the soonest pay, says when it is late and forgets payers that stopped', () => {
  const sources = paySources(
    [
      ...pays(['2026-09-28', '2026-10-28', '2026-11-28']),
      ...pays(['2026-12-04', '2026-12-11', '2026-12-18'], { name: 'Second job' }),
      ...pays(['2026-05-28', '2026-06-28', '2026-07-28'], { name: 'Old job' }),
    ],
    { employer: rule(), 'second job': rule(), 'old job': rule() },
  );
  const expected = (date: Date) => {
    const pay = nextPay(sources, date);
    return pay && [pay.name, ...day(pay.next), pay.late];
  };
  assert.deepEqual(expected(new Date(2026, 11, 24)), ['Second job', 12, 25, false]);
  assert.deepEqual(expected(new Date(2026, 11, 27)), ['Second job', 12, 25, true]);
  assert.equal(expected(new Date(2027, 2, 1)), null);
});

test('counts late monthly pay in the month it is for on every page', () => {
  const rows = [
    ...pays(['2025-11-28', '2025-12-29', '2026-01-28', '2026-02-27', '2026-04-01', '2026-04-28']),
    row('2026-04-10', -400, { category: 'Bills', name: 'Landlord' }),
  ];
  const months = (rules: Record<string, PayRule>) => {
    const counted = accountTransactions(countPay(rows, paySources(rows, rules)), 'all');
    return {
      counted,
      income: Object.fromEntries(monthlyBreakdown(counted, counted, false).map(month => [month.ymKey, month.income])),
    };
  };
  assert.equal(months({}).income['2026-01'], 1000);
  assert.equal(months({}).income['2026-04'], 2000);

  const { counted, income } = months({ employer: rule({ countsTowards: 'next' }) });
  assert.deepEqual(income, {
    '2025-12': 1000,
    '2026-01': 1000,
    '2026-02': 1000,
    '2026-03': 1000,
    '2026-04': 1000,
    '2026-05': 1000,
  });
  const february = monthDetails(counted, '2026-02', new Date(2026, 3, 30), false);
  assert.deepEqual([february.income, february.earlyPay, february.laterPay], [1000, 1000, 1000]);
  // Pay for the month counts from its first day, and pay for the next month is left out.
  const april = monthDetails(counted, '2026-04', new Date(2026, 3, 29), false);
  assert.deepEqual([april.income, april.net, april.earlyPay, april.laterPay], [1000, 600, 0, 1000]);
  const longer = [...counted, ...accountTransactions([row('2025-01-01', -1)], 'all')];
  const year = comparePeriods(
    longer,
    { from: '2026-01-01', to: '2026-12-31' },
    'last-year',
    new Date(2026, 3, 29),
    false,
    'income',
  );
  assert.deepEqual([year.current, year.previous], [4000, 0]);

  // The day of the month means nothing for weekly pay.
  const weekly = pays(['2026-12-11', '2026-12-18', '2026-12-25']);
  const sources = paySources(weekly, { employer: rule({ countsTowards: 'next' }) });
  assert.ok(countPay(weekly, sources).every(({ countsOn }) => countsOn === undefined));
});

test('accepts only complete saved pay choices', () => {
  assert.ok(isPayRule(rule()));
  assert.ok(isPayRule(rule({ frequency: 'Every 2 weeks' })));
  for (const value of [null, 'auto', { ...rule(), frequency: 'Daily' }, { ...rule(), countsTowards: undefined }]) {
    assert.equal(isPayRule(value), false);
  }
});
