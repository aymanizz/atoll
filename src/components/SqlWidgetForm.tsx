import { useId, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import DashboardSelect from '@/components/DashboardSelect';
import Field from '@/components/Field';
import { SqlWidgetView, type SqlWidgetSource } from '@/components/SqlWidget';
import ToggleGroup from '@/components/ToggleGroup';
import { frames } from '@/components/WidgetForm';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  isFilterList,
  isSqlWidgetRule,
  maxDescription,
  maxFilters,
  maxName,
  maxSql,
  maxWidgetQueries,
  sqlWidgetForms,
  type Settings,
  type SqlWidgetForm as Form,
  type SqlWidgetQuery,
  type SqlWidgetRule,
} from '../../shared/settings.ts';
import { describeAccounts } from '../budgets.ts';
import FilterEditor from '../sql/FilterEditor.tsx';
import { missingNames, type FilterChoices } from '../sql/filters.ts';
import { starterQuery } from '../sql/schema.ts';

const formNames: Record<Form, string> = {
  figure: 'Figures',
  chart: 'A chart',
  list: 'A list',
  table: 'A table',
};

const formHints: Record<Form, string> = {
  figure:
    'Each row is a figure, named by its first column. A single row of numbers has a figure in each column. The first is large, with the others beside it. A column called note goes under the figure.',
  chart: 'The first column names each point, and each column of numbers is drawn. Queries share the same axes.',
  list: 'The first column names each line, and the numbers follow it.',
  table: 'Queries are put side by side, matched on their first column.',
};

const marks = [
  { value: 'bars', label: 'Bars' },
  { value: 'line', label: 'Line' },
] as const;

const newRule: SqlWidgetRule = { name: '', queries: [{ name: '', sql: starterQuery }], show: 'chart' };

export interface SqlWidgetFormProps {
  source: SqlWidgetSource;
  /** Saved on the SQL page. */
  saved: Settings['queries'];
  amountsHidden: boolean;
  /** Whether there is room to save it. */
  fits: (rule: SqlWidgetRule) => boolean;
}

/** A query while it is edited. The preview shows it as it was last run. */
interface Draft extends SqlWidgetQuery {
  key: string;
  ran: string;
}

const draftOf = (query: SqlWidgetQuery): Draft => ({ ...query, key: crypto.randomUUID(), ran: query.sql });

/** Makes a widget from queries, or changes one. */
export default function SqlWidgetForm({
  rule: initial,
  isNew,
  pages,
  onSave,
  onClose,
  source,
  saved,
  amountsHidden,
  fits,
}: SqlWidgetFormProps & {
  /** What to start from. Null for the example. */
  rule: SqlWidgetRule | null;
  isNew: boolean;
  /** Pages to choose from. Left out when the page is known. */
  pages?: { value: string; label: string }[];
  onSave: (rule: SqlWidgetRule, page: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [rule, setRule] = useState(initial ?? newRule);
  const [drafts, setDrafts] = useState(() => rule.queries.map(draftOf));
  const [choices, setChoices] = useState<FilterChoices>({});
  const [view, setView] = useState<string | null>(null);
  const [page, setPage] = useState(pages?.[0]?.value ?? '');
  const [full, setFull] = useState(false);
  const change = (changes: Partial<SqlWidgetRule>) => setRule(previous => ({ ...previous, ...changes }));
  const changeDraft = (key: string, changes: Partial<Draft>) =>
    setDrafts(drafts.map(draft => (draft.key === key ? { ...draft, ...changes } : draft)));

  const filters = rule.filters ?? [];
  const canSummarize = drafts.length > 1 && rule.show !== 'figure';
  const summary = canSummarize && rule.summary ? true : undefined;
  /** The widget, with each query as it is written or as it last ran. */
  const assemble = (sqlOf: (draft: Draft) => string): SqlWidgetRule => ({
    name: rule.name.trim(),
    description: rule.description?.trim() || undefined,
    queries: drafts.map((draft, index) => ({
      name: draft.name.trim(),
      sql: sqlOf(draft),
      ...(draft.line && { line: draft.line }),
      // A summary is in every view.
      ...(draft.view?.trim() && !(summary && index === 0) && { view: draft.view.trim() }),
    })),
    filters: filters.length > 0 ? filters : undefined,
    accounts: rule.accounts,
    show: rule.show,
    summary,
    plain: rule.plain,
  });
  const complete = assemble(({ sql }) => sql);
  const shown = assemble(({ ran }) => ran);
  const missing = missingNames(
    complete.queries.map(({ sql }) => sql),
    filters,
  );
  const valid = isSqlWidgetRule(complete) && missing.length === 0;
  const previewable = isFilterList(filters) && shown.queries.every(({ sql }) => sql.trim());
  const changed = drafts.some(({ sql, ran }) => sql !== ran);
  const savedItems = Object.entries(saved).map(([value, { name }]) => ({ value, label: name }));

  function copySaved(key: string) {
    const query = saved[key];
    setDrafts([...drafts, draftOf({ name: query.name.slice(0, maxName), sql: query.sql })]);
    // A filter that the widget has already under that name is shared.
    const added = (query.filters ?? []).filter(({ name }) => !filters.some(filter => filter.name === name));
    if (added.length > 0) change({ filters: [...filters, ...added].slice(0, maxFilters) });
  }

  function changeAccounts(chosen: string[]) {
    // Accounts that are excluded now stay chosen for when they are included again.
    const excluded = (rule.accounts ?? []).filter(other => !source.accounts.some(account => account.id === other));
    const next = [...excluded, ...chosen];
    change({ accounts: next.length > 0 ? next : undefined });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    if (!fits(complete)) {
      setFull(true);
      return;
    }
    onSave(complete, page);
    onClose();
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="top-4 max-h-[calc(100dvh-2rem)] translate-y-0 gap-4 overflow-y-auto sm:top-[6dvh] sm:max-h-[88dvh] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? 'New SQL widget' : 'Edit SQL widget'}</DialogTitle>
          <DialogDescription>
            {isNew
              ? 'It keeps its own copy of the SQL, so changing a saved query does not change it.'
              : 'Changes apply on every page that has it.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <label htmlFor={`${id}-name`} className="block space-y-1">
            <span className="block text-muted-foreground">Name</span>
            <Input
              id={`${id}-name`}
              value={rule.name}
              maxLength={maxName}
              onChange={event => change({ name: event.target.value })}
            />
          </label>
          <label htmlFor={`${id}-description`} className="block space-y-1">
            <span className="block text-muted-foreground">Description, optional</span>
            <Textarea
              id={`${id}-description`}
              value={rule.description ?? ''}
              maxLength={maxDescription}
              onChange={event => change({ description: event.target.value })}
            />
          </label>
          <section aria-label="Queries" className="space-y-3">
            {drafts.map((draft, index) => {
              const summarizes = summary && index === 0;
              return (
                <div key={draft.key} className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Name of query ${index + 1}`}
                      placeholder={summarizes ? 'Summary, name optional' : `Query ${index + 1}, name optional`}
                      className="h-8 min-w-40 flex-1"
                      maxLength={maxName}
                      value={draft.name}
                      onChange={event => changeDraft(draft.key, { name: event.target.value })}
                    />
                    {drafts.length > 1 && !summarizes && (
                      <label
                        htmlFor={`${id}-view-${draft.key}`}
                        className="flex items-center gap-2 text-[13px] text-muted-foreground"
                      >
                        View
                        <Input
                          id={`${id}-view-${draft.key}`}
                          aria-label={`View of query ${index + 1}`}
                          placeholder="All"
                          className="h-8 w-28 text-foreground"
                          maxLength={maxName}
                          value={draft.view ?? ''}
                          onChange={event => changeDraft(draft.key, { view: event.target.value })}
                        />
                      </label>
                    )}
                    {rule.show === 'chart' && !summarizes && (
                      <ToggleGroup
                        label={`How query ${index + 1} is drawn`}
                        options={[...marks]}
                        value={draft.line ? 'line' : 'bars'}
                        onChange={mark => changeDraft(draft.key, { line: mark === 'line' ? true : undefined })}
                      />
                    )}
                    {drafts.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove query ${index + 1}`}
                        onClick={() => setDrafts(drafts.filter(({ key }) => key !== draft.key))}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  <Textarea
                    aria-label={`SQL of query ${index + 1}`}
                    spellCheck={false}
                    maxLength={maxSql}
                    className="max-h-72 min-h-28 resize-y font-mono leading-relaxed"
                    value={draft.sql}
                    onChange={event => changeDraft(draft.key, { sql: event.target.value })}
                  />
                </div>
              );
            })}
            {drafts.length > 1 && (
              <p className="text-[13px] text-muted-foreground">
                To switch between queries instead of showing them together, give them views. Those in the same view are
                shown together, and one without a view is in all of them.
              </p>
            )}
            {drafts.length < maxWidgetQueries && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDrafts([...drafts, draftOf({ name: '', sql: '' })])}
                >
                  <Plus aria-hidden="true" />
                  Add query
                </Button>
                {savedItems.length > 0 && (
                  <DashboardSelect
                    aria-label="Copy a saved query"
                    size="sm"
                    items={[{ value: '', label: 'Copy a saved query' }, ...savedItems]}
                    value=""
                    onValueChange={key => key && copySaved(key)}
                  />
                )}
              </div>
            )}
          </section>
          <section aria-label="Filters" className="space-y-2">
            <p className="text-muted-foreground">
              Filters appear on the widget. Write <code>$name</code> in a query to use one.
            </p>
            <FilterEditor
              queries={complete.queries.map(({ sql }) => sql)}
              filters={filters}
              source={source}
              onChange={next => {
                change({ filters: next });
                setChoices({});
              }}
            />
          </section>
          {(source.accounts.length > 1 || rule.accounts) && (
            <Field label="Accounts">
              <DashboardSelect
                multiple
                aria-label="Accounts to read"
                size="sm"
                items={source.accounts.map(({ id: value, label }) => ({ value, label }))}
                value={source.accounts.map(account => account.id).filter(value => rule.accounts?.includes(value))}
                onValueChange={changeAccounts}
                className="max-w-full min-w-0"
                renderValue={() => (rule.accounts ? describeAccounts(rule.accounts, source.accounts) : 'Those in view')}
              />
            </Field>
          )}
          <Field label="Show as">
            <DashboardSelect
              aria-label="Show as"
              size="sm"
              items={sqlWidgetForms.map(value => ({ value, label: formNames[value] }))}
              value={rule.show}
              onValueChange={value => change({ show: sqlWidgetForms.find(form => form === value)! })}
            />
            <span className="text-[13px] text-muted-foreground">{formHints[rule.show]}</span>
          </Field>
          {canSummarize && (
            <Field label="First query">
              <ToggleGroup
                label="First query"
                options={[
                  { value: 'alike', label: 'Like the others' },
                  { value: 'summary', label: 'Summary at the top' },
                ]}
                value={summary ? 'summary' : 'alike'}
                onChange={value => change({ summary: value === 'summary' ? true : undefined })}
              />
            </Field>
          )}
          <Field label="Placed">
            <ToggleGroup
              label="Placed"
              options={[...frames]}
              value={rule.plain ? 'plain' : 'card'}
              onChange={frame => change({ plain: frame === 'plain' ? true : undefined })}
            />
          </Field>
          {pages && (
            <Field label="Page">
              <DashboardSelect aria-label="Page" size="sm" items={pages} value={page} onValueChange={setPage} />
            </Field>
          )}
          <section aria-label="Preview" className="@container space-y-2">
            {changed && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDrafts(drafts.map(draft => ({ ...draft, ran: draft.sql })))}
              >
                Update preview
              </Button>
            )}
            {previewable ? (
              <SqlWidgetView
                rule={{ ...shown, name: shown.name || 'Preview' }}
                source={source}
                amountsHidden={amountsHidden}
                choices={choices}
                onChoose={(name, value) => setChoices({ ...choices, [name]: value })}
                view={view}
                onView={setView}
              />
            ) : (
              <p className="rounded-xl border border-dashed border-input p-4 text-muted-foreground">
                Write every query and complete the filters to see a preview.
              </p>
            )}
          </section>
          {full && (
            <p role="alert" className="text-sm text-destructive">
              There is no room for this widget. Delete a saved query or another SQL widget first.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!valid}>
              {isNew ? 'Add widget' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
