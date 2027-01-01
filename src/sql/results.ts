// Turns the results of one or more queries into what a widget shows. The first column says what each row is about.
import { formatDay, formatGBP } from '../format.ts';
import type { QueryResult, ResultField } from './queue.ts';

/** A result, with the name and chart style that the user gave its query. */
export interface NamedResult {
  result: QueryResult;
  name: string;
  line: boolean;
  /** How many series the widget's queries have before this one, so that each keeps its colour when shown alone. */
  firstSeries?: number;
}

/** What one pound is in a column, or null for one that is not money. */
function moneyScale(name: string) {
  if (/(^|_)pence$/i.test(name)) return 100;
  return /(^|_)gbp$/i.test(name) ? 1 : null;
}

/** A column's name as a person would write it, such as "Spending" for spending_gbp. */
export function columnTitle(name: string) {
  const words = name
    .replace(/_(gbp|pence)$/i, '')
    .replaceAll('_', ' ')
    .trim();
  return words.replace(/^./, letter => letter.toUpperCase());
}

const plain = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
const hiddenText = '••••';
/** Text that seems to have an amount in it. */
const amountPattern = /[£$€]\s*\d|\d[.,]\d{2}(?!\d)/;

const months = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

/** The day of a date, as YYYY-MM-DD, or a month as YYYY-MM. Null for anything else. */
function dayOf(value: unknown, field: ResultField) {
  if (field.temporal && typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
  }
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])(-([0-2]\d|3[01]))?$/.test(value) ? value : null;
}

const monthName = (day: string) => months.format(new Date(`${day.slice(0, 7)}-01T00:00:00Z`));

function dayText(day: string) {
  if (day.length === 7) return `${monthName(day)} ${day.slice(0, 4)}`;
  const [year, month, date] = day.split('-').map(Number);
  return formatDay(new Date(year, month - 1, date), true);
}

/** A number in a column, in pounds when it is money. */
export function formatNumber(value: number, column: string, hidden: boolean) {
  if (hidden) return hiddenText;
  const scale = moneyScale(column);
  return scale ? formatGBP(value / scale) : plain.format(value);
}

/** What a cell says. */
export function formatCell(value: unknown, field: ResultField, hidden: boolean) {
  if (value == null) return '–';
  const day = dayOf(value, field);
  if (day) {
    const time = field.temporal && !field.dateOnly ? ` ${new Date(Number(value)).toISOString().slice(11, 16)}` : '';
    return dayText(day) + time;
  }
  if (field.numeric) return formatNumber(Number(value), field.name, hidden);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = String(value);
  if (hidden && amountPattern.test(text)) return hiddenText;
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/** What a row is about. A number here is a name, such as a year, unless it is money. */
function rowLabel(value: unknown, field: ResultField, hidden: boolean) {
  if (value == null) return 'None';
  return field.numeric && moneyScale(field.name) === null ? String(value) : formatCell(value, field, hidden);
}

export interface Figure {
  title: string;
  text: string;
  /** A few words under it. */
  note?: string;
}

const withoutUnit = (name: string) => name.replace(/_(gbp|pence)$/i, '').toLowerCase();

/** Finds the column with the note for each figure: pots_note for pots_gbp, or note for the first one. */
function noteColumns(columns: ResultField[], first: number) {
  const notes = new Map<number, number>();
  columns.forEach(({ name }, index) => {
    if (index <= first || !/(^|_)note$/i.test(name)) return;
    const about = name.slice(0, -5).toLowerCase();
    const figure = about ? columns.findIndex((other, at) => at >= first && withoutUnit(other.name) === about) : first;
    if (figure >= 0) notes.set(figure, index);
  });
  return notes;
}

/**
 * Whether each row is a figure, named by its first column. Text beside a number always names it, so that a filter that
 * leaves one row does not change how it looks. One row that starts with a number or a date has a figure in each column.
 */
function hasFigureRows({ columns: [first, ...others], rows }: QueryResult) {
  if (others.length === 0) return false;
  return rows.length > 1 || (!first.numeric && !first.temporal && others.some(({ numeric }) => numeric));
}

/** The figures in each result: one for each row, or for each column of a single row. */
export function resultFigures(results: NamedResult[], hidden: boolean): Figure[] {
  return results.flatMap(({ result, name }) => {
    const { columns, rows } = result;
    const byRow = hasFigureRows(result);
    const notes = noteColumns(columns, byRow ? 1 : 0);
    const used = new Set(notes.values());
    const values = columns.flatMap((field, index) =>
      used.has(index) || (byRow && index === 0) ? [] : [{ field, index }],
    );
    function figure(row: unknown[] | undefined, title: string, { field, index }: (typeof values)[number]): Figure {
      const noteIndex = notes.get(index);
      const note = noteIndex === undefined ? null : row?.[noteIndex];
      return {
        title,
        text: row ? formatCell(row[index], field, hidden) : '–',
        ...(noteIndex !== undefined && note != null && { note: formatCell(note, columns[noteIndex], hidden) }),
      };
    }
    if (!byRow) return values.map(value => figure(rows[0], columnName(name, value.field, values.length), value));
    return rows.flatMap(row => {
      const label = rowLabel(row[0], columns[0], hidden);
      const title = name ? `${name}: ${label}` : label;
      return values.map((value, place) =>
        figure(row, place === 0 ? title : `${title}, ${columnTitle(value.field.name).toLowerCase()}`, value),
      );
    });
  });
}

/** The name of a query says enough when it has one value. */
function columnName(query: string, field: ResultField, count: number) {
  if (!query) return columnTitle(field.name);
  return count === 1 ? query : `${query}: ${columnTitle(field.name)}`;
}

export interface MergedRow {
  key: string;
  label: string;
  /** Short names for a chart's axis. */
  axis: { label: string; group: string };
  cells: unknown[];
}

export interface MergedColumn {
  title: string;
  field: ResultField;
  /** Whether a chart draws it as a line. */
  line: boolean;
  /** Its place among the series of the widget. */
  color: number;
}

export interface MergedTable {
  /** Names the first column. */
  labelTitle: string;
  /** Every column after the first of each result. */
  columns: MergedColumn[];
  rows: MergedRow[];
  /** Whether the rows are dates in order, so that the latest are last. */
  overTime: boolean;
  /** Whether a result had more rows than are read. */
  truncated: boolean;
}

/**
 * Puts results side by side, matching their rows on the first column. Rows of one result with the same label stay
 * apart. Dates are put in order, and other rows keep the order of the queries.
 */
export function mergeResults(results: NamedResult[], hidden: boolean): MergedTable {
  const columns: MergedColumn[] = [];
  const merged = new Map<string, MergedRow>();
  let dated = true;
  let nextSeries = 0;
  for (const { result, name, line, firstSeries } of results) {
    nextSeries = firstSeries ?? nextSeries;
    const offset = columns.length;
    const [first, ...others] = result.columns;
    columns.push(
      ...others.map(field => ({
        title: columnName(name, field, others.length),
        field,
        line,
        color: field.numeric ? nextSeries++ : 0,
      })),
    );
    const seen = new Map<string, number>();
    for (const [label, ...cells] of result.rows) {
      const day = dayOf(label, first);
      dated &&= day !== null;
      const value = day ?? String(label);
      const repeat = seen.get(value) ?? 0;
      seen.set(value, repeat + 1);
      const key = `${value}#${repeat}`;
      const text = rowLabel(label, first, hidden);
      const row = merged.get(key) ?? { key, label: text, axis: axisLabel(day, text), cells: [] };
      cells.forEach((cell, index) => {
        row.cells[offset + index] = cell;
      });
      merged.set(key, row);
    }
  }
  const rows = [...merged.values()].map(row => ({
    ...row,
    cells: Array.from(columns, (_column, index) => row.cells[index] ?? null),
  }));
  const ascending = dated && rows.every((row, index) => index === 0 || rows[index - 1].key <= row.key);
  // One query has the order it asked for. Several have to agree on one.
  const sorts = dated && results.length > 1;
  return {
    labelTitle: columnTitle(results[0]?.result.columns[0]?.name ?? ''),
    columns,
    rows: sorts ? rows.sort((a, b) => (a.key < b.key ? -1 : 1)) : rows,
    overTime: rows.length > 0 && (sorts || ascending),
    truncated: results.some(({ result }) => result.truncated),
  };
}

function axisLabel(day: string | null, text: string) {
  if (!day) return { label: text, group: '' };
  if (day.length === 7) return { label: monthName(day), group: day.slice(0, 4) };
  return { label: String(Number(day.slice(8))), group: monthName(day) };
}

export interface ValueColumn {
  title: string;
  name: string;
  line: boolean;
  color: number;
  /** One for each row, in pounds when it is money. Null where there is none. */
  values: (number | null)[];
  money: boolean;
}

/** The columns with numbers, which charts and lists draw. */
export function valueColumns({ columns, rows }: MergedTable): ValueColumn[] {
  return columns.flatMap(({ title, field, line, color }, index) => {
    if (!field.numeric) return [];
    const scale = moneyScale(field.name);
    const values = rows.map(({ cells }) => {
      const value = cells[index] === null ? Number.NaN : Number(cells[index]) / (scale ?? 1);
      return Number.isFinite(value) ? value : null;
    });
    return [{ title, name: field.name, line, color, values, money: scale !== null }];
  });
}

/** A value from a column that valueColumns read. */
export function formatValue(value: number, { money }: Pick<ValueColumn, 'money'>, hidden: boolean) {
  if (hidden) return hiddenText;
  return money ? formatGBP(value) : plain.format(value);
}
