import assert from 'node:assert/strict';
import test from 'node:test';
import { monthPace } from '../src/month-pace.ts';

const row = (dateStr: string, pounds: number, fields = {}) => ({
  dateStr,
  category: 'Shopping',
  amountPence: pounds * 100,
  ...fields,
});

test('compares running spending with the median of full months', () => {
  const pace = monthPace(
    [
      // The first month may be incomplete, so it is not used.
      row('2025-10-20', -9999),
      row('2025-11-02', -100),
      row('2025-12-02', -300),
      row('2025-12-31', -50),
      row('2026-01-05', -200),
      row('2026-02-01', -40),
      row('2026-02-03', -60),
      row('2026-02-03', 500, { category: 'Income' }),
      row('2026-02-04', 30),
    ],
    new Date(2026, 1, 4),
    false,
  );
  // The refund on the 4th is taken off spending. The income on the 3rd is not.
  assert.deepEqual(pace.spent, [40, 40, 100, 70]);
  assert.equal(pace.monthsUsed, 3);
  assert.equal(pace.usual!.length, 28);
  assert.deepEqual(pace.usual!.slice(0, 5), [0, 100, 100, 100, 200]);
  assert.equal(pace.usual!.at(-1), 200);
});

test('counts the end of longer months on the last day and months without spending as zero', () => {
  const rows = [row('2025-10-01', -1), row('2025-12-31', -300), row('2026-01-31', -300)];
  const { usual } = monthPace(rows, new Date(2026, 1, 1), false);
  assert.equal(usual![26], 0);
  assert.equal(usual![27], 300);

  const quiet = monthPace(rows, new Date(2026, 3, 1), false);
  assert.equal(quiet.monthsUsed, 5);
  assert.equal(quiet.usual!.at(-1), 0);
});

test('leaves out saved money and matched Flex entries, and uses at most 12 months', () => {
  const rows = [
    row('2024-01-01', -1),
    row('2026-03-01', -10),
    row('2026-03-01', -20, { moved: true }),
    row('2026-03-01', -40, { internalTransfer: true }),
  ];
  const today = new Date(2026, 2, 1);
  assert.deepEqual(monthPace(rows, today, true).spent, [10]);
  assert.deepEqual(monthPace(rows, today, false).spent, [50]);
  assert.equal(monthPace(rows, today, true).monthsUsed, 12);
});

test('has no usual month without three full months of history', () => {
  const pace = monthPace([row('2026-01-01', -5), row('2026-03-02', -5)], new Date(2026, 3, 2), false);
  assert.deepEqual(pace, { spent: [0, 0], usual: null, monthsUsed: 2 });
  assert.deepEqual(monthPace([], new Date(2026, 3, 1), false), { spent: [0], usual: null, monthsUsed: 0 });
});
