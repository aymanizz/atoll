// Filters that several SQL widgets on a page have in common can be shown once, at the top of the page.
import type { PageItem, PageRule, Settings, SqlFilter } from '../../shared/settings.ts';
import { chosenValue, type FilterChoices } from './filters.ts';

/** Whether two filters have the same name and offer the same values. They can have other labels and starting values. */
function matches(a: SqlFilter, b: SqlFilter) {
  if (a.name !== b.name || a.kind !== b.kind) return false;
  if (a.kind === 'column') return a.column === (b as typeof a).column;
  if (a.kind !== 'choice') return true;
  const { options } = b as typeof a;
  return a.options.length === options.length && a.options.every(option => options.includes(option));
}

const filtersOn = (items: PageItem[], widgets: Settings['sqlWidgets']) =>
  items.flatMap(({ id }) => (Object.hasOwn(widgets, id) ? [widgets[id].filters ?? []] : []));

/** Whether a page has widgets that could have a filter in common. */
export const canShareFilters = (items: PageItem[], widgets: Settings['sqlWidgets']) =>
  filtersOn(items, widgets).filter(filters => filters.length > 0).length > 1;

/** The filters that at least two widgets on a page have, each as the first of them has it. */
export function commonFilters(items: PageItem[], widgets: Settings['sqlWidgets']): SqlFilter[] {
  const lists = filtersOn(items, widgets);
  const common = new Map<string, SqlFilter>();
  lists.forEach((filters, index) => {
    for (const filter of filters) {
      const shared = lists.slice(index + 1).some(others => others.some(other => matches(filter, other)));
      if (shared && !common.has(filter.name)) common.set(filter.name, filter);
    }
  });
  return [...common.values()];
}

/** Filters with their labels shown or hidden as the page has them. Others keep what their widget has. */
export const withLabels = (filters: SqlFilter[], labels: PageRule['filterLabels'] = {}): SqlFilter[] =>
  filters.map(filter => {
    if (!Object.hasOwn(labels, filter.name)) return filter;
    const { hideLabel: _, ...shown } = filter;
    return labels[filter.name] ? shown : { ...shown, hideLabel: true };
  });

/** What the page sets a widget's filters to, by name. Leaves out filters that the widget has to itself. */
export const pageValues = (filters: SqlFilter[], common: SqlFilter[], choices: FilterChoices): FilterChoices =>
  Object.fromEntries(
    common
      .filter(shared => filters.some(filter => matches(filter, shared)))
      .map(shared => [shared.name, chosenValue(shared, choices)]),
  );
