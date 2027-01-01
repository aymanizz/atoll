import type { SqlFilter } from '../../shared/settings.ts';
import type { FilterChoices } from './filters.ts';

/** What this browser picked in the filters of widgets, by the widget's ID. */
const storageKey = 'atoll-sql-filters';

type ChoiceStorage = Pick<Storage, 'getItem' | 'setItem'>;

function readAll(storage: ChoiceStorage): Record<string, FilterChoices> {
  const saved: unknown = JSON.parse(storage.getItem(storageKey) ?? '{}');
  return saved && typeof saved === 'object' ? (saved as Record<string, FilterChoices>) : {};
}

/** Each is checked against its filter when it is used. */
export function readChoices(storage: ChoiceStorage, id: string): FilterChoices {
  try {
    const all = readAll(storage);
    const choices = Object.hasOwn(all, id) ? all[id] : null;
    return choices && typeof choices === 'object' ? choices : {};
  } catch {
    return {};
  }
}

/** The choices that differ from where the filters start, so that the others follow changes to the widget. */
export const withoutDefaults = (filters: SqlFilter[], choices: FilterChoices): FilterChoices =>
  Object.fromEntries(
    filters
      .filter(({ name, value }) => Object.hasOwn(choices, name) && choices[name] !== value)
      .map(({ name }) => [name, choices[name]]),
  );

export function storeChoices(storage: ChoiceStorage, id: string, choices: FilterChoices) {
  const { [id]: _, ...others } = readAll(storage);
  const next = Object.keys(choices).length > 0 ? { ...others, [id]: choices } : others;
  storage.setItem(storageKey, JSON.stringify(next));
}
