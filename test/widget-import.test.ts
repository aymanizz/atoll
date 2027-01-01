import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { startingSettings } from '../demo/food-page.ts';
import { isSettingsChange } from '../shared/settings.ts';
import { widgetJsonSchema } from '../shared/widget-schema.ts';
import { widgetSchemaAddress, widgetSchemaPath } from '../shared/widget-schema-address.ts';
import { exampleWidgets, widgetPrompt } from '../src/widget-guide.ts';
import { checkWidget, readWidgetText } from '../src/widget-import.ts';
import { bindNames, filterValues } from '../src/sql/filters.ts';
import { database } from './database.ts';

const categories = [
  { key: 'Eating out', name: 'Eating out' },
  { key: 'category_1', name: 'Hobbies' },
];

const problemsOf = (value: unknown) => {
  const checked = checkWidget(value, categories);
  return 'problems' in checked ? checked.problems.join('\n') : '';
};

test('the examples in the prompt are widgets that can be added', async () => {
  const form = checkWidget(exampleWidgets.form, categories);
  const sql = checkWidget(exampleWidgets.sql, categories);
  assert.ok('widget' in form && 'widget' in sql && sql.widget.kind === 'sql');
  assert.ok(isSettingsChange({ section: 'widgets', key: 'a', value: form.widget.rule }));
  assert.ok(isSettingsChange({ section: 'sqlWidgets', key: 'a', value: sql.widget.rule }));
  const run = await database();
  const today = new Date('2026-12-24T12:00:00Z');
  const values = filterValues(sql.widget.rule.filters ?? [], {}, { today, yearStart: '01-01' });
  for (const query of sql.widget.rule.queries) assert.deepEqual(run(bindNames(query.sql), ['personal'], values), []);
});

test('the prompt has the wish, or asks for one', () => {
  const prompt = widgetPrompt('Trains each month', { categories, schema: null });
  assert.match(prompt, /Trains each month/);
  assert.match(prompt, /amount_pence/);
  // Queries read categories by the names shown.
  assert.match(prompt, /"Hobbies"/);
  assert.doesNotMatch(prompt, /category_1/);
  assert.match(widgetPrompt('', { categories, schema: null }), /ask me what I want/);
});

test('finds the widget in an answer with words around it', () => {
  const answer = `Here it is:\n\n\`\`\`json\n${JSON.stringify(exampleWidgets.form)}\n\`\`\`\nEnjoy!`;
  assert.ok('widget' in readWidgetText(answer, categories));
  for (const text of ['', 'Sorry, I cannot.', '{"name": "Half', '[1, 2]', '} {']) {
    assert.ok('problems' in readWidgetText(text, categories), text);
  }
});

test('takes categories as shown, and leaves out accounts and unknown fields', () => {
  const checked = checkWidget(
    {
      ...exampleWidgets.form,
      categories: ['hobbies'],
      accounts: ['joint'],
      colour: 'red',
      plain: false,
      description: '',
    },
    categories,
  );
  assert.ok('widget' in checked);
  assert.deepEqual(checked.widget.rule, { ...exampleWidgets.form, categories: ['category_1'] });
});

test('says what is wrong with a widget', () => {
  const { form, sql } = exampleWidgets;
  const filter = sql.filters[0];
  const cases: [object, RegExp][] = [
    [{ ...form, measure: 'money' }, /"measure" has to be/],
    [{ ...form, measure: 'income' }, /cannot have "categories"/],
    [{ ...form, categories: ['Trains'] }, /No category is called "Trains".*Hobbies/],
    [{ ...form, categories: [], covers: 'only' }, /at least one/],
    [{ ...form, period: 'all' }, /"compareWith"/],
    [{ ...form, show: 'pie' }, /"show" has to be/],
    [{ ...sql, name: '' }, /needs a "name"/],
    [{ ...sql, queries: [] }, /1 to 4/],
    [{ ...sql, queries: [{ sql: ' ' }] }, /Query 1 needs "sql"/],
    [{ ...sql, filters: [filter] }, /No filter gives a value to \$category/],
    [{ ...sql, filters: [...sql.filters, filter] }, /same name/],
    [{ ...sql, filters: [{ ...filter, value: 'soon' }] }, /"period" needs a "value"/],
    [{ ...sql, filters: [{ ...filter, kind: 'date' }] }, /needs a "kind"/],
    [{ ...sql, show: 'figure', summary: true }, /"summary" needs/],
  ];
  for (const [value, reason] of cases) assert.match(problemsOf(value), reason);
  for (const value of [null, 3, [], 'text']) assert.match(problemsOf(value), /one JSON object/);
});

test('the published schema agrees with the dashboard about what a widget looks like', () => {
  // Read back from JSON, as an editor does.
  const schema = z.fromJSONSchema(JSON.parse(JSON.stringify(widgetJsonSchema())));
  const { form, sql } = exampleWidgets;
  const { widgets, sqlWidgets } = startingSettings.settings;
  const known = ['Groceries', 'Eating out'].map(name => ({ key: name, name }));
  const everything = { measure: 'kept', covers: 'except', categories: [], period: 'all', show: 'chart' };
  const dates = { ...sql.filters[0], value: '2026-01-01..2026-01-31' };
  const good = [
    form,
    sql,
    everything,
    { ...sql, filters: [dates, sql.filters[1]] },
    { ...form, $schema: 'https://atoll.example.com/schemas/widget/v1.json' },
    ...Object.values(widgets),
    ...Object.values(sqlWidgets),
  ];
  for (const widget of good) {
    assert.ok('widget' in checkWidget(widget, known), JSON.stringify(widget));
    assert.ok(schema.safeParse(widget).success, JSON.stringify(widget));
  }
  const filter = sql.filters[0];
  const wrong = [
    {},
    { ...form, measure: 'money' },
    { ...form, show: 'pie' },
    { ...form, name: 'x'.repeat(61) },
    { ...form, measure: 'income' },
    { ...everything, show: 'categories' },
    { ...sql, name: '' },
    { ...sql, queries: [] },
    { ...sql, queries: Array(5).fill(sql.queries[0]) },
    { ...sql, filters: [{ ...filter, name: 'Two words' }, sql.filters[1]] },
    { ...sql, filters: [{ ...filter, value: 'soon' }, sql.filters[1]] },
    { ...sql, filters: [{ ...filter, kind: 'date' }, sql.filters[1]] },
  ];
  for (const widget of wrong) {
    assert.ok('problems' in checkWidget(widget, known), JSON.stringify(widget));
    assert.ok(!schema.safeParse(widget).success, JSON.stringify(widget));
  }
});

test('the prompt links to the schema on the site the dashboard came from', () => {
  const schema = widgetSchemaAddress('https://atoll.example.com/install');
  assert.equal(schema, `https://atoll.example.com${widgetSchemaPath}`);
  assert.ok(widgetPrompt('', { categories, schema }).includes(schema!));
  for (const site of [null, undefined, '', 'install', 'http://atoll.example.com']) {
    assert.equal(widgetSchemaAddress(site), null);
  }
  assert.doesNotMatch(widgetPrompt('', { categories, schema: null }), /JSON schema/);
});
