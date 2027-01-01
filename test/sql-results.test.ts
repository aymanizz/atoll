import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueryResult, ResultField } from '../src/sql/queue.ts';
import { columnTitle, formatCell, mergeResults, resultFigures, valueColumns } from '../src/sql/results.ts';

const field = (name: string, kind: 'text' | 'number' | 'date' = 'number'): ResultField => ({
  name,
  numeric: kind === 'number',
  dateOnly: kind === 'date',
  temporal: kind === 'date',
});
const result = (columns: ResultField[], rows: unknown[][]): QueryResult => ({ columns, rows, truncated: false });
const named = (one: QueryResult, name = '', line = false) => ({ result: one, name, line });
const month = field('month', 'text');

test('reads what a column holds from its name', () => {
  assert.equal(columnTitle('spending_gbp'), 'Spending');
  assert.equal(columnTitle('amount_pence'), 'Amount');
  assert.equal(columnTitle('top_payee'), 'Top payee');
  assert.equal(formatCell(12.5, field('spending_gbp'), false), '£12.50');
  assert.equal(formatCell(-1250n, field('amount_pence'), false), '−£12.50');
  assert.equal(formatCell(1250, field('payments'), false), '1,250');
  assert.equal(formatCell('2026-03', month, false), 'Mar 2026');
  assert.equal(formatCell(Date.UTC(2026, 2, 5), field('date', 'date'), false), '5 Mar 2026');
  assert.equal(formatCell(null, field('payments'), false), '–');
});

test('hides every number and amount while amounts are hidden, but not names or dates', () => {
  const hidden = '••••';
  assert.equal(formatCell(3, field('payments'), true), hidden);
  for (const text of ['£12', 'about £ 3', '1,234.50'])
    assert.equal(formatCell(text, field('note', 'text'), true), hidden);
  assert.equal(formatCell('Groceries', field('category', 'text'), true), 'Groceries');
  assert.equal(formatCell('2026-03', month, true), 'Mar 2026');
  const figures = resultFigures([named(result([field('total_gbp')], [[5]]))], true);
  assert.deepEqual(figures, [{ title: 'Total', text: hidden }]);
  // A label can be an amount too.
  const table = mergeResults([named(result([field('price_gbp'), field('payments')], [[5, 1]]))], true);
  assert.equal(table.rows[0].label, hidden);
});

test('shows figures of several queries one after another', () => {
  const figures = resultFigures(
    [
      named(result([field('total_gbp')], [[5]]), 'This year'),
      named(result([field('total_gbp'), field('payments')], [[7, 2]])),
      named(result([field('total_gbp')], []), 'Nothing'),
    ],
    false,
  );
  assert.deepEqual(
    figures.map(({ title, text }) => [title, text]),
    [
      ['This year', '£5.00'],
      ['Total', '£7.00'],
      ['Payments', '2'],
      ['Nothing', '–'],
    ],
  );
});

test('puts a note under its figure, and shows one without a figure as a value', () => {
  const columns = [field('total_gbp'), field('pots_pence'), field('pots_note', 'text'), field('other_note', 'text')];
  const figures = (note: string | null, hidden = false) =>
    resultFigures([named(result(columns, [[5, 200, note, 'Hello']]))], hidden);
  assert.deepEqual(figures('Included'), [
    { title: 'Total', text: '£5.00' },
    { title: 'Pots', text: '£2.00', note: 'Included' },
    { title: 'Other note', text: 'Hello' },
  ]);
  assert.equal(figures(null)[1].note, undefined);
  assert.equal(figures('Of £7.00', true)[1].note, '••••');
  // One value with a note still takes the name of its query.
  const one = resultFigures(
    [named(result([field('pots_gbp'), field('pots_note', 'text')], [[2, 'Saved']]), 'Savings')],
    false,
  );
  assert.deepEqual(one, [{ title: 'Savings', text: '£2.00', note: 'Saved' }]);
});

test('shows a figure for each row, named by its first column', () => {
  const category = field('category', 'text');
  const show = (columns: ResultField[], rows: unknown[][], name = '') =>
    resultFigures([named(result(columns, rows), name)], false);
  const columns = [category, field('spending_gbp'), field('note', 'text')];
  const groceries = { title: 'Groceries', text: '£5.00', note: '2 visits' };
  const rows = [
    ['Groceries', 5, '2 visits'],
    [null, 7, null],
  ];
  assert.deepEqual(show(columns, rows), [groceries, { title: 'None', text: '£7.00' }]);
  // A filter can leave one row, or none.
  assert.deepEqual(show(columns, rows.slice(0, 1)), [groceries]);
  assert.deepEqual(show(columns, []), []);
  assert.deepEqual(show(columns, rows.slice(0, 1), 'March')[0].title, 'March: Groceries');
  assert.deepEqual(
    show([category, field('spending_gbp'), field('visits')], [['Groceries', 5, 2]]).map(({ title, text }) => [
      title,
      text,
    ]),
    [
      ['Groceries', '£5.00'],
      ['Groceries, visits', '2'],
    ],
  );
  // A year names its row.
  assert.deepEqual(
    show(
      [field('year'), field('spending_gbp')],
      [
        [2025, 5],
        [2026, 7],
      ],
    ).map(({ title }) => title),
    ['2025', '2026'],
  );
});

test('matches rows on the first column, with gaps where a query has none', () => {
  const spending = result(
    [month, field('spending_gbp')],
    [
      ['2026-02', 20],
      ['2026-03', 30],
    ],
  );
  const income = result(
    [month, field('income_pence')],
    [
      ['2026-03', 9900],
      ['2026-01', 1000],
    ],
  );
  const table = mergeResults([named(spending), named(income, 'Money in', true)], false);
  assert.deepEqual(
    table.rows.map(({ label }) => label),
    ['Jan 2026', 'Feb 2026', 'Mar 2026'],
  );
  assert.deepEqual(
    valueColumns(table).map(({ title, values, line }) => ({ title, values, line })),
    [
      { title: 'Spending', values: [null, 20, 30], line: false },
      { title: 'Money in', values: [10, null, 99], line: true },
    ],
  );
});

test('matches a date with the same day written as text', () => {
  const dates = result([field('day', 'date'), field('a')], [[Date.UTC(2026, 2, 5), 1]]);
  const text = result([field('day', 'text'), field('b')], [['2026-03-05', 2]]);
  const { rows } = mergeResults([named(dates), named(text)], false);
  assert.deepEqual(
    rows.map(({ cells }) => cells),
    [[1, 2]],
  );
});

test('keeps the order of the query, and every row with a repeated label', () => {
  const name = field('name', 'text');
  const one = result(
    [name, field('a')],
    [
      ['Shop', 1],
      ['Cafe', 2],
      ['Shop', 3],
    ],
  );
  const two = result(
    [name, field('b')],
    [
      ['Cafe', 4],
      ['Shop', 5],
    ],
  );
  const { rows, overTime } = mergeResults([named(one), named(two)], false);
  assert.deepEqual(
    rows.map(({ label, cells }) => [label, ...cells]),
    [
      ['Shop', 1, 5],
      ['Cafe', 2, 4],
      ['Shop', 3, null],
    ],
  );
  assert.equal(overTime, false);
  const latestFirst = result(
    [month, field('a')],
    [
      ['2026-03', 1],
      ['2026-02', 2],
    ],
  );
  assert.equal(mergeResults([named(latestFirst)], false).rows[0].label, 'Mar 2026');
});

test('keeps text columns in a table, but draws only numbers', () => {
  const table = mergeResults(
    [named(result([month, field('note', 'text'), field('year')], [['2026-03', 'Hi', 2026]]))],
    false,
  );
  assert.equal(table.columns.length, 2);
  assert.deepEqual(
    valueColumns(table).map(({ title }) => title),
    ['Year'],
  );
  const years = mergeResults([named(result([field('year'), field('a')], [[2026, 1]]))], false);
  assert.equal(years.rows[0].label, '2026');
});
