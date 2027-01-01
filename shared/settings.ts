// The user's choices, saved by the Worker and applied by the dashboard.
import { isOnboardingStep, type OnboardingSettings } from './onboarding.ts';
import {
  isLookName,
  isLookOption,
  isThemeColors,
  isThemeName,
  type LookName,
  type LookOptions,
  type ThemeColors,
  type ThemeName,
} from './theme.ts';

export const frequencies = ['Weekly', 'Every 2 weeks', 'Every 4 weeks', 'Monthly', 'Every 3 months', 'Yearly'] as const;
export type Frequency = (typeof frequencies)[number];

/** The user's choices for one payer. */
export interface PayRule {
  name: string;
  /** "never" when payments from this payer are not pay. */
  frequency: Frequency | 'auto' | 'never';
  /** Whether monthly pay that arrives late in a month is for the next one. */
  countsTowards: 'arrival' | 'next';
}

/** The user's choice for a payee, or for payments of one amount to that payee. */
export interface RecurringRule {
  name: string;
  /** "never" leaves out payments that would be found automatically. */
  frequency: Frequency | 'never';
  /** Null for every payment to the payee. */
  amountPence: number | null;
}

/** Why a recurring payment is not expected, which Monzo does not say. A free period counts as paused. */
export type Hold =
  | { kind: 'cancelled' }
  | {
      kind: 'paused';
      /** The date payments start again, as YYYY-MM-DD. Missing when it is not known. */
      until?: string;
    };

/** Unspent money that a budget carries from one month or year to the next. */
export interface Carry {
  /** The first date of a month or year that carries over, as YYYY-MM-DD. */
  from: string;
  /** Already carried into that one. */
  pence: number;
}

/** What to spend each month or year on some categories together. */
export interface BudgetRule {
  /** Empty to describe it by its categories. */
  name: string;
  amountPence: number;
  /** Whether it covers only the categories listed, or everything except them. */
  covers: 'only' | 'except';
  /** As imported. */
  categories: string[];
  /** IDs of the accounts whose spending counts. Missing for every account, including any added later. */
  accounts?: string[];
  /** Runs for a year, from the date it starts in Settings. Missing for a calendar month. */
  period?: 'year';
  /** IDs of transactions that do not count, though their category does. Missing when there are none. */
  leftOut?: string[];
  /** Missing when unspent money does not carry over. */
  carry?: Carry;
}

/** Empty until the user chooses to save each month. */
export interface PlanSettings {
  /** What to save each calendar month, before anything is spent. */
  savePence?: number;
}

/** Empty until the user chooses a pot. */
export interface EmergencySettings {
  /** IDs of the pots kept for emergencies. */
  pots?: string[];
  /** Categories that would still have to be paid for, as imported. Missing for the ones it starts with. */
  categories?: string[];
}

/** Empty until a theme is chosen. */
export interface ThemeSettings extends Partial<LookOptions> {
  look?: LookName;
  /** The colours of the first look, kept while another look is in use. */
  name?: ThemeName;
  /** Kept while another theme is in use. */
  custom?: ThemeColors;
}

/** When the user's year starts, such as a financial year. */
export interface YearSettings {
  /** MM-DD. Missing for 1 January. */
  start?: string;
}

/** What AI assistants may do, when the dashboard has an address for them. Empty for reading only. */
export interface AssistantSettings {
  access?: 'off' | 'write';
}

export const widgetMeasures = ['spending', 'income', 'kept', 'count'] as const;
/** What a widget adds up. "count" is the number of payments. */
export type WidgetMeasure = (typeof widgetMeasures)[number];

/** Periods that move with the date, named as in the period picker. */
export const widgetPeriods = [
  'all',
  'this-month',
  'last-month',
  'last-30-days',
  'last-90-days',
  'last-12-months',
  'this-year',
  'last-year',
] as const;
export type WidgetPeriod = (typeof widgetPeriods)[number];

export type WidgetForm = 'figure' | 'chart' | 'categories' | 'merchants' | 'latest';

/** The ways each measure can be shown. Only spending has categories, and money kept is not from anyone. */
export const widgetForms: Record<WidgetMeasure, WidgetForm[]> = {
  spending: ['figure', 'chart', 'categories', 'merchants', 'latest'],
  count: ['figure', 'chart', 'categories', 'merchants', 'latest'],
  income: ['figure', 'chart', 'merchants', 'latest'],
  kept: ['figure', 'chart', 'latest'],
};

/** Whether a measure can count only some categories or merchants. */
export const canNarrow = (measure: WidgetMeasure) => measure === 'spending' || measure === 'count';

/** A card that the user made. */
export interface WidgetRule {
  /** Empty to describe it by what it counts. */
  name: string;
  /** Shown under the name. Missing for none. */
  description?: string;
  measure: WidgetMeasure;
  /** Whether it counts only the categories listed, or everything except them. */
  covers: 'only' | 'except';
  /** As imported. */
  categories: string[];
  /** Names as shown on transactions. Missing for every merchant. */
  merchants?: string[];
  /** IDs of the accounts it always counts. Missing to follow the account filter. */
  accounts?: string[];
  period: WidgetPeriod;
  show: WidgetForm;
  /** What a figure is compared with. Missing for nothing. */
  compareWith?: 'last-year' | 'before';
  /** Shown straight on the page. Missing for a card. */
  plain?: true;
}

/** Columns that a SQL filter can offer the values of. */
export const filterColumns = ['category', 'name', 'type'] as const;
export type FilterColumn = (typeof filterColumns)[number];

/** A value in a query that can be changed without editing it. The value saved is the one it starts with. */
export type SqlFilter = {
  /** What the query calls it, without the dollar sign. */
  name: string;
  label: string;
  /** Shows only the control. Missing to show the label beside it. */
  hideLabel?: true;
} & (
  | { kind: 'period'; value: string }
  /** Null for every value. */
  | { kind: 'column'; column: FilterColumn; value: string | null }
  | { kind: 'choice'; options: string[]; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
);

/** A query saved on the SQL page. */
export interface QueryRule {
  name: string;
  sql: string;
  /** Missing for none. */
  filters?: SqlFilter[];
}

export const sqlWidgetForms = ['figure', 'chart', 'list', 'table'] as const;
export type SqlWidgetForm = (typeof sqlWidgetForms)[number];

/** One of the queries of a widget. */
export interface SqlWidgetQuery {
  /** Empty to name its results after their columns. */
  name: string;
  sql: string;
  /** Drawn as a line in a chart. Missing for bars. */
  line?: true;
  /** Queries in the same view are shown together, and the widget switches between views. Missing for all of them. */
  view?: string;
}

/** A card that shows the results of queries. It keeps its own copy of them. */
export interface SqlWidgetRule {
  name: string;
  /** Shown under the name. Missing for none. */
  description?: string;
  queries: SqlWidgetQuery[];
  /** Shared by its queries. Missing for none. */
  filters?: SqlFilter[];
  /** IDs of the accounts it always reads. Missing to follow the account filter. */
  accounts?: string[];
  show: SqlWidgetForm;
  /** Shows the first query as figures above the others. Missing to treat them alike. */
  summary?: true;
  /** Shown straight on the page. Missing for a card. */
  plain?: true;
}

export type WidgetWidth = 'half' | 'full';

/** A widget on a page, or a subheading between them. */
export interface PageItem {
  /** A built-in widget's name, or an ID made when the widget or subheading is added. */
  id: string;
  /** Its share of a wide screen. Phones always use the full width. */
  width: WidgetWidth;
  /** What a subheading says. Missing for a widget. */
  heading?: string;
  /** Shown under a subheading. Missing for none. */
  description?: string;
}

/** Icons that a page can have in the menu. The first is for pages without a choice. */
export const pageIcons = [
  'grid',
  'star',
  'heart',
  'home',
  'family',
  'baby',
  'pet',
  'work',
  'study',
  'wallet',
  'savings',
  'card',
  'receipt',
  'chart',
  'target',
  'calendar',
  'groceries',
  'shopping',
  'clothes',
  'food',
  'coffee',
  'car',
  'train',
  'plane',
  'holiday',
  'energy',
  'phone',
  'repairs',
  'health',
  'fitness',
  'music',
  'film',
  'games',
  'gift',
  'garden',
] as const;
export type PageIcon = (typeof pageIcons)[number];

/** More than the filters that widgets on one page can have in common, in practice. */
const maxFilterLabels = 100;

/** The widgets on a page, in order. */
export interface PageRule {
  /** Empty for the Overview. */
  name: string;
  /** Never set for the Overview, which has its own. */
  icon?: PageIcon;
  items: PageItem[];
  /** Built-in widgets that the user took off the Overview. Others that are missing are new, so they are shown. */
  hidden?: string[];
  /** Shows filters that its SQL widgets have in common once, at the top. Missing to keep them in the widgets. */
  sharedFilters?: true;
  /** Whether the filters at the top show their labels, by name. Others do as in their first widget. */
  filterLabels?: Record<string, boolean>;
}

/** Pages listed together in the menu. */
export interface MenuGroup {
  /** "main" for the first group, and an ID made when it is added for others. */
  id: string;
  /** Empty for the first group. */
  name: string;
  /** Names of built-in pages and IDs of those the user made, in order. */
  items: string[];
}

/** Empty until the user changes the menu. */
export interface MenuSettings {
  groups?: MenuGroup[];
  /** Pages left out of the menu, by name or ID as in the groups. */
  hidden?: string[];
}

export interface Settings {
  /** Names the user gave to custom categories, by the category as imported. */
  categoryNames: Record<string, string>;
  /** Whether transfers with a payee are saved or moved. Payees without a choice use the default. */
  movedPayees: Record<string, boolean>;
  pay: Record<string, PayRule>;
  recurring: Record<string, RecurringRule>;
  /** Recurring payments the user paused or cancelled, by the ID of the last payment before that. A newer one ends it. */
  holds: Record<string, Hold>;
  /** Categories where payments that repeat are recurring even when the amount changes, as imported. */
  recurringCategories: Record<string, true>;
  /** By an ID made when each is added. */
  budgets: Record<string, BudgetRule>;
  plan: PlanSettings;
  emergency: EmergencySettings;
  /** When suggestions on the Overview were dismissed, as YYYY-MM-DD, by suggestion. */
  dismissed: Record<string, string>;
  /** Accounts left out of every page, by ID. Settings calls them excluded. */
  hiddenAccounts: Record<string, true>;
  year: YearSettings;
  theme: ThemeSettings;
  assistant: AssistantSettings;
  onboarding: OnboardingSettings;
  /** By an ID made when each is added. */
  widgets: Record<string, WidgetRule>;
  /** By an ID made when each is added, or "overview" once its layout is changed. */
  pages: Record<string, PageRule>;
  menu: MenuSettings;
  /** Saved on the SQL page, by an ID made when each is added. */
  queries: Record<string, QueryRule>;
  /** By an ID made when each is added. Apart from the other widgets, so that an older dashboard can ignore them. */
  sqlWidgets: Record<string, SqlWidgetRule>;
}

export type SettingsSection = keyof Settings;

/** Changes one choice, so that devices do not overwrite each other's. */
export interface SettingsChange {
  section: SettingsSection;
  key: string;
  /** Null removes the choice. */
  value: unknown;
}

export interface SavedSettings {
  /** Goes up with every save. */
  revision: number;
  settings: Settings;
}

export const noSettings: SavedSettings = {
  revision: 0,
  settings: {
    categoryNames: {},
    movedPayees: {},
    pay: {},
    recurring: {},
    holds: {},
    // Where most bills and subscriptions are, until the user chooses others.
    recurringCategories: { Bills: true, Entertainment: true },
    budgets: {},
    plan: {},
    emergency: {},
    dismissed: {},
    hiddenAccounts: {},
    year: {},
    theme: {},
    assistant: {},
    onboarding: {},
    widgets: {},
    pages: {},
    menu: {},
    queries: {},
    sqlWidgets: {},
  },
};

const maxText = 500;
const maxChoices = 2000;
/** Ten million pounds, in pence. */
export const maxBudget = 1_000_000_000;
const maxCategories = 200;
/** Transactions left out of one budget. */
export const maxLeftOut = 500;

export const maxWidgets = 100;
export const maxPages = 20;
/** Widgets on one page. */
export const maxPageItems = 60;
export const maxMenuGroups = 20;
/** Letters in the name of a page, widget, subheading or group. */
export const maxName = 60;
/** Letters in the description of a widget or subheading. */
export const maxDescription = 300;

export const maxQueries = 100;
/** Letters in one query. */
export const maxSql = 20_000;
/** Letters in the name of a saved query. */
export const maxQueryName = 100;
/** Queries of one widget. */
export const maxWidgetQueries = 4;
export const maxFilters = 6;
/** Options of a filter with a list of its own. */
export const maxFilterOptions = 50;
/** Bytes of every setting together. They share one stored value, which cannot be over 2 MB. */
const maxSize = 1_500_000;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= maxText;

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= maxCategories && value.every(isText);

export function isFrequency(value: unknown): value is Frequency {
  return frequencies.some(frequency => frequency === value);
}

/** Whether text is a month and day that every year has, as MM-DD. */
export function isYearStart(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d\d-\d\d$/.test(value)) return false;
  const [month, day] = value.split('-').map(Number);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(month);
}

/** The days that a month, from 1, has in every year. */
export function daysInMonth(month: number) {
  // 2023 is not a leap year.
  return new Date(2023, month, 0).getDate();
}

export function isPayRule(value: unknown): value is PayRule {
  if (!value || typeof value !== 'object') return false;
  const { name, frequency, countsTowards } = value as Partial<PayRule>;
  return (
    isText(name) &&
    (frequency === 'auto' || frequency === 'never' || isFrequency(frequency)) &&
    (countsTowards === 'arrival' || countsTowards === 'next')
  );
}

export function isRecurringRule(value: unknown): value is RecurringRule {
  if (!value || typeof value !== 'object') return false;
  const { name, frequency, amountPence } = value as Partial<RecurringRule>;
  return (
    isText(name) &&
    (frequency === 'never' || isFrequency(frequency)) &&
    (amountPence === null || Number.isSafeInteger(amountPence))
  );
}

/** Whether text is a date that exists, as YYYY-MM-DD. */
function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  // Some engines move a day that a month lacks into the next one.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export function isHold(value: unknown): value is Hold {
  if (!value || typeof value !== 'object') return false;
  const { kind, until } = value as { kind?: unknown; until?: unknown };
  return kind === 'cancelled' ? until === undefined : kind === 'paused' && (until === undefined || isDate(until));
}

/** Whether it is an amount above zero, in pence. */
function isAmount(value: unknown) {
  return Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= maxBudget;
}

function isCarry(value: unknown): value is Carry {
  if (!value || typeof value !== 'object') return false;
  const { from, pence } = value as Partial<Carry>;
  return isDate(from) && (pence === 0 || isAmount(pence));
}

export function isBudgetRule(value: unknown): value is BudgetRule {
  if (!value || typeof value !== 'object') return false;
  const { name, amountPence, covers, categories, accounts, period, leftOut, carry } = value as Partial<BudgetRule>;
  return (
    isText(name) &&
    isAmount(amountPence) &&
    (covers === 'only' || covers === 'except') &&
    isTextList(categories) &&
    // Leaving nothing out covers all spending. Covering nothing is a mistake.
    (covers === 'except' || categories.length > 0) &&
    (accounts === undefined || (isTextList(accounts) && accounts.length > 0)) &&
    (period === undefined || period === 'year') &&
    (leftOut === undefined || (Array.isArray(leftOut) && leftOut.length <= maxLeftOut && leftOut.every(isText))) &&
    (carry === undefined || isCarry(carry))
  );
}

const isName = (value: unknown) => isText(value) && value.length <= maxName;

const isDescription = (value: unknown) =>
  value === undefined || (isText(value) && value !== '' && value.length <= maxDescription);

export function isWidgetRule(value: unknown): value is WidgetRule {
  if (!value || typeof value !== 'object') return false;
  const { name, description, measure, covers, categories, merchants, accounts, period, show, compareWith, plain } =
    value as Partial<WidgetRule>;
  if (!measure || !widgetMeasures.includes(measure)) return false;
  return (
    isName(name) &&
    isDescription(description) &&
    (plain === undefined || plain === true) &&
    (covers === 'only' || covers === 'except') &&
    isTextList(categories) &&
    (covers === 'except' || categories.length > 0) &&
    (merchants === undefined || (isTextList(merchants) && merchants.length > 0)) &&
    (canNarrow(measure) || (covers === 'except' && categories.length === 0 && merchants === undefined)) &&
    (accounts === undefined || (isTextList(accounts) && accounts.length > 0)) &&
    widgetPeriods.some(known => known === period) &&
    widgetForms[measure].some(known => known === show) &&
    (compareWith === undefined ||
      ((compareWith === 'last-year' || compareWith === 'before') && show === 'figure' && period !== 'all'))
  );
}

/** What a filter is called in a query. A period has two dates. */
export const filterVariables = ({ name, kind }: Pick<SqlFilter, 'name' | 'kind'>) =>
  kind === 'period' ? [`${name}_from`, `${name}_to`] : [name];

/** Whether a filter can have a value, which may come from an earlier version of it. */
export function acceptsValue(filter: SqlFilter, value: unknown) {
  switch (filter.kind) {
    case 'period':
      return widgetPeriods.some(known => known === value) || isDates(value);
    case 'column':
      return value === null || isText(value);
    case 'choice':
      return filter.options.some(option => option === value);
    case 'number':
      return Number.isFinite(value);
    default:
      return isText(value);
  }
}

/** Whether text is two dates in order, such as 2026-01-01..2026-01-31. */
function isDates(value: unknown) {
  const dates = typeof value === 'string' ? value.split('..') : [];
  return dates.length === 2 && dates.every(isDate) && dates[0] <= dates[1];
}

const isFilterName = (value: unknown) => typeof value === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(value);

function isSqlFilter(value: unknown): value is SqlFilter {
  if (!value || typeof value !== 'object') return false;
  const filter = value as SqlFilter;
  if (!isFilterName(filter.name)) return false;
  if (!isName(filter.label) || filter.label === '') return false;
  if (filter.hideLabel !== undefined && filter.hideLabel !== true) return false;
  if (!['period', 'column', 'choice', 'number', 'text'].includes(filter.kind)) return false;
  if (filter.kind === 'column' && !filterColumns.includes(filter.column)) return false;
  if (
    filter.kind === 'choice' &&
    !(isTextList(filter.options) && filter.options.length > 0 && filter.options.length <= maxFilterOptions)
  )
    return false;
  return acceptsValue(filter, filter.value);
}

/** Whether filters are complete, and no two have the same name in a query. */
export function isFilterList(value: unknown): value is SqlFilter[] {
  if (!Array.isArray(value) || value.length > maxFilters || !value.every(isSqlFilter)) return false;
  const names = ['today', ...value.flatMap(filterVariables)];
  return new Set(names).size === names.length;
}

const isSql = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.length <= maxSql;

export function isQueryRule(value: unknown): value is QueryRule {
  if (!value || typeof value !== 'object') return false;
  const { name, sql, filters } = value as Partial<QueryRule>;
  return (
    isText(name) &&
    name !== '' &&
    name.length <= maxQueryName &&
    isSql(sql) &&
    (filters === undefined || isFilterList(filters))
  );
}

function isSqlWidgetQuery(value: unknown): value is SqlWidgetQuery {
  if (!value || typeof value !== 'object') return false;
  const { name, sql, line, view } = value as Partial<SqlWidgetQuery>;
  return (
    isName(name) &&
    isSql(sql) &&
    (line === undefined || line === true) &&
    (view === undefined || (isName(view) && view !== ''))
  );
}

export function isSqlWidgetRule(value: unknown): value is SqlWidgetRule {
  if (!value || typeof value !== 'object') return false;
  const { name, description, queries, filters, accounts, show, summary, plain } = value as Partial<SqlWidgetRule>;
  return (
    isName(name) &&
    name !== '' &&
    isDescription(description) &&
    Array.isArray(queries) &&
    queries.length > 0 &&
    queries.length <= maxWidgetQueries &&
    queries.every(isSqlWidgetQuery) &&
    (filters === undefined || isFilterList(filters)) &&
    (accounts === undefined || (isTextList(accounts) && accounts.length > 0)) &&
    sqlWidgetForms.some(known => known === show) &&
    // There has to be something under the summary.
    (summary === undefined || (summary === true && queries.length > 1 && show !== 'figure')) &&
    (plain === undefined || plain === true)
  );
}

function isPageItem(value: unknown): value is PageItem {
  if (!value || typeof value !== 'object') return false;
  const { id, width, heading, description } = value as Partial<PageItem>;
  if (!isText(id) || (width !== 'half' && width !== 'full')) return false;
  if (heading === undefined) return description === undefined;
  return isName(heading) && heading !== '' && width === 'full' && isDescription(description);
}

function isFilterLabels(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const labels = Object.entries(value);
  return (
    labels.length <= maxFilterLabels &&
    labels.every(([name, shown]) => isFilterName(name) && typeof shown === 'boolean')
  );
}

function isPageRule(value: unknown, key: string): value is PageRule {
  if (!value || typeof value !== 'object') return false;
  const { name, icon, items, hidden, sharedFilters, filterLabels } = value as Partial<PageRule>;
  return (
    isName(name) &&
    // The Overview has a name already, and other pages need one.
    (key === 'overview') === (name === '') &&
    (icon === undefined || (key !== 'overview' && pageIcons.includes(icon))) &&
    Array.isArray(items) &&
    items.length <= maxPageItems &&
    items.every(isPageItem) &&
    (hidden === undefined || isTextList(hidden)) &&
    (sharedFilters === undefined || sharedFilters === true) &&
    (filterLabels === undefined || isFilterLabels(filterLabels))
  );
}

function isMenuGroup(value: unknown): value is MenuGroup {
  if (!value || typeof value !== 'object') return false;
  const { id, name, items } = value as Partial<MenuGroup>;
  return isText(id) && isName(name) && (id === 'main') === (name === '') && isTextList(items);
}

const validators: Record<SettingsSection, (value: unknown, key: string) => boolean> = {
  categoryNames: isText,
  movedPayees: value => typeof value === 'boolean',
  pay: isPayRule,
  recurring: isRecurringRule,
  holds: isHold,
  recurringCategories: value => value === true,
  budgets: isBudgetRule,
  plan: (value, key) => key === 'savePence' && isAmount(value),
  emergency: (value, key) => (key === 'pots' || key === 'categories') && isTextList(value),
  dismissed: value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),
  hiddenAccounts: value => value === true,
  year: (value, key) => key === 'start' && isYearStart(value),
  theme: (value, key) => {
    if (key === 'look') return isLookName(value);
    if (key === 'name') return isThemeName(value);
    return key === 'custom' ? isThemeColors(value) : isLookOption(key, value);
  },
  assistant: (value, key) => key === 'access' && (value === 'off' || value === 'write'),
  onboarding: (value, key) => (key === 'step' ? isOnboardingStep(value) : key === 'closed' && value === true),
  widgets: isWidgetRule,
  pages: isPageRule,
  menu: (value, key) =>
    key === 'hidden'
      ? isTextList(value)
      : key === 'groups' && Array.isArray(value) && value.length <= maxMenuGroups && value.every(isMenuGroup),
  queries: isQueryRule,
  sqlWidgets: isSqlWidgetRule,
};

export function isSettingsChange(value: unknown): value is SettingsChange {
  if (!value || typeof value !== 'object') return false;
  const { section, key, value: choice } = value as Partial<SettingsChange>;
  return (
    typeof section === 'string' &&
    Object.hasOwn(validators, section) &&
    isText(key) &&
    (choice === null || validators[section](choice, key))
  );
}

/** Applies checked changes in order, and adds sections that the saved settings lack, as they start out. */
export function applyChanges(settings: Settings, changes: SettingsChange[]): Settings {
  if (changes.length === 0 && Object.keys(validators).every(section => Object.hasOwn(settings, section))) {
    return settings;
  }
  const sections = Object.fromEntries(
    Object.keys(validators).map(section => [
      section,
      new Map(Object.entries(settings[section as SettingsSection] ?? noSettings.settings[section as SettingsSection])),
    ]),
  ) as Record<SettingsSection, Map<string, unknown>>;
  for (const { section, key, value } of changes) {
    if (value === null) sections[section].delete(key);
    else sections[section].set(key, value);
  }
  return Object.fromEntries(
    Object.entries(sections).map(([section, choices]) => [section, Object.fromEntries(choices)]),
  ) as unknown as Settings;
}

/** The changes that turn one section into another. */
export function sectionChanges<Section extends SettingsSection>(
  section: Section,
  before: Settings[Section],
  after: Settings[Section],
): SettingsChange[] {
  const old = new Map(Object.entries(before));
  const next = new Map(Object.entries(after));
  return [...new Set([...old.keys(), ...next.keys()])]
    .filter(key => JSON.stringify(old.get(key)) !== JSON.stringify(next.get(key)))
    .map(key => ({ section, key, value: next.get(key) ?? null }));
}

export function hasRoom(settings: Settings) {
  return (
    Object.values(settings).every(section => Object.keys(section).length <= maxChoices) &&
    Object.keys(settings.queries).length <= maxQueries &&
    new TextEncoder().encode(JSON.stringify(settings)).length <= maxSize
  );
}
