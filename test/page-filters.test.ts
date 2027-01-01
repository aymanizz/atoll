import assert from 'node:assert/strict';
import test from 'node:test';
import { isSettingsChange, type PageItem, type SqlFilter, type SqlWidgetRule } from '../shared/settings.ts';
import { withItems } from '../src/page-layout.ts';
import { canShareFilters, commonFilters, pageValues, withLabels } from '../src/sql/page-filters.ts';

const period = (value: string): SqlFilter => ({ name: 'period', label: 'Period', kind: 'period', value });
const size = (options: string[]): SqlFilter => ({
  name: 'size',
  label: 'Size',
  kind: 'choice',
  options,
  value: options[0],
});
const widget = (...filters: SqlFilter[]): SqlWidgetRule => ({
  name: 'Mine',
  queries: [{ name: '', sql: 'SELECT 1' }],
  filters,
  show: 'figure',
});
const on = (...ids: string[]): PageItem[] => ids.map(id => ({ id, width: 'half' }));

test('finds filters that widgets on the page have in common, as the first has them', () => {
  const widgets = {
    a: widget(period('this-month'), size(['Big', 'Small'])),
    b: widget(size(['Small', 'Big']), period('last-month')),
    c: widget({ name: 'top', label: 'Top', kind: 'number', value: 5 }),
  };
  assert.deepEqual(commonFilters(on('b', 'due', 'c', 'a'), widgets), widgets.b.filters);
  // Widgets on other pages do not count.
  assert.deepEqual(commonFilters(on('a', 'c'), widgets), []);
  assert.equal(canShareFilters(on('a', 'c'), widgets), true);
  assert.equal(canShareFilters(on('a', 'due'), widgets), false);
});

test('keeps filters apart when they share a name but not their values', () => {
  const text: SqlFilter = { name: 'period', label: 'Period', kind: 'text', value: '' };
  const column = (name: 'category' | 'type'): SqlFilter => ({
    name: 'what',
    label: 'What',
    kind: 'column',
    column: name,
    value: null,
  });
  const widgets = {
    a: widget(period('this-month'), size(['Big', 'Small']), column('category')),
    b: widget(text, size(['Big', 'Medium']), column('type')),
  };
  assert.deepEqual(commonFilters(on('a', 'b'), widgets), []);
  // Another with the same one shares it, and the one that differs is left alone.
  const more = { ...widgets, c: widget(period('all')) };
  const common = commonFilters(on('b', 'a', 'c'), more);
  assert.deepEqual(common, [period('this-month')]);
  assert.deepEqual(pageValues(more.b.filters!, common, {}), {});
});

test('sets every widget to the value at the top, even when it starts with another', () => {
  const common = [period('this-month')];
  assert.deepEqual(pageValues([period('all'), size(['Big'])], common, {}), { period: 'this-month' });
  assert.deepEqual(pageValues([period('all')], common, { period: 'last-month' }), { period: 'last-month' });
  // One remembered from before the filter changed.
  assert.deepEqual(pageValues([period('all')], common, { period: 7 }), { period: 'this-month' });
});

test('a page keeps its filters at the top when its widgets change', () => {
  const rule = { name: 'Food', items: [], sharedFilters: true as const };
  const page = withItems('food', rule, on('a'));
  assert.equal(page.sharedFilters, true);
  assert.equal(withItems('overview', { ...rule, name: '' }, on('a')).sharedFilters, true);
  assert.ok(isSettingsChange({ section: 'pages', key: 'food', value: page }));
  assert.equal(isSettingsChange({ section: 'pages', key: 'food', value: { ...page, sharedFilters: 'yes' } }), false);
});

test('a page shows or hides the label of a filter, whatever its widget does', () => {
  const hidden: SqlFilter = { ...size(['Big']), hideLabel: true };
  const filters = [period('all'), hidden];
  assert.deepEqual(withLabels(filters), filters);
  assert.deepEqual(withLabels(filters, { period: false, size: true }), [
    { ...period('all'), hideLabel: true },
    size(['Big']),
  ]);
});

test('a page keeps which labels are shown when its widgets change', () => {
  const filterLabels = { period: false };
  const page = withItems('food', { name: 'Food', items: [], sharedFilters: true, filterLabels }, on('a'));
  assert.deepEqual(page.filterLabels, filterLabels);
  const saves = (labels: unknown) =>
    isSettingsChange({ section: 'pages', key: 'food', value: { ...page, filterLabels: labels } });
  assert.ok(saves(filterLabels));
  for (const labels of [{ period: 'no' }, { 'Not a name': true }, [true], null]) assert.equal(saves(labels), false);
});
