import { z } from 'zod';
import { maxPageItems, maxWidgets, type Settings, type SettingsChange } from '../../shared/settings.ts';
import type { MonzoSnapshot } from '../../shared/snapshot.ts';
import { simpleFields, sqlFields } from '../../shared/widget-schema.ts';
import {
  checkWidget,
  findBuiltIn,
  overviewPage,
  readPage,
  spendingCategories,
  widgetGuide,
  widgetTitle,
  withItems,
  type Derived,
} from './calculations.ts';
import type { AssistantStore } from './server.ts';
import { findAccount, listNames, nameInput, readAll, Refusal, sameName } from './tool.ts';

const categoryOptions = ({ visible }: Derived, settings: Settings) =>
  spendingCategories(visible, settings.categoryNames, Object.keys(settings.recurringCategories));

const widgetIds = ({ widgets, sqlWidgets }: Settings) => [...Object.keys(widgets), ...Object.keys(sqlWidgets)];

const pageName = (key: string, settings: Settings) =>
  key === overviewPage ? 'Overview' : (settings.pages[key]?.name ?? '');

const pageKeys = ({ pages }: Settings) => [...new Set([overviewPage, ...Object.keys(pages)])];

/** Explains how to write a widget, with the owner's categories. */
export function describeWidgetFormat(snapshot: MonzoSnapshot) {
  const { settings } = snapshot.settings;
  return { guide: widgetGuide(categoryOptions(readAll(snapshot), settings)) };
}

/** Every page with its widgets, or the whole definition of one widget. */
export function describeWidgets(snapshot: MonzoSnapshot, id?: string) {
  const { settings } = snapshot.settings;
  const { accounts } = readAll(snapshot);
  const ids = widgetIds(settings);
  const ruleOf = (key: string) =>
    Object.hasOwn(settings.sqlWidgets, key) ? settings.sqlWidgets[key] : settings.widgets[key];
  const titleOf = (key: string) =>
    Object.hasOwn(settings.sqlWidgets, key)
      ? settings.sqlWidgets[key].name
      : widgetTitle(settings.widgets[key], settings.categoryNames);
  if (id !== undefined) {
    if (!ids.includes(id)) throw new Refusal('No widget that the owner made has that ID.');
    const { accounts: chosen, ...widget } = ruleOf(id);
    return {
      id,
      kind: 'queries' in widget ? 'sql' : 'simple',
      accounts: chosen
        ? accounts.filter(account => chosen.includes(account.id)).map(({ label }) => label)
        : 'Those in view',
      widget,
    };
  }
  return {
    pages: pageKeys(settings).map(key => ({
      id: key,
      name: pageName(key, settings),
      widgets: readPage(key, settings.pages[key], ids).map(item => ({
        id: item.id,
        ...(item.heading
          ? { subheading: item.heading }
          : { title: findBuiltIn(item.id)?.title ?? titleOf(item.id), width: item.width }),
      })),
    })),
    madeByOwner: ids.map(key => ({
      id: key,
      title: titleOf(key),
      kind: Object.hasOwn(settings.sqlWidgets, key) ? 'sql' : 'simple',
    })),
  };
}

const placement = {
  id: z.string().max(500).describe('The widget to replace, from list_widgets. Leave out to add one').optional(),
  page: nameInput('The page a new widget goes on, by its name or ID. The Overview when left out').optional(),
  width: z.enum(['half', 'full']).describe('How much of a wide screen a new widget takes').optional(),
  accounts: z
    .array(nameInput('An account by its ID or name from get_overview'))
    .max(50)
    .describe(
      'The accounts it always counts. Empty to follow the accounts in view, which is how a new widget starts. When replacing one, leave out to keep its accounts',
    )
    .optional(),
};

export const widgetInput = z.object({ ...placement, ...simpleFields });

export const sqlWidgetInput = z.object({ ...placement, ...sqlFields });

type Input = z.output<typeof widgetInput> | z.output<typeof sqlWidgetInput>;

/** The changes that add a widget to a page, or replace one where it is. */
export function widgetChanges(store: AssistantStore, { id, page, width, accounts, ...written }: Input) {
  const settings = store.settings();
  const section = 'queries' in written ? 'sqlWidgets' : 'widgets';
  const old = id !== undefined && Object.hasOwn(settings[section], id) ? settings[section][id] : undefined;
  if (id !== undefined && !old) {
    throw new Refusal('No widget of this kind has that ID. Use list_widgets to find it.');
  }
  if (!old && widgetIds(settings).length >= maxWidgets) throw new Refusal('There is no room for more widgets.');

  const derived = readAll(store.snapshot());
  const checked = checkWidget(written, categoryOptions(derived, settings));
  if ('problems' in checked) throw new Refusal(checked.problems.join(' '));
  const chosen = accounts
    ? [...new Set(accounts.map(wanted => findAccount(derived.accounts, wanted).id))]
    : (old?.accounts ?? []);
  const rule = { ...checked.widget.rule, ...(chosen.length > 0 && { accounts: chosen }) };
  const key = id ?? crypto.randomUUID();
  const changes: SettingsChange[] = [{ section, key, value: rule }];
  if (old) {
    if (page !== undefined || width !== undefined) {
      throw new Refusal('Only a new widget is given a page and width. The owner can move this one.');
    }
    return { key, page: null, changes };
  }

  const keys = pageKeys(settings);
  const wanted = page ?? overviewPage;
  const pageKey =
    keys.find(other => other === wanted) ?? keys.find(other => sameName(pageName(other, settings), wanted));
  if (pageKey === undefined) {
    throw new Refusal(`No page is called that. Pages: ${listNames(keys.map(other => pageName(other, settings)))}.`);
  }
  const saved = settings.pages[pageKey];
  const items = readPage(pageKey, saved, widgetIds(settings));
  if (items.length >= maxPageItems) throw new Refusal('That page is full.');
  changes.push({
    section: 'pages',
    key: pageKey,
    value: withItems(pageKey, saved, [...items, { id: key, width: width ?? 'half' }]),
  });
  return { key, page: pageName(pageKey, settings), changes };
}
