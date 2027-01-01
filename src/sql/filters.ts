// Filters are written as $name in a query. Their values reach DuckDB as variables, so they are never read as SQL.
import {
  acceptsValue,
  filterColumns,
  filterVariables,
  type FilterColumn,
  type SqlFilter,
} from '../../shared/settings.ts';
import type { Transaction } from '../../shared/snapshot.ts';
import { dateKey, periodRange } from '../period.ts';

/** A value for a variable. Null for every value, or every date. */
export type SqlValue = { type: 'text' | 'date'; value: string | null } | { type: 'number'; value: number };
export type SqlValues = Record<string, SqlValue>;

/** What the user picked for some filters, by name. The others keep the value they start with. */
export type FilterChoices = Record<string, SqlFilter['value']>;

// Strings, quoted names, comments and text between dollar signs are matched first, so that they are left alone.
const tokens =
  /\b[eE]'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|(?<![\w$])\$(\w*)\$[\s\S]*?\$\1\$|(?<![\w$])\$([a-z_]\w*)/gi;

/** Replaces each $name outside strings and comments. */
function replaceNames(sql: string, replace: (name: string) => string) {
  return sql.replace(tokens, (token: string, _tag: string | undefined, name: string | undefined) =>
    name === undefined ? token : replace(name.toLowerCase()),
  );
}

/** The names that a query uses, without the dollar signs. */
export function usedNames(sql: string) {
  const names = new Set<string>();
  replaceNames(sql, name => {
    names.add(name);
    return '';
  });
  return [...names];
}

/** The names in some queries that no filter gives a value to. */
export function missingNames(queries: string[], filters: SqlFilter[]) {
  const known = ['today', ...filters.flatMap(filterVariables)];
  return [...new Set(queries.flatMap(usedNames))].filter(name => !known.includes(name));
}

/** The query as DuckDB reads it. */
export const bindNames = (sql: string) => replaceNames(sql, name => `getvariable('${name}')`);

/** What a filter is set to. A choice made before the filter changed may no longer fit it. */
export function chosenValue(filter: SqlFilter, choices: FilterChoices) {
  const choice = Object.hasOwn(choices, filter.name) ? choices[filter.name] : undefined;
  return choice !== undefined && acceptsValue(filter, choice) ? choice : filter.value;
}

/** The value of every variable a query can use. */
export function filterValues(
  filters: SqlFilter[],
  choices: FilterChoices,
  { today, yearStart }: { today: Date; yearStart: string },
): SqlValues {
  const date = (value: string | undefined): SqlValue => ({ type: 'date', value: value ?? null });
  const values: SqlValues = { today: date(dateKey(today)) };
  for (const filter of filters) {
    const value = chosenValue(filter, choices);
    if (filter.kind === 'period') {
      const dates = periodRange(String(value), today, yearStart);
      const [from, to] = filterVariables(filter);
      values[from] = date(dates?.from);
      values[to] = date(dates?.to);
    } else values[filter.name] = typeof value === 'number' ? { type: 'number', value } : { type: 'text', value };
  }
  return values;
}

/** A filter to start from for a name that a query uses. */
export function suggestFilter(name: string): SqlFilter {
  const period = /^(\w+)_(?:from|to)$/.exec(name)?.[1];
  const label = (period ?? name)
    .replaceAll('_', ' ')
    .trim()
    .replace(/^./, letter => letter.toUpperCase());
  if (period) return { name: period, label, kind: 'period', value: 'last-12-months' };
  const column = name === 'merchant' ? 'name' : filterColumns.find(known => known === name);
  if (column) return { name, label, kind: 'column', column, value: null };
  return { name, label, kind: 'text', value: '' };
}

/** The values in a column, in alphabetical order. */
export function columnValues(transactions: Transaction[], column: FilterColumn) {
  return [...new Set(transactions.map(row => row[column]))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
