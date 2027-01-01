import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyChanges,
  hasRoom,
  isSettingsChange,
  maxQueries,
  noSettings,
  type QueryRule,
  type Settings,
  type SqlFilter,
} from '../shared/settings.ts';
import { dropLocalQueries, readLocalQueries, withLocalQueries } from '../src/sql/local-queries.ts';

const query: QueryRule = { name: 'By month', sql: 'SELECT 1' };
const accepts = (value: unknown) => isSettingsChange({ section: 'queries', key: 'a', value });
const filter: SqlFilter = { name: 'category', label: 'Category', kind: 'column', column: 'category', value: null };

/** Storage that holds what an earlier version saved. */
function browser(queries: unknown) {
  const values = new Map([['atoll-sql-queries', JSON.stringify(queries)]]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

test('accepts saved queries with complete filters', () => {
  assert.ok(accepts(query));
  const filters: SqlFilter[] = [
    filter,
    { name: 'period', label: 'Period', kind: 'period', value: 'last-12-months' },
    { name: 'between', label: 'Dates', kind: 'period', value: '2026-01-01..2026-02-01' },
    { name: 'size', label: 'Size', kind: 'choice', options: ['Big', 'Small'], value: 'Big' },
    { name: 'least', label: 'At least', kind: 'number', value: -1.5 },
    { name: 'search', label: 'Search', kind: 'text', value: '' },
  ];
  assert.ok(accepts({ ...query, filters }));
  for (const wrong of [
    { ...query, name: '' },
    { ...query, sql: '  ' },
    { ...query, sql: 'x'.repeat(20_001) },
    { ...query, filters: [...filters, { ...filter, name: 'seventh' }] },
    { ...query, filters: [filter, filter] },
    { ...query, filters: [{ ...filter, name: 'today' }] },
    { ...query, filters: [filters[1], { ...filter, name: 'period_from' }] },
    { ...query, filters: [{ ...filter, name: "a') --" }] },
    { ...query, filters: [{ ...filter, label: '' }] },
    { ...query, filters: [{ ...filter, column: 'notes' }] },
    { ...query, filters: [{ ...filters[1], value: 'someday' }] },
    { ...query, filters: [{ ...filters[1], value: '2026-02-01..2026-01-01' }] },
    { ...query, filters: [{ ...filters[3], value: 'Medium' }] },
    { ...query, filters: [{ ...filters[4], value: '5' }] },
  ])
    assert.equal(accepts(wrong), false, JSON.stringify(wrong).slice(0, 200));
});

test('has room for only so many queries, and so much text', () => {
  const withQueries = (count: number, sql: string) =>
    applyChanges(
      noSettings.settings,
      Array.from({ length: count }, (_, index) => ({
        section: 'queries' as const,
        key: String(index),
        value: { name: 'x', sql },
      })),
    );
  assert.ok(hasRoom(withQueries(maxQueries, 'SELECT 1')));
  assert.equal(hasRoom(withQueries(maxQueries + 1, 'SELECT 1')), false);
  assert.ok(hasRoom(withQueries(70, 'x'.repeat(20_000))));
  // Counted in bytes, as it is stored.
  assert.equal(hasRoom(withQueries(70, '£'.repeat(20_000))), false);
});

test('moves queries out of the browser, and forgets them only once they are saved', () => {
  const storage = browser([{ id: 'a', ...query }, { id: 'broken' }, null, { id: 'b', name: 'Other', sql: 'SELECT 2' }]);
  const local = readLocalQueries(storage);
  const next = withLocalQueries({ c: query }, local, () => true)!;
  assert.deepEqual(Object.keys(next), ['c', 'a', 'b']);

  // The save failed, so nothing is lost.
  dropLocalQueries(storage, { c: query });
  assert.deepEqual(readLocalQueries(storage), local);

  dropLocalQueries(storage, next);
  assert.deepEqual(readLocalQueries(storage), {});
  assert.equal(
    withLocalQueries(next, readLocalQueries(storage), () => true),
    null,
  );
});

test('moves many queries in rounds, and leaves those without room', () => {
  const large = Array.from({ length: 30 }, (_, index) => ({ id: `q${index}`, name: 'x', sql: 'x'.repeat(20_000) }));
  const local = readLocalQueries(browser(large));
  let queries: Settings['queries'] = {};
  let rounds = 0;
  for (
    let next = withLocalQueries(queries, local, () => true);
    next;
    next = withLocalQueries(queries, local, () => true)
  ) {
    assert.ok(JSON.stringify(next).length - JSON.stringify(queries).length < 400_000);
    queries = next;
    rounds++;
  }
  assert.ok(rounds > 1);
  assert.equal(Object.keys(queries).length, 30);
  assert.equal(withLocalQueries({}, local, next => Object.keys(next).length <= 2)?.q2, undefined);
});

test('ignores anything unreadable in the browser', () => {
  assert.deepEqual(readLocalQueries({ getItem: () => '{' }), {});
  assert.deepEqual(readLocalQueries({ getItem: () => '{}' }), {});
});
