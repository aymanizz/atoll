import assert from 'node:assert/strict';
import test from 'node:test';
import type { SqlFilter } from '../shared/settings.ts';
import { chosenValue, filterValues, missingNames, suggestFilter, usedNames } from '../src/sql/filters.ts';

const dates = { today: new Date(2026, 2, 10), yearStart: '01-01' };
const size: SqlFilter = { name: 'size', label: 'Size', kind: 'choice', options: ['Big', 'Small'], value: 'Big' };
const period: SqlFilter = { name: 'period', label: 'Period', kind: 'period', value: 'this-month' };

test('finds names in a query, but not in strings or comments', () => {
  assert.deepEqual(usedNames('SELECT $one, $Two FROM t WHERE x = $one'), ['one', 'two']);
  const ignored = [
    "SELECT '$no', 'it''s $no', E'\\'$no'",
    'SELECT "$no"',
    'SELECT 1 -- $no',
    'SELECT /* $no\n $no */ 1',
    'SELECT $$ $no $$',
    'SELECT $tag$ $no $tag$',
    'SELECT $1, a$no',
  ];
  for (const sql of ignored) {
    assert.deepEqual(usedNames(sql), [], sql);
    assert.deepEqual(usedNames(`${sql}\n, $yes`), ['yes'], sql);
  }
});

test('says which names have no filter', () => {
  const sql = 'SELECT $today, $period_from, $size, $other';
  assert.deepEqual(missingNames([sql, 'SELECT $other, $more'], [period, size]), ['other', 'more']);
});

test('works out values from the filters and what was picked', () => {
  assert.deepEqual(filterValues([period, size], { size: 'Small' }, dates), {
    today: { type: 'date', value: '2026-03-10' },
    period_from: { type: 'date', value: '2026-03-01' },
    period_to: { type: 'date', value: '2026-03-31' },
    size: { type: 'text', value: 'Small' },
  });
  const all = filterValues([period], { period: 'all' }, dates);
  assert.deepEqual(all.period_from, { type: 'date', value: null });
  assert.deepEqual(all.period_to, { type: 'date', value: null });
});

test('goes back to the starting value when a choice no longer fits', () => {
  assert.equal(chosenValue(size, { size: 'Small' }), 'Small');
  assert.equal(chosenValue(size, { size: 'Medium' }), 'Big');
  assert.equal(chosenValue(size, { size: null }), 'Big');
  const category: SqlFilter = {
    name: 'category',
    label: 'Category',
    kind: 'column',
    column: 'category',
    value: 'Bills',
  };
  // All is a choice too.
  assert.equal(chosenValue(category, { category: null }), null);
});

test('suggests a filter from its name', () => {
  assert.deepEqual(suggestFilter('pay_dates_to'), {
    name: 'pay_dates',
    label: 'Pay dates',
    kind: 'period',
    value: 'last-12-months',
  });
  assert.equal(suggestFilter('merchant').kind, 'column');
  assert.equal(suggestFilter('search').kind, 'text');
});
