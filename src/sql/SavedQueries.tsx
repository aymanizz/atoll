import { useEffect, useEffectEvent, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isQueryRule, maxQueryName, type QueryRule, type Settings, type SqlFilter } from '../../shared/settings.ts';
import SideSection from './SideSection.tsx';
import { dropLocalQueries, readLocalQueries, withLocalQueries } from './local-queries.ts';

type Queries = Settings['queries'];

export interface SavedQueriesProps {
  queries: Queries;
  /** Those that the Worker has. */
  confirmed: Queries;
  fits: (next: Queries) => boolean;
  onChange: (next: Queries) => void;
}

/** The browser's storage, or an empty one where it is blocked. */
function browserStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
}

export default function SavedQueries({
  sql,
  filters,
  onLoad,
  queries,
  confirmed,
  fits,
  onChange,
}: SavedQueriesProps & { sql: string; filters: SqlFilter[]; onLoad: (rule: QueryRule) => void }) {
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [left, setLeft] = useState(0);
  const [deleting, setDeleting] = useState<string | null>(null);
  // Deleted on another device, perhaps.
  const selected = Object.hasOwn(queries, selectedId) ? selectedId : '';

  // Moves queries that an earlier version saved in this browser. Each round waits for the Worker to have the last.
  const move = useEffectEvent(() => {
    const storage = browserStorage();
    dropLocalQueries(storage, confirmed);
    const local = readLocalQueries(storage);
    const next = withLocalQueries(queries, local, fits);
    if (next) onChange(next);
    setLeft(Object.keys(local).filter(id => !Object.hasOwn(next ?? queries, id)).length);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs again whenever the Worker has saved something.
  useEffect(() => move(), [confirmed]);

  function load(id: string) {
    const rule = Object.hasOwn(queries, id) ? queries[id] : undefined;
    setSelectedId(id);
    setName(rule?.name ?? '');
    setNotice('');
    if (rule) onLoad(rule);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const rule: QueryRule = { name: name.trim(), sql, ...(filters.length > 0 && { filters }) };
    if (!isQueryRule(rule)) return;
    const id = selected || crypto.randomUUID();
    const next = { ...queries, [id]: rule };
    if (!fits(next)) {
      setNotice('There is no room for this query. Delete another first.');
      return;
    }
    onChange(next);
    setSelectedId(id);
    setNotice('Query saved.');
  }

  /** Leaves the SQL in the editor, as a query that is not saved. */
  function remove(id: string) {
    const { [id]: _, ...others } = queries;
    onChange(others);
    if (id === selected) startNew();
    setNotice('Saved query deleted.');
  }

  function startNew() {
    setSelectedId('');
    setName('');
    setNotice('');
  }

  return (
    <div className="border-t border-border pt-4">
      <SideSection title="Saved queries">
        <div className="space-y-3">
          {Object.keys(queries).length > 0 && (
            <ul aria-label="Saved queries" className="max-h-64 space-y-0.5 overflow-y-auto">
              {Object.entries(queries).map(([id, { name: label }]) => (
                <li key={id} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Load ${label}`}
                    aria-current={id === selected || undefined}
                    onClick={() => load(id)}
                    className="min-w-0 flex-1 p-1 text-left text-xs wrap-break-word hover:bg-muted focus-visible:outline-2 aria-[current]:bg-muted aria-[current]:font-semibold"
                  >
                    {label}
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${label}`}
                    onClick={() => setDeleting(id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={save} className="space-y-2">
            <Label htmlFor="sql-query-name">Query name</Label>
            <Input
              id="sql-query-name"
              value={name}
              maxLength={maxQueryName}
              onChange={event => setName(event.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={!isQueryRule({ name: name.trim(), sql, filters })}
              >
                {selected ? 'Update query' : 'Save query'}
              </Button>
              {selected && (
                <Button type="button" variant="ghost" size="sm" onClick={startNew}>
                  New query
                </Button>
              )}
            </div>
          </form>
          <p role="status" className="text-xs text-muted-foreground">
            {notice || 'Saved for every device that opens this dashboard.'}
          </p>
          {left > 0 && (
            <p className="text-xs text-muted-foreground">
              {left === 1 ? 'One query is' : `${left} queries are`} saved only in this browser, because there is no room
              for more.
            </p>
          )}
          {deleting !== null && Object.hasOwn(queries, deleting) && (
            <ConfirmDialog
              title={`Delete ${queries[deleting]!.name}?`}
              detail="It is deleted for every device. Widgets made from it keep their own copy."
              action="Delete query"
              onConfirm={() => remove(deleting)}
              onClose={() => setDeleting(null)}
            />
          )}
        </div>
      </SideSection>
    </div>
  );
}
