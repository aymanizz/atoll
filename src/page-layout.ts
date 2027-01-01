import type { PageItem, PageRule, Settings, WidgetWidth } from '../shared/settings.ts';

export type Pages = Settings['pages'];

/** The key of the Overview among the pages. */
export const overviewPage = 'overview';

/** Every built-in widget, in the order that the Overview starts with. */
export const builtIns = [
  { id: 'balance', title: 'Balance', width: 'full' },
  { id: 'insights', title: 'Worth a look', width: 'full' },
  { id: 'goals', title: 'Savings goals', width: 'full' },
  { id: 'emergency', title: 'Emergency savings', width: 'full' },
  { id: 'month', title: 'This month so far', width: 'full' },
  { id: 'plan', title: 'This month’s plan', width: 'full' },
  { id: 'budgets', title: 'Budgets', width: 'full' },
  { id: 'pace', title: 'Spending this month', width: 'half' },
  { id: 'categories', title: 'This month by category', width: 'half' },
  { id: 'ahead', title: 'Balance ahead', width: 'half' },
  { id: 'due', title: 'Due in the next 30 days', width: 'half' },
  { id: 'latest', title: 'Latest transactions', width: 'full' },
] as const satisfies { id: string; title: string; width: WidgetWidth }[];
export type BuiltInId = (typeof builtIns)[number]['id'];

export const findBuiltIn = (id: string) => builtIns.find(builtIn => builtIn.id === id);

/**
 * The widgets on a page, without any that no longer exist. Built-in ones that an update added take their usual place
 * on the Overview.
 */
export function readPage(key: string, rule: PageRule | undefined, widgetIds: string[]): PageItem[] {
  const seen = new Set<string>();
  const items = (rule?.items ?? []).filter(({ id, heading }) => {
    if (seen.has(id) || !(heading || findBuiltIn(id) || widgetIds.includes(id))) return false;
    seen.add(id);
    return true;
  });
  if (key !== overviewPage) return items;
  let place = 0;
  for (const { id, width } of builtIns) {
    const index = items.findIndex(item => item.id === id);
    if (index !== -1) {
      place = index + 1;
    } else if (!rule?.hidden?.includes(id)) {
      items.splice(place, 0, { id, width });
      place += 1;
    }
  }
  return items;
}

/** A page with other widgets, as it is saved. */
export function withItems(key: string, rule: PageRule | undefined, items: PageItem[]): PageRule {
  const name = rule?.name ?? '';
  const shared = {
    ...(rule?.sharedFilters && { sharedFilters: rule.sharedFilters }),
    ...(rule?.filterLabels && { filterLabels: rule.filterLabels }),
  };
  if (key !== overviewPage) return { name, ...(rule?.icon && { icon: rule.icon }), items, ...shared };
  const hidden = builtIns.map(({ id }) => id).filter(id => !items.some(item => item.id === id));
  return { name, items, ...(hidden.length > 0 && { hidden }), ...shared };
}

/** Puts an item at a place, or at the nearest end. */
export function moveItem<Item extends { id: string }>(items: Item[], id: string, to: number) {
  const moved = items.find(item => item.id === id);
  if (!moved) return items;
  const others = items.filter(item => item !== moved);
  others.splice(Math.max(0, to), 0, moved);
  return others;
}

export const resizeItem = (items: PageItem[], id: string, width: WidgetWidth) =>
  items.map(item => (item.id === id ? { ...item, width } : item));

/** Takes a deleted widget off every page. */
export function withoutWidget(pages: Pages, id: string): Pages {
  return Object.fromEntries(
    Object.entries(pages).map(([key, page]) => [
      key,
      page.items.some(item => item.id === id) ? { ...page, items: page.items.filter(item => item.id !== id) } : page,
    ]),
  );
}

/** Widens each half without another beside it, so that no row has a gap. */
export function fillRows<Item extends { width: WidgetWidth }>(items: Item[]): Item[] {
  let beside = false;
  return items.map((item, index) => {
    if (item.width === 'full' || beside) {
      beside = false;
      return item;
    }
    beside = items[index + 1]?.width === 'half';
    return beside ? item : { ...item, width: 'full' };
  });
}
