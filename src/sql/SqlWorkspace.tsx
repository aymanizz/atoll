import { lazy, Suspense, useRef, useState } from 'react';
import type { SqlWidgetFormProps } from '@/components/SqlWidgetForm';
import type { SqlWidgetSource } from '@/components/SqlWidget';
import { ResultsPlaceholder } from '@/components/SqlPlaceholder';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { isFilterList, maxSql, type QueryRule, type SqlFilter, type SqlWidgetRule } from '../../shared/settings.ts';
import FilterBar from './FilterBar.tsx';
import FilterEditor from './FilterEditor.tsx';
import { chosenValue, filterValues, missingNames, type FilterChoices } from './filters.ts';
import type { QueryResult } from './queue.ts';
import QueryResults from './QueryResults.tsx';
import SavedQueries, { type SavedQueriesProps } from './SavedQueries.tsx';
import SideSection from './SideSection.tsx';
import { columns, starterQuery } from './schema.ts';
import { sqlQueue, useSqlResults } from './session.ts';

const SqlWidgetForm = lazy(() => import('@/components/SqlWidgetForm'));

/** What saving a result as a widget needs. */
export interface WidgetSaving extends Pick<SqlWidgetFormProps, 'fits'> {
  /** The pages with room for it. */
  pages: { value: string; label: string }[];
  /** Saves it, and opens the page that it went on. */
  onSave: (rule: SqlWidgetRule, page: string) => void;
}

export default function SqlWorkspace({
  source,
  amountsHidden,
  onShowAmounts,
  saved,
  widgets,
}: {
  source: SqlWidgetSource;
  amountsHidden: boolean;
  onShowAmounts: () => void;
  saved: SavedQueriesProps;
  /** Left out when there is no room for more widgets. */
  widgets?: WidgetSaving;
}) {
  const [sql, setSql] = useState(starterQuery);
  const [filters, setFilters] = useState<SqlFilter[]>([]);
  const [choices, setChoices] = useState<FilterChoices>({});
  /** The query whose results are shown. They follow the accounts in view and the filters. */
  const [asked, setAsked] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [widget, setWidget] = useState<SqlWidgetRule | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const missing = missingNames([sql], filters);
  const ready = isFilterList(filters) && (asked === null || missingNames([asked], filters).length === 0);
  const active = asked !== null && ready && !amountsHidden;
  const { results, error, loading } = useSqlResults(
    active
      ? [
          {
            sql: asked,
            transactions: source.transactions,
            accounts: source.shown,
            values: filterValues(filters, choices, source),
          },
        ]
      : [],
    attempt,
  );
  const running = active && loading;
  const result = active && !loading && !error ? results?.[0] : undefined;
  const canRun = !amountsHidden && sql.trim() !== '' && missing.length === 0 && isFilterList(filters);

  function run() {
    if (!canRun || running) return;
    setAsked(sql);
    setAttempt(attempt + 1);
  }

  function stop() {
    setAsked(null);
    sqlQueue.stop();
  }

  function load(rule: QueryRule) {
    setSql(rule.sql);
    setFilters(rule.filters ?? []);
    setChoices({});
    setAsked(null);
  }

  /** Starts a widget with what is on the screen. */
  function makeWidget({ rows, columns: fields }: QueryResult) {
    const charted = fields.slice(1).some(({ numeric }) => numeric);
    setWidget({
      name: '',
      queries: [{ name: '', sql: asked! }],
      ...(filters.length > 0 && {
        filters: filters.map(filter => ({ ...filter, value: chosenValue(filter, choices) }) as SqlFilter),
      }),
      show: rows.length === 1 ? 'figure' : charted ? 'chart' : 'table',
    });
  }

  function insertColumn(name: string) {
    const { selectionStart, selectionEnd } = editor.current!;
    const column = `"${name}"`;
    setSql(sql.slice(0, selectionStart) + column + sql.slice(selectionEnd));
    requestAnimationFrame(() => {
      editor.current?.focus();
      editor.current?.setSelectionRange(selectionStart + column.length, selectionStart + column.length);
    });
  }

  return (
    <div className="space-y-6">
      <Card className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-3">
          <div>
            <Label htmlFor="transaction-sql" className="text-sm font-semibold">
              SQL query
            </Label>
            <p id="sql-scope" className="mt-1 text-xs text-muted-foreground">
              Query every date in <code>transactions</code>, which has the accounts in view. Every account that is not
              excluded is in <code>all_transactions</code>. Amounts are in signed pence.
            </p>
          </div>
          <Textarea
            id="transaction-sql"
            ref={editor}
            value={sql}
            onChange={event => setSql(event.target.value)}
            aria-describedby="sql-scope"
            spellCheck={false}
            maxLength={maxSql}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                run();
              }
            }}
            className="min-h-56 resize-y p-3 font-mono leading-relaxed"
          />
          <div className="flex flex-wrap items-center gap-3">
            {running ? (
              <Button type="button" variant="outline" size="sm" onClick={stop}>
                Stop query
              </Button>
            ) : (
              <Button type="button" size="sm" disabled={!canRun} onClick={run}>
                Run query
              </Button>
            )}
            {result && (
              <a href="#sql-results" className="text-sm font-medium text-link underline underline-offset-4">
                View results
              </a>
            )}
          </div>
          {missing.length > 0 && (
            <p role="alert" className="text-sm text-destructive">
              {missing.map(name => `$${name}`).join(', ')} {missing.length === 1 ? 'needs a filter' : 'need filters'}{' '}
              before the query can run.
            </p>
          )}
          {isFilterList(filters) && (
            <FilterBar
              filters={filters}
              choices={choices}
              source={source}
              onChange={(name, value) => setChoices({ ...choices, [name]: value })}
            />
          )}
          {amountsHidden && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-muted-foreground">SQL results can contain monetary values.</p>
              <Button type="button" size="sm" variant="outline" onClick={onShowAmounts}>
                Show monetary values
              </Button>
            </div>
          )}
          {active && error && (
            <p role="alert" className="text-sm wrap-break-word whitespace-pre-wrap text-destructive">
              {error}
            </p>
          )}
          <section aria-labelledby="sql-filters-heading" className="space-y-2 border-t border-border pt-4">
            <h2 id="sql-filters-heading" className="text-sm font-semibold">
              Filters
            </h2>
            <p className="text-xs text-muted-foreground">
              Write a name such as <code>$category</code> in the query to choose its value here. It is null for all, so
              use <code>($category IS NULL OR category = $category)</code>. <code>$today</code> is always today.
            </p>
            <FilterEditor
              queries={[sql]}
              filters={filters}
              source={source}
              onChange={next => {
                setFilters(next);
                // Shows the value that the filter now starts with.
                setChoices({});
              }}
            />
          </section>
        </div>
        <aside className="space-y-4 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
          <SideSection title="Available columns">
            <ul className="space-y-0.5">
              {columns.map(([name, type]) => (
                <li key={name}>
                  <button
                    type="button"
                    aria-label={`Insert ${name} column`}
                    onClick={() => insertColumn(name)}
                    className="flex w-full items-center justify-between gap-2 p-1 text-left text-xs hover:bg-muted focus-visible:outline-2"
                  >
                    <code>{name}</code>
                    <span className="text-muted-foreground">{type}</span>
                  </button>
                </li>
              ))}
            </ul>
          </SideSection>
          <SavedQueries {...saved} sql={sql} filters={filters} onLoad={load} />
        </aside>
      </Card>
      {running && <ResultsPlaceholder />}
      {result && (
        <QueryResults
          key={asked}
          result={result}
          onSaveWidget={widgets && widgets.pages.length > 0 ? () => makeWidget(result) : undefined}
        />
      )}
      {widgets && widget && (
        <Suspense>
          <SqlWidgetForm
            rule={widget}
            isNew
            {...widgets}
            source={source}
            saved={saved.queries}
            amountsHidden={amountsHidden}
            onClose={() => setWidget(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
