import assert from 'node:assert/strict';
import test from 'node:test';
import { isSqlWidgetRule, type SqlFilter } from '../shared/settings.ts';
import { mergeResults, valueColumns } from '../src/sql/results.ts';
import { seriesPlaces, shownQueries, widgetViews } from '../src/sql/views.ts';

const queries = (...views: (string | undefined)[]) =>
  views.map(view => ({ name: '', sql: 'SELECT 1', ...(view && { view }) }));

test('switches between views, with queries outside them in each', () => {
  const rule = { queries: queries('Out', 'In', undefined, 'Out') };
  assert.deepEqual(widgetViews(rule), ['Out', 'In']);
  assert.deepEqual(shownQueries(rule, 'Out'), [0, 2, 3]);
  assert.deepEqual(shownQueries(rule, 'In'), [1, 2]);
  // Nothing was picked, or the view was renamed.
  assert.deepEqual(shownQueries(rule, null), [0, 2, 3]);
  assert.deepEqual(shownQueries(rule, 'Gone'), [0, 2, 3]);
});

test('shows everything together without two views', () => {
  for (const rule of [{ queries: queries(undefined, undefined) }, { queries: queries('Out', undefined) }]) {
    assert.deepEqual(widgetViews(rule), []);
    assert.deepEqual(shownQueries(rule, 'Out'), [0, 1]);
  }
});

test('keeps a summary in every view', () => {
  const rule = { queries: queries('Out', 'In', 'Out'), summary: true as const };
  assert.deepEqual(widgetViews(rule), ['In', 'Out']);
  assert.deepEqual(shownQueries(rule, 'In'), [0, 1]);
});

test('a series keeps its colour when it is shown alone', () => {
  const fields = ['month', 'in_gbp', 'note', 'out_gbp'].map(name => ({
    name,
    numeric: name.endsWith('gbp'),
    dateOnly: false,
    temporal: false,
  }));
  const result = { columns: fields, rows: [['2026-03', 1, 'x', 2]], truncated: false };
  const colors = (firstSeries?: number) =>
    valueColumns(mergeResults([{ result, name: '', line: false, firstSeries }], false)).map(({ color }) => color);
  assert.deepEqual(colors(), [0, 1]);
  assert.deepEqual(colors(2), [2, 3]);
});

test('accepts views and filters without a label on show', () => {
  const filter: SqlFilter = { name: 'period', label: 'Period', kind: 'period', value: 'all', hideLabel: true };
  const rule = { name: 'Mine', show: 'chart', queries: queries('Out', 'In'), filters: [filter] };
  assert.ok(isSqlWidgetRule(rule));
  assert.equal(isSqlWidgetRule({ ...rule, filters: [{ ...filter, hideLabel: 'yes' }] }), false);
  assert.equal(isSqlWidgetRule({ ...rule, queries: [{ name: '', sql: 'SELECT 1', view: '' }] }), false);
});

test('a name has the same colour in every view', () => {
  const column = (name: string, numeric = true) => ({ name, numeric, dateOnly: false, temporal: false });
  const result = { columns: [column('month', false), column('spent_gbp')] };
  const named = (name: string, view?: string) => ({ name, sql: 'SELECT 1', ...(view && { view }) });
  const views = [named('In', 'Month'), named('Out', 'Month'), named('In', 'Day'), named('Out', 'Day')];
  const results = views.map(() => result);
  assert.deepEqual(seriesPlaces({ queries: views }, results), [0, 1, 0, 1]);
  // Shown together, two with the same name have to differ.
  assert.deepEqual(seriesPlaces({ queries: [named('In'), named('In'), named('')] }, results.slice(1)), [0, 1, 2]);
  assert.deepEqual(seriesPlaces({ queries: views, summary: true }, results), [0, 0, 1, 0]);
});
