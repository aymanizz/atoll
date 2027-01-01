// Widgets written somewhere else, such as by an AI assistant. They are checked here with reasons that it can act on.
import {
  canNarrow,
  filterColumns,
  isFilterList,
  isSqlWidgetRule,
  isWidgetRule,
  maxDescription,
  maxFilters,
  maxName,
  maxSql,
  maxWidgetQueries,
  sqlWidgetForms,
  widgetForms,
  widgetMeasures,
  widgetPeriods,
  type SqlFilter,
  type SqlWidgetRule,
  type WidgetRule,
} from '../shared/settings.ts';
import { missingNames } from './sql/filters.ts';

export interface CategoryOption {
  /** As imported. */
  key: string;
  /** As shown. */
  name: string;
}

export type WrittenWidget = { kind: 'form'; rule: WidgetRule } | { kind: 'sql'; rule: SqlWidgetRule };
export type CheckedWidget = { widget: WrittenWidget } | { problems: string[] };

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Keeps the fields that widgets have, without those that say nothing. */
function pick(value: unknown, names: string[]): Fields {
  if (!isFields(value)) return {};
  return Object.fromEntries(
    names
      .filter(name => Object.hasOwn(value, name))
      .map(name => [name, typeof value[name] === 'string' && name !== 'sql' ? value[name].trim() : value[name]])
      .filter(([, field]) => field !== undefined && field !== null && field !== false),
  );
}

/** Leaves out a field that is empty, which is saved as missing. */
function withoutEmpty(fields: Fields, names: string[]) {
  const empty = (value: unknown) => value === '' || (Array.isArray(value) && value.length === 0);
  return Object.fromEntries(Object.entries(fields).filter(([name, value]) => !(names.includes(name) && empty(value))));
}

const oneOf = (names: readonly string[]) => names.map(name => `"${name}"`).join(', ');
const includes = (names: readonly string[], value: unknown) => names.some(name => name === value);
const fitsIn = (value: unknown, letters: number) =>
  value === undefined || (typeof value === 'string' && value.length <= letters);

function textProblems({ name, description }: Fields) {
  return [
    !fitsIn(name, maxName) && `"name" has to be text of up to ${maxName} letters.`,
    !fitsIn(description, maxDescription) && `"description" has to be text of up to ${maxDescription} letters.`,
  ];
}

const found = (problems: (string | false)[]) => problems.filter(problem => problem !== false);

/** Checks a widget that is made from choices. Categories can be given as shown or as imported. */
function checkForm(value: Fields, options: CategoryOption[]): CheckedWidget {
  const fields = withoutEmpty(
    pick(value, [
      'name',
      'description',
      'measure',
      'covers',
      'categories',
      'merchants',
      'period',
      'show',
      'compareWith',
      'plain',
    ]),
    ['description', 'merchants'],
  );
  const named = Array.isArray(fields.categories) ? fields.categories : [];
  const unknown: string[] = [];
  const categories = named.flatMap(wanted => {
    const text = String(wanted).trim();
    if (options.some(({ key }) => key === text)) return [text];
    const keys = options.filter(({ name }) => name.toLowerCase() === text.toLowerCase()).map(({ key }) => key);
    if (keys.length === 0) unknown.push(text);
    return keys;
  });
  const { measure, show, period, compareWith } = fields;
  const known = widgetMeasures.find(name => name === measure);
  const rule = {
    ...fields,
    name: fields.name ?? '',
    covers: fields.covers ?? (named.length > 0 ? 'only' : 'except'),
    categories: [...new Set(categories)],
  };
  const narrowed = named.length > 0 || fields.merchants !== undefined;
  const problems = found([
    ...textProblems(fields),
    !known && `"measure" has to be one of ${oneOf(widgetMeasures)}.`,
    !includes(widgetPeriods, period) && `"period" has to be one of ${oneOf(widgetPeriods)}.`,
    known !== undefined &&
      !includes(widgetForms[known], show) &&
      `"show" has to be one of ${oneOf(widgetForms[known])} when it measures "${known}".`,
    unknown.length > 0 && `No category is called ${oneOf(unknown)}. Use ${oneOf(options.map(({ name }) => name))}.`,
    rule.covers === 'only' && named.length === 0 && '"categories" has to list at least one when "covers" is "only".',
    known !== undefined &&
      !canNarrow(known) &&
      (narrowed || rule.covers === 'only') &&
      `A widget that measures "${known}" cannot have "categories" or "merchants".`,
    compareWith !== undefined &&
      !(includes(['last-year', 'before'], compareWith) && show === 'figure' && period !== 'all') &&
      '"compareWith" has to be "last-year" or "before", and only works with "show": "figure" and a period other than "all".',
  ]);
  if (problems.length > 0) return { problems };
  return isWidgetRule(rule)
    ? { widget: { kind: 'form', rule } }
    : { problems: ['The widget does not match the format.'] };
}

function filterProblem(filter: Fields) {
  const { name, label, kind, column, options } = filter;
  const title = `Filter "${String(name ?? label ?? '')}"`;
  const kinds = ['period', 'column', 'choice', 'number', 'text'];
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(name)) {
    return `${title} needs a "name" of small letters, digits and _, without the dollar sign.`;
  }
  if (typeof label !== 'string' || label === '' || label.length > maxName) {
    return `${title} needs a "label" of up to ${maxName} letters.`;
  }
  if (!includes(kinds, kind)) return `${title} needs a "kind" that is one of ${oneOf(kinds)}.`;
  if (kind === 'column' && !includes(filterColumns, column)) {
    return `${title} needs a "column" that is one of ${oneOf(filterColumns)}.`;
  }
  if (kind === 'choice' && !Array.isArray(options)) return `${title} needs "options", a list of text.`;
  return `${title} needs a "value" to start with that fits its kind.`;
}

/** Checks a widget that is made from queries. */
function checkSql(value: Fields): CheckedWidget {
  const fields = withoutEmpty(pick(value, ['name', 'description', 'show', 'summary', 'plain']), ['description']);
  const queries = (Array.isArray(value.queries) ? value.queries : []).map(query => ({
    name: '',
    ...withoutEmpty(pick(query, ['name', 'sql', 'line', 'view']), ['view']),
  })) as Fields[];
  const filters = (Array.isArray(value.filters) ? value.filters : []).map(filter => {
    const kept = pick(filter, ['name', 'label', 'hideLabel', 'kind', 'column', 'options', 'value']);
    // Starting with every value is written as null.
    return kept.kind === 'column' && kept.value === undefined ? { ...kept, value: null } : kept;
  });
  const rule = { ...fields, queries, ...(filters.length > 0 && { filters }) };
  const wrong = filters.filter(filter => !isFilterList([filter]));
  const problems = found([
    ...textProblems(fields),
    (fields.name === undefined || fields.name === '') && 'A widget made from queries needs a "name".',
    !includes(sqlWidgetForms, fields.show) && `"show" has to be one of ${oneOf(sqlWidgetForms)}.`,
    (queries.length === 0 || queries.length > maxWidgetQueries) &&
      `"queries" has to be a list of 1 to ${maxWidgetQueries}.`,
    ...queries.map(
      ({ name, sql, view }, index) =>
        !(
          typeof sql === 'string' &&
          sql.trim() !== '' &&
          sql.length <= maxSql &&
          fitsIn(name, maxName) &&
          fitsIn(view, maxName)
        ) && `Query ${index + 1} needs "sql" of up to ${maxSql} letters, and a "name" and "view" of up to ${maxName}.`,
    ),
    filters.length > maxFilters && `There can be up to ${maxFilters} filters.`,
    ...wrong.map(filterProblem),
    wrong.length === 0 &&
      filters.length <= maxFilters &&
      !isFilterList(filters) &&
      'Two filters give a value to the same name, or one is called "today".',
    fields.summary !== undefined &&
      (queries.length < 2 || fields.show === 'figure') &&
      '"summary" needs at least two queries, and a "show" other than "figure".',
  ]);
  if (problems.length > 0) return { problems };
  const missing = missingNames(
    queries.map(({ sql }) => String(sql)),
    filters as unknown as SqlFilter[],
  );
  if (missing.length > 0) return { problems: missing.map(name => `No filter gives a value to $${name}.`) };
  return isSqlWidgetRule(rule)
    ? { widget: { kind: 'sql', rule } }
    : { problems: ['The widget does not match the format.'] };
}

/** Checks a widget that did not come from the dashboard's own forms. Its accounts are left for the owner to choose. */
export function checkWidget(value: unknown, categories: CategoryOption[]): CheckedWidget {
  if (!isFields(value)) return { problems: ['A widget is one JSON object.'] };
  return 'queries' in value ? checkSql(value) : checkForm(value, categories);
}

/** Reads the widget in an answer, which may have words or a code fence around it. */
export function readWidgetText(text: string, categories: CategoryOption[]): CheckedWidget {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    return checkWidget(JSON.parse(json), categories);
  } catch {
    return { problems: ['This is not complete JSON. Copy the whole answer, from the first { to the last }.'] };
  }
}
