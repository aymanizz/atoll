import { viewAt, viewPath, type View } from '../shared/views.ts';
import type { LedgerState, SortField } from './dashboard-data.ts';
import { comparisons, measures, type CompareWith, type Measure } from './period-comparison.ts';
import { defaultPeriod, isPeriod } from './period.ts';

export interface TrendsState {
  /** A preset or chosen dates. Null follows the default year. */
  period: string | null;
  compareWith: CompareWith;
  measure: Measure;
  category: string | null;
  /** Categories compared in the cash flow chart. */
  chartCategories: string[];
}

export interface MerchantsState {
  /** A preset or chosen dates. */
  period: string;
  compareWith: CompareWith;
}

/** The page shown and the filters of every page. The address holds the page and its own filters. */
export interface NavigationState {
  view: View;
  /** The ID of the page that the user made, when the view is one. */
  page: string | null;
  account: string;
  /** YYYY-MM. Null follows the current month. */
  month: string | null;
  trends: TrendsState;
  merchants: MerchantsState;
  ledger: LedgerState;
}

const sortFields: SortField[] = ['date', 'name', 'category', 'amount'];

export const initialNavigation: NavigationState = {
  view: 'overview',
  page: null,
  account: 'all',
  month: null,
  trends: { period: null, compareWith: 'last-year', measure: 'spending', category: null, chartCategories: [] },
  merchants: { period: 'last-90-days', compareWith: 'before' },
  ledger: {
    search: '',
    category: 'All',
    type: 'All',
    period: defaultPeriod,
    sortField: 'date',
    sortAsc: false,
    subscription: null,
    budget: null,
    widget: null,
    month: null,
    page: 1,
  },
};

/** Settings apply to every account. */
export const coversEveryAccount = (view: View) => view === 'settings';

/** The address of the page shown. Filters at their defaults are left out. */
export function navigationUrl({ view, page, account, month, trends, merchants, ledger }: NavigationState) {
  const params = new URLSearchParams();
  const set = (name: string, value: string | null, fallback: string | null = null) => {
    if (value !== null && value !== fallback) params.set(name, value);
  };

  if (!coversEveryAccount(view)) set('account', account, 'all');
  if (view === 'page') set('id', page);
  if (view === 'month') set('month', month);
  if (view === 'trends') {
    const defaults = initialNavigation.trends;
    set('period', trends.period);
    set('compare', trends.compareWith, defaults.compareWith);
    set('show', trends.measure, defaults.measure);
    set('category', trends.category);
    for (const name of trends.chartCategories) params.append('chart', name);
  }
  if (view === 'merchants') {
    set('period', merchants.period, initialNavigation.merchants.period);
    set('compare', merchants.compareWith, initialNavigation.merchants.compareWith);
  }
  if (view === 'transactions') {
    set('q', ledger.search, '');
    if (ledger.month) set('month', ledger.month);
    else set('period', ledger.period, defaultPeriod);
    set('category', ledger.category, 'All');
    set('type', ledger.type, 'All');
    set('payment', ledger.subscription);
    set('budget', ledger.budget);
    set('widget', ledger.widget);
    set('sort', `${ledger.sortAsc ? '' : '-'}${ledger.sortField}`, '-date');
    set('page', String(ledger.page), '1');
  }

  const query = params.toString();
  return viewPath(view) + (query && `?${query}`);
}

/**
 * Applies an address. Filters it leaves out or that cannot be read take their defaults, and other pages keep theirs.
 * Pass the last date that Trends can estimate.
 */
export function readNavigation(
  previous: NavigationState,
  { pathname, search }: Pick<URL, 'pathname' | 'search'>,
  latest: string,
): NavigationState {
  const view = viewAt(pathname) ?? 'overview';
  const params = new URLSearchParams(search);
  const next = { ...previous, view };
  const monthParam = params.get('month');
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : null;
  const period = params.get('period');

  if (!coversEveryAccount(view)) next.account = params.get('account') || 'all';
  if (view === 'page') next.page = params.get('id') || null;
  if (view === 'month') next.month = month;
  if (view === 'trends') {
    const defaults = initialNavigation.trends;
    next.trends = {
      period: period && isPeriod(period, latest) ? period : defaults.period,
      compareWith: comparisons.find(({ value }) => value === params.get('compare'))?.value ?? defaults.compareWith,
      measure: measures.find(value => value === params.get('show')) ?? defaults.measure,
      category: params.get('category') || null,
      chartCategories: params.getAll('chart'),
    };
  }
  if (view === 'merchants') {
    const defaults = initialNavigation.merchants;
    next.merchants = {
      period: period && isPeriod(period) ? period : defaults.period,
      compareWith: comparisons.find(({ value }) => value === params.get('compare'))?.value ?? defaults.compareWith,
    };
  }
  if (view === 'transactions') {
    const sort = params.get('sort') ?? '';
    const sortField = sortFields.find(field => field === sort.replace(/^-/, ''));
    const page = params.get('page') ?? '';
    next.ledger = {
      search: params.get('q') ?? '',
      category: params.get('category') || 'All',
      type: params.get('type') || 'All',
      period: !month && period && isPeriod(period) ? period : defaultPeriod,
      sortField: sortField ?? 'date',
      sortAsc: sortField !== undefined && !sort.startsWith('-'),
      subscription: params.get('payment') || null,
      budget: params.get('budget') || null,
      widget: params.get('widget') || null,
      month,
      page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
    };
  }
  return next;
}
