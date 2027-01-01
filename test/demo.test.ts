import assert from 'node:assert/strict';
import test from 'node:test';
import { answer, settingsKey } from '../demo/api.ts';
import { startingSettings } from '../demo/food-page.ts';
import { isSettingsChange, type SavedSettings } from '../shared/settings.ts';
import type { DemoSnapshot } from '../shared/snapshot.ts';
import { readPage } from '../src/page-layout.ts';
import { bindNames, filterValues, missingNames } from '../src/sql/filters.ts';
import { commonFilters } from '../src/sql/page-filters.ts';
import { projectTransactions } from '../src/sql/schema.ts';
import { demoTransactions } from '../worker/demo.ts';
import { database } from './database.ts';

function memoryStorage(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const rename = JSON.stringify([{ section: 'categoryNames', key: 'a', value: 'Hobbies' }]);

test('the demo answers with made-up transactions and keeps settings in the browser', async () => {
  const storage = memoryStorage();
  const saved = await answer('/api/settings', { method: 'POST', body: rename }, storage).json();
  assert.equal((saved as SavedSettings).revision, 1);

  const snapshot = (await answer('/api/transactions', {}, storage).json()) as DemoSnapshot;
  assert.equal(snapshot.source, 'demo');
  assert.ok(snapshot.transactions.length > 500);
  assert.deepEqual(snapshot.settings.settings.categoryNames, { a: 'Hobbies' });
  assert.equal(snapshot.settings.revision, 1);
});

test('the demo keeps widgets and pages that people make', async () => {
  const storage = memoryStorage();
  const widget = {
    name: '',
    measure: 'spending',
    covers: 'except',
    categories: [],
    period: 'this-month',
    show: 'figure',
  };
  const page = { name: 'Fruit', items: [{ id: 'mine', width: 'half' }] };
  const body = JSON.stringify([
    { section: 'widgets', key: 'mine', value: widget },
    { section: 'pages', key: 'fruit', value: page },
  ]);
  assert.equal(answer('/api/settings', { method: 'POST', body }, storage).status, 200);

  const { settings } = ((await answer('/api/transactions', {}, storage).json()) as DemoSnapshot).settings;
  assert.deepEqual(settings.widgets.mine, widget);
  assert.deepEqual(settings.pages.fruit, page);
  // Its own page stays too.
  assert.equal(settings.pages.food.name, 'Food');
});

test('the demo has no Monzo connection and refuses anything unexpected', () => {
  const storage = memoryStorage();
  assert.equal(answer('/api/monzo/connect', { method: 'POST' }, storage).status, 404);
  assert.equal(answer('/api/transactions', { method: 'POST' }, storage).status, 404);
  assert.equal(answer('/api/settings', { method: 'POST', body: '[{"section":"other"}]' }, storage).status, 400);
  assert.equal(answer('/api/settings', { method: 'POST', body: 'not JSON' }, storage).status, 400);
  assert.equal(storage.getItem(settingsKey), null);
});

test('the demo still works when stored settings are damaged or cannot be saved', async () => {
  const damaged = memoryStorage({ [settingsKey]: '{"revision":"x"' });
  assert.equal(answer('/api/transactions', {}, damaged).status, 200);

  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error('Full');
    },
  };
  assert.equal(answer('/api/settings', { method: 'POST', body: rename }, full).status, 200);
  const snapshot = (await answer('/api/transactions', {}, full).json()) as DemoSnapshot;
  assert.deepEqual(snapshot.settings.settings.categoryNames, { a: 'Hobbies' });
});

test('the demo starts with a page whose widgets all have something to show', async () => {
  const { settings } = startingSettings;
  for (const section of ['widgets', 'sqlWidgets', 'pages'] as const)
    for (const [key, value] of Object.entries(settings[section]))
      assert.ok(isSettingsChange({ section, key, value }), `${section} ${key}`);
  const { items } = settings.pages.food;
  const ids = [...Object.keys(settings.widgets), ...Object.keys(settings.sqlWidgets)];
  assert.deepEqual(readPage('food', settings.pages.food, ids), items);
  assert.deepEqual(
    ids.filter(id => !items.some(item => item.id === id)),
    [],
  );
  assert.deepEqual(
    commonFilters(items, settings.sqlWidgets).map(({ name }) => name),
    ['period'],
  );

  // On the first of a month, and late in one.
  for (const day of ['2026-10-01', '2026-10-28']) {
    const today = new Date(`${day}T12:00:00Z`);
    const run = await database();
    const rows = projectTransactions(demoTransactions(today).transactions);
    const text = (value: unknown) => (value == null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`);
    run.insert(
      rows.map(row => `(${Object.values(row).map(text).join()})`),
      Object.keys(rows[0]),
    );
    for (const [id, { queries, filters = [] }] of Object.entries(settings.sqlWidgets)) {
      assert.deepEqual(
        missingNames(
          queries.map(({ sql }) => sql),
          filters,
        ),
        [],
      );
      for (const period of ['last-12-months', 'this-month', 'all']) {
        const values = filterValues(filters, { period }, { today, yearStart: '01-01' });
        for (const { sql } of queries) {
          const result = run(bindNames(sql), ['personal', 'joint'], values);
          // A month that has just started can be empty.
          if (period !== 'this-month') assert.ok(result.length > 0, `${id} ${period} ${day}`);
          if (period === 'last-12-months') assert.ok(!Object.values(result[0]).includes(null), `${id} ${day}`);
        }
      }
    }
  }
});
