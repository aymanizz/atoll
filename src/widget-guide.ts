import { productName } from '../shared/brand.ts';
import {
  maxDescription,
  maxFilters,
  maxName,
  maxWidgetQueries,
  widgetForms,
  widgetMeasures,
  widgetPeriods,
} from '../shared/settings.ts';
import { columns, resultLimit } from './sql/schema.ts';
import type { CategoryOption } from './widget-import.ts';

/** One widget of each kind, which the guide shows. */
export const exampleWidgets = {
  form: {
    name: 'Eating out this month',
    measure: 'spending',
    covers: 'only',
    categories: ['Eating out'],
    period: 'this-month',
    show: 'figure',
    compareWith: 'last-year',
  },
  sql: {
    name: 'Money in and out',
    description: 'Each month in the period.',
    queries: [
      {
        name: 'In',
        sql: "SELECT strftime(date, '%Y-%m') AS month, round(sum(amount_pence) / 100.0, 2) AS in_gbp FROM transactions WHERE amount_pence > 0 AND NOT internal_transfer AND NOT flex_label AND ($period_from IS NULL OR date >= $period_from) AND ($period_to IS NULL OR date <= $period_to) GROUP BY month ORDER BY month",
      },
      {
        name: 'Out',
        sql: "SELECT strftime(date, '%Y-%m') AS month, round(sum(-amount_pence) / 100.0, 2) AS out_gbp FROM transactions WHERE amount_pence < 0 AND NOT internal_transfer AND NOT flex_label AND ($category IS NULL OR category = $category) AND ($period_from IS NULL OR date >= $period_from) AND ($period_to IS NULL OR date <= $period_to) GROUP BY month ORDER BY month",
        line: true,
      },
    ],
    filters: [
      { name: 'period', label: 'Period', kind: 'period', value: 'last-12-months' },
      { name: 'category', label: 'Category', kind: 'column', column: 'category', value: null },
    ],
    show: 'chart',
  },
};

const quoted = (names: readonly string[]) => names.map(name => `"${name}"`).join(', ');

/** As shown, which is how queries read them too. Two can share a name. */
const listCategories = (categories: CategoryOption[]) =>
  quoted([...new Set(categories.map(({ name }) => name))]) || 'none yet';

const formGuide = `## Simple widget

Use this when it can show what is wanted.

- "name": up to ${maxName} letters, or "" to name it after what it counts.
- "description": optional, up to ${maxDescription} letters.
- "measure": one of ${quoted(widgetMeasures)}. "kept" is income less spending, and "count" is the number of payments.
- "covers" and "categories": "only" with the categories to count, or "except" with those to leave out. To count everything, use "except" with [].
- "merchants": optional, a list of names exactly as transactions show them.
- "period": one of ${quoted(widgetPeriods)}.
- "show": ${widgetMeasures.map(measure => `for "${measure}", ${quoted(widgetForms[measure])}`).join('; ')}.
- "compareWith": optional, "last-year" or "before", only for a figure and not for the period "all".
- "plain": optional, true to show it without a card.

Leave "categories" empty and "merchants" out for "income" and "kept".

Example:
${JSON.stringify(exampleWidgets.form, null, 2)}`;

const sqlGuide = `## SQL widget

Use this for anything else. Queries run on DuckDB, in the browser.

- "name": needed, up to ${maxName} letters. "description": optional, up to ${maxDescription} letters.
- "queries": 1 to ${maxWidgetQueries}. Each has "sql", and can have a "name", "line": true to draw it as a line instead of bars, and a "view". Queries in the same view are shown together, and the widget switches between views. One without a view is in all of them.
- "filters": optional, up to ${maxFilters} values that can be changed on the widget, shared by its queries.
- "show": "figure", "chart", "list" or "table".
- "summary": optional, true to show the first query as figures above the others. It needs two queries or more, and a "show" other than "figure".
- "plain": optional, true to show it without a card.

Tables:
- transactions: the accounts in view. Use this one unless every account is wanted whatever is in view.
- all_transactions: every account.

Columns of both: ${columns.map(([name, type]) => `${name} ${type}`).join(', ')}.

Rules for queries:
- Each is one SELECT, which can start with WITH. Up to ${resultLimit} rows are read.
- amount_pence is negative for money out. Divide by 100.0 for pounds.
- Leave out transfers between the owner's accounts with NOT internal_transfer AND NOT flex_label.
- The first column names each row, such as a month as 2026-01 or a merchant, and the columns after it are numbers.
- End a column's name in _gbp for pounds or _pence for pence, so that it is shown as money. The rest of the name becomes its title.
- A figure for each row is named by the first column. One row of numbers has a figure for each column, and the first is large. Text in a column called note goes under it. With several figures, name it after the figure: pots_note goes under pots_gbp.
- Queries in a table or list are matched on their first column.

Filters are written as $name in a query. Each has a "name" of small letters, digits and _, a "label", a "kind", and the "value" it starts with. "hideLabel": true is optional.
- "period": "value" is a period as listed above. It gives two dates, $name_from and $name_to, which are null for all time. Use ($name_from IS NULL OR date >= $name_from) AND ($name_to IS NULL OR date <= $name_to).
- "column": also needs "column": "category", "name" or "type". Null is every value. Use ($name IS NULL OR category = $name).
- "choice": also needs "options", a list of text. "value" is one of them.
- "number" and "text": "value" is a number or text.
$today is always today's date. Every other $name needs a filter.

Example:
${JSON.stringify(exampleWidgets.sql, null, 2)}`;

/** Explains how widgets are written. The dashboard's prompt and the MCP server share it. */
export const widgetGuide = (categories: CategoryOption[]) =>
  [formGuide, sqlGuide, `## Categories\n\nWrite them exactly like this: ${listCategories(categories)}.`].join('\n\n');

/** Asks any assistant for a widget that can be pasted into the dashboard. The schema's address is null without a site. */
export function widgetPrompt(
  wish: string,
  { categories, schema }: { categories: CategoryOption[]; schema: string | null },
) {
  const wanted = wish.trim()
    ? `What I want it to show:\n${wish.trim()}`
    : 'First ask me what I want it to show. Then write it.';
  return `Write a widget for my ${productName} dashboard, which shows my own bank transactions in pounds sterling.

${wanted}

Answer with one JSON object in a code block, in the format below. Use only the fields listed, and no comments in the JSON. I will paste it into the dashboard, where I see a preview before I add it. If I send you an error, answer with the whole corrected object. You do not need to see my transactions, so do not ask for them.${
    schema
      ? `\n\nThe format also has a JSON schema, at ${schema}. If you can open links, check your answer against it. If not, what follows is enough.`
      : ''
  }

${widgetGuide(categories)}`;
}
