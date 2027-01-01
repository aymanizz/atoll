import { useId, useMemo, useState } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import PeriodPicker from '@/components/PeriodPicker';
import SearchPicker from '@/components/SearchPicker';
import { Input } from '@/components/ui/input';
import type { SqlFilter } from '../../shared/settings.ts';
import type { Transaction } from '../../shared/snapshot.ts';
import { chosenValue, columnValues, type FilterChoices } from './filters.ts';

/** What filters need to offer their values. */
export interface FilterSource {
  transactions: Transaction[];
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
}

type FilterValue = SqlFilter['value'];

/** The filters of a query, to change what it shows. */
export default function FilterBar({
  filters,
  choices,
  source,
  onChange,
}: {
  filters: SqlFilter[];
  choices: FilterChoices;
  source: FilterSource;
  onChange: (name: string, value: FilterValue) => void;
}) {
  if (filters.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {filters.map(filter => (
        <div key={filter.name} className="flex max-w-full min-w-0 items-center gap-2">
          <span className={filter.hideLabel ? 'sr-only' : 'shrink-0 text-[13px] text-muted-foreground'}>
            {filter.label}
          </span>
          <FilterControl
            filter={filter}
            value={chosenValue(filter, choices)}
            source={source}
            onChange={value => onChange(filter.name, value)}
          />
        </div>
      ))}
    </div>
  );
}

/** Picks a value for one filter. */
export function FilterControl({
  filter,
  value,
  source,
  onChange,
}: {
  filter: SqlFilter;
  value: FilterValue;
  source: FilterSource;
  onChange: (value: FilterValue) => void;
}) {
  const column = filter.kind === 'column' ? filter.column : null;
  const { transactions, today, yearStart } = source;
  const values = useMemo(() => (column ? columnValues(transactions, column) : []), [transactions, column]);
  switch (filter.kind) {
    case 'period':
      return <PeriodPicker value={String(value)} today={today} yearStart={yearStart} onChange={onChange} />;
    case 'column': {
      // One that the data no longer has stays listed.
      const names = typeof value === 'string' && !values.includes(value) ? [value, ...values] : values;
      if (filter.column === 'name') {
        return (
          <SearchPicker
            label={filter.label}
            placeholder={`Search ${filter.label.toLowerCase()}`}
            options={[{ key: '', name: 'All' }, ...names.map(name => ({ key: name, name }))]}
            onChange={([next]) => onChange(next || null)}
          >
            <span className="max-w-48 truncate">{value ?? 'All'}</span>
          </SearchPicker>
        );
      }
      return (
        <DashboardSelect
          aria-label={filter.label}
          size="sm"
          className="max-w-full min-w-0"
          items={[{ value: '', label: 'All' }, ...names.map(name => ({ value: name, label: name }))]}
          value={String(value ?? '')}
          onValueChange={next => onChange(next || null)}
        />
      );
    }
    case 'choice':
      return (
        <DashboardSelect
          aria-label={filter.label}
          size="sm"
          className="max-w-full min-w-0"
          items={filter.options.map(option => ({ value: option, label: option }))}
          value={String(value)}
          onValueChange={onChange}
        />
      );
    default:
      return (
        <TypedValue
          // Starts again when the value changes elsewhere.
          key={String(value)}
          label={filter.label}
          number={filter.kind === 'number'}
          value={String(value ?? '')}
          onChange={onChange}
        />
      );
  }
}

/** Applied on Enter or on leaving the field, so that a query does not run for every letter. */
function TypedValue({
  label,
  number,
  value,
  onChange,
}: {
  label: string;
  number: boolean;
  value: string;
  onChange: (value: FilterValue) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  function apply() {
    if (draft === value) return;
    if (!number) onChange(draft);
    else if (draft.trim() !== '' && Number.isFinite(Number(draft))) onChange(Number(draft));
    else setDraft(value);
  }
  return (
    <Input
      id={id}
      aria-label={label}
      inputMode={number ? 'decimal' : undefined}
      className={`h-8 ${number ? 'w-24' : 'w-40'}`}
      maxLength={number ? 20 : 200}
      value={draft}
      onChange={event => setDraft(event.target.value)}
      onBlur={apply}
      onKeyDown={event => {
        if (event.key !== 'Enter') return;
        // It may be inside a form.
        event.preventDefault();
        apply();
      }}
    />
  );
}
