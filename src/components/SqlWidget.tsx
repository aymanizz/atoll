import { useState } from 'react';
import ResultChart from '@/components/ResultChart';
import SqlPlaceholder from '@/components/SqlPlaceholder';
import WidgetFrame from '@/components/WidgetFrame';
import ToggleGroup from '@/components/ToggleGroup';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SqlFilter, SqlWidgetRule } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';
import { describeAccounts } from '../budgets.ts';
import FilterBar, { type FilterSource } from '../sql/FilterBar.tsx';
import { filterValues, missingNames, type FilterChoices } from '../sql/filters.ts';
import {
  formatCell,
  formatValue,
  mergeResults,
  resultFigures,
  valueColumns,
  type Figure,
  type MergedTable,
  type NamedResult,
} from '../sql/results.ts';
import { resultLimit } from '../sql/schema.ts';
import { useSqlResults } from '../sql/session.ts';
import { readChoices, storeChoices, withoutDefaults } from '../sql/stored-choices.ts';
import { seriesPlaces, shownQueries, widgetViews } from '../sql/views.ts';

const lineCount = 6;
/** How many figures are beside the first. */
const figureCount = 11;

/** What SQL widgets read. */
export interface SqlWidgetSource extends FilterSource {
  /** The accounts in use, whichever are in view. */
  accounts: Account[];
  /** IDs of the accounts in view. */
  shown: string[];
}

interface Shared {
  rule: SqlWidgetRule;
  source: SqlWidgetSource;
  amountsHidden: boolean;
  /** What the page sets some of its filters to, by name. They are not shown in the widget. */
  pageChoices?: FilterChoices;
}

/** A widget that shows the results of queries. This browser remembers what is picked in its filters. */
export default function SqlWidget({ id, ...props }: Shared & { id: string }) {
  const [choices, setChoices] = useState<FilterChoices>(() => {
    try {
      return readChoices(window.localStorage, id);
    } catch {
      return {};
    }
  });
  function choose(name: string, value: SqlFilter['value']) {
    const next = withoutDefaults(props.rule.filters ?? [], { ...choices, [name]: value });
    setChoices(next);
    try {
      storeChoices(window.localStorage, id, next);
    } catch {
      // The choice applies until the page is reloaded.
    }
  }
  const [view, setView] = useState(() => {
    try {
      const stored = readChoices(window.localStorage, `view:${id}`).view;
      return typeof stored === 'string' ? stored : null;
    } catch {
      return null;
    }
  });
  function chooseView(next: string) {
    setView(next);
    try {
      storeChoices(window.localStorage, `view:${id}`, { view: next });
    } catch {
      // The choice applies until the page is reloaded.
    }
  }
  return <SqlWidgetView {...props} choices={choices} onChoose={choose} view={view} onView={chooseView} />;
}

export function SqlWidgetView({
  rule,
  source,
  amountsHidden,
  pageChoices = {},
  choices,
  onChoose,
  view,
  onView,
}: Shared & {
  choices: FilterChoices;
  onChoose: (name: string, value: SqlFilter['value']) => void;
  /** The view picked, which the widget may no longer have. */
  view: string | null;
  onView: (view: string) => void;
}) {
  const filters = rule.filters ?? [];
  const views = widgetViews(rule);
  const wanted = rule.accounts ?? source.shown;
  const accounts = source.accounts.map(({ id }) => id).filter(id => wanted.includes(id));
  const missing = missingNames(
    rule.queries.map(({ sql }) => sql),
    filters,
  );
  const runs = accounts.length > 0 && missing.length === 0;
  const own = filters.filter(({ name }) => !Object.hasOwn(pageChoices, name));
  const values = filterValues(filters, { ...choices, ...pageChoices }, source);
  const { results, error, loading } = useSqlResults(
    runs ? rule.queries.map(({ sql }) => ({ sql, transactions: source.transactions, accounts, values })) : [],
  );

  function contents() {
    if (accounts.length === 0) return <Note>The accounts it reads are excluded in Settings.</Note>;
    if (missing.length > 0) return <Note>{`Add a filter for ${missing.map(name => `$${name}`).join(', ')}.`}</Note>;
    if (error) {
      return (
        <div role="alert">
          <p>This widget’s query failed.</p>
          <p className="mt-1 line-clamp-4 text-[13px] wrap-break-word whitespace-pre-wrap text-muted-foreground">
            {error}
          </p>
        </div>
      );
    }
    // The last results can be from before a query was added or taken out.
    if (!results || results.length !== rule.queries.length)
      return <SqlPlaceholder show={rule.show} summary={rule.summary} />;
    const places = seriesPlaces(rule, results);
    const named = results.map((result, index) => ({
      result,
      name: rule.queries[index].name,
      line: rule.queries[index].line === true,
      firstSeries: places[index],
    }));
    return (
      <div aria-busy={loading} className={loading ? 'opacity-60' : undefined}>
        <Results
          rule={rule}
          results={shownQueries(rule, view).map(index => named[index])}
          amountsHidden={amountsHidden}
        />
      </div>
    );
  }

  return (
    <WidgetFrame
      title={rule.name}
      scope={[rule.accounts ? describeAccounts(rule.accounts, source.accounts) : null]}
      description={rule.description}
      controls={
        (own.length > 0 || views.length > 0) && (
          <>
            {views.length > 0 && (
              <ToggleGroup
                label="View"
                options={views.map(name => ({ value: name, label: name }))}
                value={view !== null && views.includes(view) ? view : views[0]}
                onChange={onView}
              />
            )}
            <FilterBar filters={own} choices={choices} source={source} onChange={onChoose} />
          </>
        )
      }
      plain={rule.plain}
      leads={rule.show === 'figure'}
    >
      {contents()}
    </WidgetFrame>
  );
}

const Note = ({ children }: { children: string }) => <p className="text-muted-foreground">{children}</p>;

function Results({
  rule,
  results,
  amountsHidden,
}: {
  rule: SqlWidgetRule;
  results: NamedResult[];
  amountsHidden: boolean;
}) {
  if (rule.show === 'figure') return <Figures figures={resultFigures(results, amountsHidden)} title={rule.name} />;
  const table = mergeResults(rule.summary ? results.slice(1) : results, amountsHidden);
  const details = (
    <>
      {rule.show === 'chart' && <ResultChart table={table} title={rule.name} amountsHidden={amountsHidden} />}
      {rule.show === 'list' && <List table={table} amountsHidden={amountsHidden} />}
      {rule.show === 'table' && <MergedRows table={table} title={rule.name} amountsHidden={amountsHidden} />}
      {table.truncated && (
        <p className="pt-2 text-xs text-muted-foreground">Only the first {resultLimit} rows of a query are read.</p>
      )}
    </>
  );
  if (!rule.summary) return details;
  return (
    <>
      <div className="mb-4">
        <Figures figures={resultFigures(results.slice(0, 1), amountsHidden)} title={rule.name} named />
      </div>
      {details}
    </>
  );
}

/** The first figure leads, with the others beside it like the parts of a balance. */
function Figures({
  figures: [lead, ...others],
  title,
  named = false,
}: {
  figures: Figure[];
  /** The widget's, which the first figure does not repeat. */
  title: string;
  /** Names one on its own too. */
  named?: boolean;
}) {
  if (!lead) return <Note>Nothing to show.</Note>;
  const showsTitle = (named || others.length > 0) && lead.title.toLowerCase() !== title.toLowerCase();
  return (
    <div className="@container">
      <div className="flex flex-col gap-4 @2xl:flex-row @2xl:items-end @2xl:justify-between @2xl:gap-8">
        <div className="min-w-0">
          {showsTitle && <p className="text-[13px] text-muted-foreground">{lead.title}</p>}
          <p className="font-heading text-3xl font-semibold tracking-tight wrap-break-word">{lead.text}</p>
          {lead.note && <p className="text-[13px] text-muted-foreground">{lead.note}</p>}
        </div>
        {others.length > 0 && (
          // Hides the line before the first figure of each row.
          <div className="min-w-0 overflow-hidden">
            <dl className="-ml-4 flex flex-wrap gap-y-3">
              {others.slice(0, figureCount).map(({ title: name, text, note }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Two figures can have the same title.
                <div key={index} className="min-w-0 border-l border-border px-4 @2xl:px-6">
                  <dt className="text-[13px] text-muted-foreground">{name}</dt>
                  <dd className="text-lg font-medium wrap-break-word">{text}</dd>
                  {note && <dd className="text-[13px] text-muted-foreground">{note}</dd>}
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
      {others.length > figureCount && (
        <p className="pt-3 text-[13px] text-muted-foreground">and {others.length - figureCount} more</p>
      )}
    </div>
  );
}

function List({ table, amountsHidden }: { table: MergedTable; amountsHidden: boolean }) {
  const columns = valueColumns(table);
  if (table.rows.length === 0) return <Note>Nothing to show.</Note>;
  if (columns.length === 0) return <Note>A list needs a column of numbers after the first column.</Note>;
  const largest = Math.max(...columns[0].values.map(value => Math.abs(value ?? 0))) || 1;
  return (
    <>
      <ul className="space-y-2.5">
        {table.rows.slice(0, lineCount).map(({ key, label }, index) => (
          <li key={key}>
            <span className="flex items-baseline justify-between gap-3">
              <span className="truncate">{label}</span>
              <span className="shrink-0 text-right">
                {columns.map((column, place) => {
                  const value = column.values[index];
                  const text = value === null ? '–' : formatValue(value, column, amountsHidden);
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: Two columns can have the same title.
                    <span key={place} className={place > 0 ? 'text-muted-foreground' : undefined}>
                      {place > 0 && ` · ${column.title} `}
                      {text}
                    </span>
                  );
                })}
              </span>
            </span>
            <span aria-hidden="true" data-slot="progress" className="mt-1 block h-1.5 rounded-sm bg-muted">
              <span
                data-slot="progress-indicator"
                className="block h-full rounded-sm bg-cash-spending"
                style={{ width: `${(Math.abs(columns[0].values[index] ?? 0) / largest) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      {table.rows.length > lineCount && (
        <p className="pt-3 text-[13px] text-muted-foreground">and {table.rows.length - lineCount} more</p>
      )}
    </>
  );
}

function MergedRows({ table, title, amountsHidden }: { table: MergedTable; title: string; amountsHidden: boolean }) {
  if (table.rows.length === 0) return <Note>Nothing to show.</Note>;
  const align = (numeric: boolean) => (numeric ? 'text-right tabular-nums' : '');
  return (
    <div className="max-h-96 overflow-y-auto">
      <Table aria-label={title}>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="pl-0">
              {table.labelTitle}
            </TableHead>
            {table.columns.map(({ title: name, field }, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Two columns can have the same title.
              <TableHead key={index} scope="col" className={align(field.numeric)}>
                {name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.rows.map(({ key, label, cells }) => (
            <TableRow key={key}>
              <TableCell className="max-w-xs truncate pl-0">{label}</TableCell>
              {table.columns.map(({ field }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Two columns can have the same title.
                <TableCell key={index} className={`max-w-xs truncate ${align(field.numeric)}`}>
                  {formatCell(cells[index], field, amountsHidden)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
