import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChanges, isSettingsChange, noSettings, type Settings, type SqlFilter } from '../shared/settings.ts';
import { readPage, withoutWidget } from '../src/page-layout.ts';
import { readChoices, storeChoices, withoutDefaults } from '../src/sql/stored-choices.ts';

const query = { name: '', sql: 'SELECT 1' };
const widget = { name: 'By month', queries: [query], show: 'chart' };
const change = (value: unknown) => ({ section: 'sqlWidgets' as const, key: 'a', value });
const filter: SqlFilter = { name: 'size', label: 'Size', kind: 'choice', options: ['Big', 'Small'], value: 'Big' };

test('accepts complete widgets made from queries', () => {
  for (const right of [
    widget,
    { ...widget, description: 'For the week.', accounts: ['joint'], filters: [filter], plain: true },
    { ...widget, queries: [query, { ...query, name: 'Income', line: true }], summary: true },
    { ...widget, queries: Array(4).fill(query), show: 'figure' },
  ])
    assert.ok(isSettingsChange(change(right)), JSON.stringify(right));
  for (const wrong of [
    { ...widget, name: '' },
    { ...widget, queries: [] },
    { ...widget, queries: Array(5).fill(query) },
    { ...widget, queries: [{ ...query, sql: ' ' }] },
    { ...widget, queries: [{ ...query, line: false }] },
    { ...widget, show: 'pie' },
    { ...widget, summary: true },
    { ...widget, queries: [query, query], show: 'figure', summary: true },
    { ...widget, accounts: [] },
    { ...widget, filters: [filter, filter] },
  ])
    assert.equal(isSettingsChange(change(wrong)), false, JSON.stringify(wrong));
});

test('adds queries and SQL widgets to settings from before there were any', () => {
  const { queries: _, sqlWidgets: __, ...earlier } = noSettings.settings;
  const saved = applyChanges(earlier as Settings, [change(widget)]);
  assert.deepEqual(saved.queries, {});
  assert.deepEqual(saved.sqlWidgets, { a: widget });
});

test('a page shows SQL widgets until they are deleted', () => {
  const page = { name: 'Mine', items: [{ id: 'a', width: 'half' as const }] };
  assert.equal(readPage('mine', page, ['a']).length, 1);
  assert.equal(readPage('mine', page, []).length, 0);
  assert.deepEqual(withoutWidget({ mine: page }, 'a').mine.items, []);
});

test('a browser remembers what was picked in the filters of each widget', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
  storeChoices(storage, 'a', withoutDefaults([filter], { size: 'Small', gone: 'x' }));
  storeChoices(storage, 'b', { search: 'tea' });
  assert.deepEqual(readChoices(storage, 'a'), { size: 'Small' });
  // Going back to where the filter starts leaves it to follow the widget.
  storeChoices(storage, 'a', withoutDefaults([filter], { size: 'Big' }));
  assert.deepEqual(readChoices(storage, 'a'), {});
  assert.deepEqual(readChoices(storage, 'b'), { search: 'tea' });
  assert.deepEqual(readChoices({ ...storage, getItem: () => '{' }, 'a'), {});
});
