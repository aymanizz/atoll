import assert from 'node:assert/strict';
import test from 'node:test';
import {
  yearRange,
  customPeriod,
  filterByPeriod,
  parsePeriod,
  periodBuckets,
  periodLabel,
  periodRange,
} from '../src/period.ts';

const today = new Date(2026, 11, 24);
const january = '01-01';
const taxYear = '04-06';

test('covers whole months and years, and days up to today', () => {
  const dates = (period: string, date = today) => Object.values(periodRange(period, date, january) ?? {});
  assert.deepEqual(dates('all'), []);
  assert.deepEqual(dates('this-month'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(dates('last-month', new Date(2026, 0, 31)), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(dates('last-30-days'), ['2026-11-25', '2026-12-24']);
  assert.deepEqual(dates('last-12-months'), ['2026-01-01', '2026-12-31']);
  assert.deepEqual(dates('last-12-months', new Date(2026, 1, 28)), ['2025-03-01', '2026-02-28']);
  assert.deepEqual(dates('last-year'), ['2025-01-01', '2025-12-31']);

  const rows = ['2026-11-30', '2026-12-01', '2026-12-24'].map(dateStr => ({ dateStr }));
  assert.equal(filterByPeriod(rows, 'all', today, january).length, 3);
  assert.deepEqual(filterByPeriod(rows, customPeriod('2026-12-01', '2026-11-30'), today, january), rows.slice(0, 2));
});

test('reads typed periods and rejects unclear ones', () => {
  const cases: [string, string | null][] = [
    ['All time', 'all'],
    ['last 12 months', 'last-12-months'],
    ['3d', '2026-12-22..2026-12-24'],
    ['2 weeks', '2026-12-11..2026-12-24'],
    ['3 Months', '2026-09-25..2026-12-24'],
    ['2024', '2024-01-01..2024-12-31'],
    ['2025-02', '2025-02-01..2025-02-28'],
    ['Mar 2025', '2025-03-01..2025-03-31'],
    ['september', '2026-09-01..2026-09-30'],
    ['1 Mar to 15 Apr', '2026-03-01..2026-04-15'],
    ['Nov 2025 - Jan 2026', '2025-11-01..2026-01-31'],
    ['2026-02-03 to 2026-02-05', '2026-02-03..2026-02-05'],
    ['25 dec', '2025-12-25..2025-12-25'],
    ['', null],
    ['0 days', null],
    ['2025-13', null],
    ['2025-02-30', null],
    ['31 feb', null],
    ['marble', null],
    ['Apr 2026 to Mar 2026', null],
  ];
  for (const [text, expected] of cases) assert.equal(parsePeriod(text, today, january), expected, text);
});

test('names whole months and years and otherwise gives the dates', () => {
  const label = (text: string) => periodLabel(parsePeriod(text, today, january)!, today, january);
  assert.equal(periodLabel('last-30-days', today, january), 'Last 30 days');
  assert.equal(label('mar 2025'), 'March 2025');
  assert.equal(label('2024'), '2024');
  assert.equal(label('25 dec'), '25 Dec 2025');
  assert.equal(label('1 mar to 15 apr'), '1 Mar to 15 Apr 2026');
  assert.equal(label('nov 2025 to jan 2026'), '1 Nov 2025 to 31 Jan 2026');
});

test('reads periods to come only where they are allowed', () => {
  assert.equal(parsePeriod('next 2 weeks', today, january), null);
  assert.equal(parsePeriod('next 2 weeks', today, january, true), '2026-12-25..2027-01-07');
  assert.equal(parsePeriod('next 2 months', today, january, true), '2026-12-25..2027-02-24');
  assert.equal(parsePeriod('Next 3 months', today, january, true), 'next-3-months');
  assert.deepEqual(periodRange('next-3-months', today, january), { from: '2026-12-25', to: '2027-03-24' });
});

test('splits up to 10 weeks into weeks from Monday and longer periods into months', () => {
  const keys = (from: string, to: string) => periodBuckets({ from, to }).map(({ key, to }) => [key, to]);
  assert.deepEqual(keys('2026-12-03', '2026-12-15'), [
    ['2026-12-03', '2026-12-06'],
    ['2026-12-07', '2026-12-13'],
    ['2026-12-14', '2026-12-15'],
  ]);
  assert.deepEqual(keys('2026-10-15', '2026-12-24'), [
    ['2026-10', '2026-10-31'],
    ['2026-11', '2026-11-30'],
    ['2026-12', '2026-12-24'],
  ]);
});

test('starts years on the date chosen', () => {
  const dates = (date: Date, yearStart: string, offset = 0) => Object.values(yearRange(date, yearStart, offset));
  assert.deepEqual(dates(today, january), ['2026-01-01', '2026-12-31']);
  assert.deepEqual(dates(new Date(2026, 3, 5), taxYear), ['2025-04-06', '2026-04-05']);
  assert.deepEqual(dates(new Date(2026, 3, 6), taxYear), ['2026-04-06', '2027-04-05']);
  assert.deepEqual(dates(today, taxYear, -1), ['2025-04-06', '2026-04-05']);
  assert.deepEqual(dates(new Date(2028, 0, 1), '03-01'), ['2027-03-01', '2028-02-29']);
  assert.deepEqual(periodRange('last-year', today, taxYear), { from: '2025-04-06', to: '2026-04-05' });
});

test('names and reads years that span two calendar years', () => {
  const chosen = parsePeriod('2025/26', today, taxYear);
  assert.equal(chosen, '2025-04-06..2026-04-05');
  assert.equal(parsePeriod('2025/2026', today, taxYear), chosen);
  assert.equal(periodLabel(chosen!, today, taxYear), '2025/26');
  // The same dates are not a year to someone else.
  assert.equal(periodLabel(chosen!, today, january), '6 Apr 2025 to 5 Apr 2026');
  assert.equal(parsePeriod('2025/27', today, taxYear), null);
  assert.equal(parsePeriod('2025/26', today, january), null);
  assert.equal(periodLabel(parsePeriod('2025', today, taxYear)!, today, taxYear), '2025');
});
