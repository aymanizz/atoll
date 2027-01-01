// The page that the demo starts with, as an example of what people can make.
import { applyChanges, noSettings, type SavedSettings, type Settings, type SqlFilter } from '../shared/settings.ts';

const period: SqlFilter = { name: 'period', label: 'Period', kind: 'period', value: 'last-12-months' };
const inPeriod = `($period_from IS NULL OR date >= $period_from)
  AND ($period_to IS NULL OR date <= $period_to)`;

/** What one category costs for each month or weekday. */
const perMonth = (category: string) => `SELECT strftime(date, '%Y-%m') AS month,
       round(sum(-amount_pence) / 100.0, 2) AS spent_gbp
FROM transactions
WHERE category = '${category}'
  AND ${inPeriod}
GROUP BY month
ORDER BY month`;
const perWeekday = (category: string) => `SELECT strftime(date, '%a') AS weekday,
       round(sum(-amount_pence) / 100.0, 2) AS spent_gbp
FROM transactions
WHERE category = '${category}'
  AND ${inPeriod}
GROUP BY weekday, isodow(date)
ORDER BY isodow(date)`;

const sqlWidgets: Settings['sqlWidgets'] = {
  'food-total': {
    name: 'Spent on food',
    plain: true,
    queries: [
      {
        name: '',
        sql: `WITH spending AS (
  SELECT date, category, -amount_pence / 100.0 AS pounds
  FROM transactions
  WHERE category NOT IN ('Income', 'Savings', 'Transfers')
    AND NOT internal_transfer AND NOT flex_label
    AND ${inPeriod}
), totals AS (
  SELECT sum(pounds) AS everything,
         coalesce(sum(pounds) FILTER (category = 'Groceries'), 0) AS groceries,
         coalesce(sum(pounds) FILTER (category = 'Eating out'), 0) AS eating_out,
         (date_diff('day', greatest($period_from, min(date)), least($period_to, $today)) + 1) / 7.0 AS weeks
  FROM spending
)
SELECT round(groceries + eating_out, 2) AS total_gbp,
       CAST(round(100 * (groceries + eating_out) / nullif(everything, 0)) AS INTEGER) || '% of all spending' AS total_note,
       round(groceries, 2) AS groceries_gbp,
       CAST(round(100 * groceries / nullif(groceries + eating_out, 0)) AS INTEGER) || '% of food' AS groceries_note,
       round(eating_out, 2) AS eating_out_gbp,
       CAST(round(100 * eating_out / nullif(groceries + eating_out, 0)) AS INTEGER) || '% of food' AS eating_out_note,
       round((groceries + eating_out) / greatest(weeks, 1), 2) AS each_week_gbp,
       'On average' AS each_week_note
FROM totals`,
      },
    ],
    filters: [period],
    show: 'figure',
  },
  'food-split': {
    name: 'Cooking or eating out?',
    description: 'Groceries as bars, with eating out as a line over them.',
    queries: [
      { name: 'Groceries', sql: perMonth('Groceries'), view: 'By month' },
      { name: 'Eating out', sql: perMonth('Eating out'), view: 'By month', line: true },
      { name: 'Groceries', sql: perWeekday('Groceries'), view: 'By weekday' },
      { name: 'Eating out', sql: perWeekday('Eating out'), view: 'By weekday', line: true },
    ],
    filters: [period],
    show: 'chart',
  },
  'food-places': {
    name: 'Where it goes',
    queries: [
      {
        name: '',
        sql: `SELECT name,
       round(sum(-amount_pence) / 100.0, 2) AS spent_gbp,
       count(*) AS visits
FROM transactions
WHERE category IN ('Groceries', 'Eating out')
  AND ($kind = 'All food' OR category = $kind)
  AND ${inPeriod}
GROUP BY name
ORDER BY spent_gbp DESC`,
      },
    ],
    filters: [
      period,
      {
        name: 'kind',
        label: 'Kind of food',
        hideLabel: true,
        kind: 'choice',
        options: ['All food', 'Groceries', 'Eating out'],
        value: 'All food',
      },
    ],
    show: 'list',
  },
  'food-prices': {
    name: 'Is it getting dearer?',
    description: 'The average payment in the last 90 days, and on the same days a year before.',
    queries: [
      {
        name: '',
        sql: `WITH payments AS (
  SELECT name, -amount_pence / 100.0 AS pounds,
         date > $today - INTERVAL 90 DAY AND date <= $today AS recent,
         date > $today - INTERVAL 1 YEAR - INTERVAL 90 DAY AND date <= $today - INTERVAL 1 YEAR AS earlier
  FROM transactions
  WHERE category IN ('Groceries', 'Eating out') AND amount_pence < 0
), averages AS (
  SELECT name, avg(pounds) FILTER (recent) AS recent, avg(pounds) FILTER (earlier) AS earlier
  FROM payments
  GROUP BY name
)
SELECT name AS place,
       round(earlier, 2) AS year_ago_gbp,
       round(recent, 2) AS now_gbp,
       round(recent - earlier, 2) AS change_gbp
FROM averages
WHERE recent IS NOT NULL AND earlier IS NOT NULL
ORDER BY change_gbp DESC`,
      },
    ],
    show: 'table',
  },
  'food-habit': {
    name: 'What a habit costs',
    queries: [
      {
        name: '',
        sql: `WITH visits AS (
  SELECT date, -amount_pence / 100.0 AS pounds
  FROM transactions
  WHERE amount_pence < 0
    AND NOT internal_transfer AND NOT flex_label
    AND ($place IS NULL OR name = $place)
    AND ${inPeriod}
), days AS (
  SELECT date_diff('day', greatest($period_from, min(date)), least($period_to, $today)) + 1 AS length
  FROM transactions
)
SELECT round(sum(pounds), 2) AS spent_gbp,
       count(*) || ' payments' AS spent_note,
       round(avg(pounds), 2) AS each_time_gbp,
       'On average' AS each_time_note,
       round(sum(pounds) / greatest(any_value(length), 1) * 365, 2) AS in_a_year_gbp,
       'At this rate' AS in_a_year_note
FROM visits, days`,
      },
    ],
    filters: [
      period,
      { name: 'place', label: 'Place', hideLabel: true, kind: 'column', column: 'name', value: 'Kettle Coffee' },
    ],
    show: 'figure',
  },
};

const foodCategories = ['Groceries', 'Eating out'];

const widgets: Settings['widgets'] = {
  'food-recent': {
    name: 'The last 30 days',
    measure: 'spending',
    covers: 'only',
    categories: foodCategories,
    period: 'last-30-days',
    show: 'figure',
    compareWith: 'before',
  },
  'food-latest': {
    name: 'Latest food payments',
    measure: 'spending',
    covers: 'only',
    categories: foodCategories,
    period: 'last-30-days',
    show: 'latest',
  },
};

const pages: Settings['pages'] = {
  food: {
    name: 'Food',
    icon: 'food',
    sharedFilters: true,
    items: [
      { id: 'food-total', width: 'full' },
      { id: 'food-split', width: 'full' },
      { id: 'food-places', width: 'half' },
      { id: 'food-prices', width: 'half' },
      {
        id: 'food-habits',
        width: 'full',
        heading: 'Small habits',
        description: 'Choose a place to see what it adds up to.',
      },
      { id: 'food-habit', width: 'half' },
      { id: 'food-recent', width: 'half' },
      { id: 'food-latest', width: 'full' },
    ],
  },
};

/** What the demo has before anything is changed. */
export const startingSettings: SavedSettings = {
  revision: 0,
  settings: applyChanges({ ...noSettings.settings, widgets, sqlWidgets, pages }, []),
};
