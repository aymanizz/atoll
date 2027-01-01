import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarWeeks } from '../src/payment-calendar.ts';
import { dateKey } from '../src/period.ts';

const ends = (today: Date, days: number) => {
  const weeks = calendarWeeks(today, days);
  assert.ok(weeks.every(week => week.length === 7 && week[0].getDay() === 1));
  return [weeks.length, dateKey(weeks[0][0]), dateKey(weeks.at(-1)![6])];
};

test('covers today and the last day in whole weeks from Monday', () => {
  assert.deepEqual(ends(new Date(2026, 11, 29), 30), [5, '2026-12-28', '2027-01-31']);
  // From a Monday, and from a Sunday.
  assert.deepEqual(ends(new Date(2026, 11, 28), 30), [5, '2026-12-28', '2027-01-31']);
  assert.deepEqual(ends(new Date(2027, 0, 3), 30), [6, '2026-12-28', '2027-02-07']);
});

test('has each day once when the clocks change', () => {
  const days = calendarWeeks(new Date(2027, 2, 20), 30)
    .flat()
    .map(dateKey);
  assert.equal(new Set(days).size, days.length);
  assert.equal(days.includes('2027-03-28'), true);
});
