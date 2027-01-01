import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import DashboardSelect from '@/components/DashboardSelect';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { isFilterList, maxFilterOptions, maxFilters, maxName, type SqlFilter } from '../../shared/settings.ts';
import { FilterControl, type FilterSource } from './FilterBar.tsx';
import { missingNames, suggestFilter } from './filters.ts';

const kinds = [
  { value: 'period', label: 'Period' },
  { value: 'category', label: 'Category' },
  { value: 'name', label: 'Name' },
  { value: 'type', label: 'Type' },
  { value: 'choice', label: 'List of your own' },
  { value: 'number', label: 'Number' },
  { value: 'text', label: 'Text' },
] as const;
type Kind = (typeof kinds)[number]['value'];

const kindOf = (filter: SqlFilter): Kind => (filter.kind === 'column' ? filter.column : filter.kind);

/** The same filter, offering other values. */
function withKind({ name, label, hideLabel }: SqlFilter, kind: Kind): SqlFilter {
  const same = { name, label, ...(hideLabel && { hideLabel }) };
  switch (kind) {
    case 'period':
      return { ...same, kind, value: 'last-12-months' };
    case 'choice':
      return { ...same, kind, options: ['First', 'Second'], value: 'First' };
    case 'number':
      return { ...same, kind, value: 0 };
    case 'text':
      return { ...same, kind, value: '' };
    default:
      return { ...same, kind: 'column', column: kind, value: null };
  }
}

/** The name as the query would write it. */
const usage = (filter: SqlFilter) =>
  filter.kind === 'period' ? `$${filter.name}_from and $${filter.name}_to` : `$${filter.name}`;

/** Sets up the values that some queries leave open. */
export default function FilterEditor({
  queries,
  filters,
  source,
  onChange,
}: {
  /** The SQL that uses them. */
  queries: string[];
  filters: SqlFilter[];
  source: FilterSource;
  onChange: (filters: SqlFilter[]) => void;
}) {
  const id = useId();
  const missing = missingNames(queries, filters);
  // A period gives a value to two names.
  const suggestions = new Map(missing.map(name => [suggestFilter(name).name, suggestFilter(name)]));
  const full = filters.length >= maxFilters;
  const replace = (index: number, filter: SqlFilter) =>
    onChange(filters.map((other, place) => (place === index ? filter : other)));
  const add = (filter: SqlFilter) => onChange([...filters, filter]);
  /** A name that is not taken. */
  function freeName() {
    let number = filters.length + 1;
    while (filters.some(({ name }) => name === `filter_${number}`)) number++;
    return `filter_${number}`;
  }

  return (
    <div className="space-y-3">
      {filters.length > 0 && (
        <ul className="space-y-3">
          {filters.map((filter, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: The name is being edited, and the order never changes.
            <li key={index} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Label of the filter"
                  className="h-8 w-36"
                  maxLength={maxName}
                  value={filter.label}
                  onChange={event => replace(index, { ...filter, label: event.target.value })}
                />
                <Input
                  aria-label="Name in the query"
                  className="h-8 w-32 font-mono"
                  maxLength={40}
                  value={filter.name}
                  onChange={event =>
                    replace(index, { ...filter, name: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })
                  }
                />
                <DashboardSelect
                  aria-label="Kind of filter"
                  size="sm"
                  items={[...kinds]}
                  value={kindOf(filter)}
                  onValueChange={kind => replace(index, withKind(filter, kind as Kind))}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label={`Remove ${filter.label || filter.name}`}
                  onClick={() => onChange(filters.filter(other => other !== filter))}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              {filter.kind === 'choice' && (
                <Options filter={filter} onChange={changes => replace(index, { ...filter, ...changes })} />
              )}
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                <span>Starts as</span>
                <FilterControl
                  filter={filter}
                  value={filter.value}
                  source={source}
                  onChange={value => replace(index, { ...filter, value } as SqlFilter)}
                />
                <span>
                  Use as <code>{usage(filter)}</code>
                </span>
                <label htmlFor={`${id}-${index}-label`} className="ml-auto flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${index}-label`}
                    checked={!filter.hideLabel}
                    onCheckedChange={shown => replace(index, { ...filter, hideLabel: shown ? undefined : true })}
                  />
                  Show label
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!isFilterList(filters) && (
        <p role="alert" className="text-sm text-destructive">
          Each filter needs a label and a different name, which starts with a letter. The name today is taken.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!full &&
          [...suggestions.values()].map(filter => (
            <Button key={filter.name} type="button" variant="outline" size="sm" onClick={() => add(filter)}>
              <Plus aria-hidden="true" />
              Add filter for {usage(filter)}
            </Button>
          ))}
        {!full && missing.length === 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => add({ ...suggestFilter(freeName()), label: 'Filter' })}
          >
            <Plus aria-hidden="true" />
            Add filter
          </Button>
        )}
      </div>
    </div>
  );
}

function Options({
  filter,
  onChange,
}: {
  filter: Extract<SqlFilter, { kind: 'choice' }>;
  onChange: (changes: { options: string[]; value: string }) => void;
}) {
  const [draft, setDraft] = useState(filter.options.join('\n'));
  return (
    <Textarea
      aria-label="Options, one on each line"
      placeholder="One option on each line"
      value={draft}
      onChange={event => {
        setDraft(event.target.value);
        const lines = event.target.value.split('\n').map(line => line.trim());
        const options = [...new Set(lines.filter(Boolean))].slice(0, maxFilterOptions);
        onChange({ options, value: options.includes(filter.value) ? filter.value : (options[0] ?? '') });
      }}
    />
  );
}
