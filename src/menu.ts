import type { MenuGroup } from '../shared/settings.ts';
import { views, type View } from '../shared/views.ts';
import { moveItem } from './page-layout.ts';

/** The group that is always first and has no name. New pages go in it. */
export const mainGroup = 'main';
/** Holds SQL until it is moved. */
const toolsGroup = 'tools';

const mainViews: View[] = ['overview', 'month', 'trends', 'transactions', 'recurring', 'merchants'];

/**
 * The groups of the menu, each with its pages: names of built-in ones and IDs of those the user made. Pages that no
 * longer exist are left out. Any without a place, such as new ones, join the first group.
 */
export function readMenu(saved: MenuGroup[] | undefined, pageIds: string[]): MenuGroup[] {
  const known = new Set<string>([...mainViews, ...pageIds, 'sql']);
  const groups = (saved ?? []).map(group => ({
    ...group,
    // Each page is listed once, where it is first found.
    items: group.items.filter(id => known.delete(id)),
  }));
  const main = groups.find(({ id }) => id === mainGroup) ?? { id: mainGroup, name: '', items: [] };
  const others = groups.filter(group => group !== main);
  let place = 0;
  for (const view of mainViews) {
    const index = main.items.indexOf(view);
    if (index !== -1) {
      place = index + 1;
    } else if (known.has(view)) {
      main.items.splice(place, 0, view);
      place += 1;
    }
  }
  main.items.push(...pageIds.filter(id => known.has(id)));
  if (known.has('sql')) {
    const tools = others.find(({ id }) => id === toolsGroup);
    if (tools) tools.items.push('sql');
    else others.push({ id: toolsGroup, name: 'Tools', items: ['sql'] });
  }
  return [main, ...others];
}

/** The menu without the pages that the user hid. The Overview stays when nothing else would be left. */
export function shownMenu(groups: MenuGroup[], hidden: string[] = []): MenuGroup[] {
  const keep = (wanted: (id: string) => boolean) =>
    groups.map(group => ({ ...group, items: group.items.filter(wanted) }));
  const shown = keep(id => !hidden.includes(id));
  return shown.some(({ items }) => items.length > 0) ? shown : keep(id => id === 'overview');
}

/** The page that the app starts on: the Overview, or the first in the menu when the user hid that. */
export function startPage(shown: MenuGroup[]): { view: View; page: string | null } {
  const pages = shown.flatMap(({ items }) => items);
  const first = pages.includes('overview') ? 'overview' : pages[0];
  const view = views.find(name => name === first);
  return view ? { view, page: null } : { view: 'page', page: first };
}

/** The pages in the bar at the bottom of a phone: the first four of the menu, whatever their group. */
export const barPages = (groups: MenuGroup[]) => groups.flatMap(({ items }) => items).slice(0, 4);

/** The menu as one list: the first group's pages, then each other group followed by its own. */
export const menuRows = ([main, ...others]: MenuGroup[]) => [
  ...main.items,
  ...others.flatMap(({ id, items }) => [id, ...items]),
];

/** Puts a page at a place in that list. What it comes after decides its group. */
export function moveToRow(groups: MenuGroup[], id: string, to: number): MenuGroup[] {
  const rows = moveItem(
    menuRows(groups).map(row => ({ id: row })),
    id,
    to,
  ).map(row => row.id);
  const moved = groups.map(group => ({ ...group, items: [] as string[] }));
  let current = moved[0];
  for (const row of rows) {
    const group = moved.find(other => other.id === row);
    if (group) current = group;
    else current.items.push(row);
  }
  return moved;
}

/** Drops a page on a row, which makes way for it. An empty group takes it in from either side. */
export function dropOnRow(groups: MenuGroup[], id: string, over: string) {
  const rows = menuRows(groups);
  const to = rows.indexOf(over);
  const intoEmpty = rows.indexOf(id) > to && groups.some(group => group.id === over && group.items.length === 0);
  return moveToRow(groups, id, intoEmpty ? to + 1 : to);
}

/** Moves a group with its pages. The first one stays first. */
export function moveGroup([main, ...others]: MenuGroup[], id: string, by: -1 | 1): MenuGroup[] {
  return [main, ...moveItem(others, id, others.findIndex(group => group.id === id) + by)];
}

/** Takes a group away and keeps its pages, in the first group. */
export function removeGroup(groups: MenuGroup[], id: string): MenuGroup[] {
  const removed = groups.find(group => group.id === id);
  const [main, ...others] = groups.filter(group => group !== removed);
  return [{ ...main, items: [...main.items, ...(removed?.items ?? [])] }, ...others];
}
