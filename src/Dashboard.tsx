import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import AboutPanel from '@/components/AboutPanel';
import AssistantsRow from '@/components/AssistantsRow';
import BudgetsPanel from '@/components/BudgetsPanel';
import EmergencyChoices from '@/components/EmergencyChoices';
import { WorkspacePlaceholder } from '@/components/SqlPlaceholder';
import SavingAmount from '@/components/SavingAmount';
import YearPanel from '@/components/YearPanel';
import { chartViews } from '@/components/ChartViewControl';
import DashboardSelect from '@/components/DashboardSelect';
import InstallPopup from '@/components/InstallPopup';
import MonthPicker from '@/components/MonthPicker';
import MonzoConnection, { ConnectionNotice, refetchTransaction } from '@/components/MonzoConnection';
import { CustomCategoriesStep } from '@/components/CustomCategories';
import { viewTitles } from '@/components/Navigation';
import PageDialog from '@/components/PageDialog';
import PeriodPicker from '@/components/PeriodPicker';
import Shell from '@/components/Shell';
import type { SqlWidgetSource } from '@/components/SqlWidget';
import ThemePanel from '@/components/ThemePanel';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { TransactionOptions } from '@/components/TransactionDialog';
import { accountKind } from '../shared/accounts.ts';
import {
  maxPageItems,
  maxPages,
  maxWidgets,
  type SqlWidgetRule,
  type PageIcon,
  type PageItem,
  type PayRule,
  type RecurringRule,
} from '../shared/settings.ts';
import type { Snapshot } from '../shared/snapshot.ts';
import type { View } from '../shared/views.ts';
import { widgetSchemaAddress } from '../shared/widget-schema-address.ts';
import { accountTransactions, parseDateParts, type LedgerState } from './dashboard-data.ts';
import {
  budgetProgress,
  budgetFilters,
  budgetsInView,
  budgetRange,
  inAccounts,
  isInBudget,
  keepCarried,
  leaveOut,
  readBudgets,
  spendingCategories,
  usualSpending,
} from './budgets.ts';
import { chooseAccounts, countTransactions, nameTransactions, ukToday } from './derive.ts';
import { dismissInsights, findInsights } from './insights.ts';
import { formatGBP, type FormatMoney } from './format.ts';
import { readMenu, shownMenu, startPage } from './menu.ts';
import { monthKeys } from './month-details.ts';
import { updatePayeeRules } from './moved-payees.ts';
import {
  coversEveryAccount,
  initialNavigation,
  navigationUrl,
  type MerchantsState,
  type NavigationState,
  type TrendsState,
} from './navigation.ts';
import { overviewPage, readPage, withItems, withoutWidget } from './page-layout.ts';
import { payerKey, possiblePayers } from './pay.ts';
import { calendarYear, yearRange, customPeriod, dateKey } from './period.ts';
import { planBasis, savingReminder } from './plan.ts';
import { emergencyCover } from './emergency.ts';
import { customCategories, renameCategories, type CategoryNames } from './readable-transactions.ts';
import { useAmountsHidden, useStoredPreference } from './stored-preference.ts';
import FilterBar from './sql/FilterBar.tsx';
import { canShareFilters, commonFilters, withLabels } from './sql/page-filters.ts';
import { usePageChoices } from './sql/use-page-choices.ts';
import { addDays, stepDate } from './schedule.ts';
import Onboarding from './onboarding/Onboarding.tsx';
import RecurringChoices from './onboarding/RecurringChoices.tsx';
import { isFirstVisit } from './onboarding/steps.ts';
import { useNavigation, usePageTitle } from './use-navigation.ts';
import { useSavedTheme } from './use-saved-theme.ts';
import { useUpdateCheck } from './use-update-check.ts';
import { merchantNames, type WidgetSource } from './widgets.ts';
import { useSettings } from './use-settings.ts';
import { subscriptionChanges, unpaidCardChecks } from './subscription-changes.ts';
import {
  detectSubscriptions,
  findRecurringRule,
  recurringCategoryNames,
  recurringKey,
  recurringSeries,
} from './subscriptions.ts';
import Merchants from './tabs/Merchants.tsx';
import Month from './tabs/Month.tsx';
import RecurringPayments from './tabs/RecurringPayments.tsx';
import Settings, { AccountsPanel, MovedPanel, PayPanel, type SettingsPanel } from './tabs/Settings.tsx';
import Transactions from './tabs/Transactions.tsx';
import Trends from './tabs/Trends.tsx';
import WidgetPage from './tabs/WidgetPage.tsx';

const MenuEditor = lazy(() => import('@/components/MenuEditor'));
const SqlWorkspace = lazy(() => import('./sql/SqlWorkspace.tsx'));

export default function Dashboard({
  snapshot,
  refreshing,
  onRefresh,
  onConnectionChange,
}: {
  snapshot: Snapshot;
  refreshing: boolean;
  onRefresh: () => void;
  /** Reloads the snapshot after connecting or disconnecting. */
  onConnectionChange: () => Promise<void>;
}) {
  const todayKey = ukToday();
  const today = useMemo(() => parseDateParts(todayKey), [todayKey]);
  const currentMonth = todayKey.slice(0, 7);
  const latest = useMemo(() => stepDate(today, 'Yearly'), [today]);
  const [navigation, navigate] = useNavigation(dateKey(latest));
  const { view, account: chosenAccount, month: chosenMonth, trends, merchants, ledger } = navigation;

  /** Whether pages and the menu can be changed. Lasts while other pages are opened. */
  const [editing, setEditing] = useState(false);
  const [addingPage, setAddingPage] = useState(false);
  const [editingMenu, setEditingMenu] = useState(false);
  const [amountsHidden, toggleAmounts] = useAmountsHidden();
  const [chartView, setChartView] = useStoredPreference('atoll-chart-view', chartViews, 'flow');

  const money: FormatMoney = (amount, showPositiveSign = false) =>
    formatGBP(amount, { hidden: amountsHidden, showPositiveSign });

  const { settings, saved, save, fits, failed: settingsFailed, retry: retrySettings } = useSettings(snapshot.settings);
  const yearStart = settings.year.start ?? calendarYear;
  const changeTheme = useSavedTheme(settings.theme, theme => save('theme', theme));
  const { categoryNames, movedPayees: payeeRules, pay: payRules, recurring: recurringRules, onboarding } = settings;
  // Decided once, so that disconnecting Monzo later does not open the guided setup.
  const [startsFresh] = useState(() => isFirstVisit(snapshot));
  const setupOpen = snapshot.source === 'monzo' && !onboarding.closed && Boolean(onboarding.step || startsFresh);
  const { update, manualCheck } = useUpdateCheck(snapshot.source === 'monzo');
  /** An address on the landing site, which also has the installer. */
  const siteUrl = snapshot.source === 'demo' ? snapshot.siteUrl : update.state === 'unknown' ? null : update.updateUrl;
  // An old link can name a page that was deleted.
  const ownPages = Object.entries(settings.pages).filter(([key]) => key !== overviewPage);
  const ownPage = view === 'page' ? ownPages.find(([key]) => key === navigation.page)?.[0] : undefined;
  const pageKey = view === 'overview' ? overviewPage : (ownPage ?? null);
  const [pageChoices, choosePageFilter] = usePageChoices(pageKey);
  const title = ownPage === undefined ? viewTitles[view] : settings.pages[ownPage].name;
  usePageTitle(setupOpen ? null : title);
  const menu = readMenu(
    settings.menu.groups,
    ownPages.map(([id]) => id),
  );
  const menuShown = shownMenu(menu, settings.menu.hidden);
  const start = startPage(menuShown);
  // The app opens at the Overview's address, even when the user hid that page.
  const opening = useRef(true);
  useLayoutEffect(() => {
    if (opening.current && view === 'overview' && start.view !== 'overview') {
      navigate(previous => ({ ...previous, ...start }), true);
    }
    opening.current = false;
  });
  const {
    imported: importedAccounts,
    hidden: hiddenAccounts,
    shown: availableAccounts,
  } = useMemo(
    () => chooseAccounts(snapshot.accounts, settings.hiddenAccounts),
    [snapshot.accounts, settings.hiddenAccounts],
  );
  const {
    visible: visibleTransactions,
    named: namedTransactions,
    money: moneyTransactions,
  } = useMemo(
    () => nameTransactions(snapshot.transactions, importedAccounts, hiddenAccounts, categoryNames),
    [snapshot.transactions, importedAccounts, hiddenAccounts, categoryNames],
  );
  const unnamedCategories = useMemo(
    () => customCategories(visibleTransactions.filter(row => row.amountPence !== 0)),
    [visibleTransactions],
  );

  const {
    payees,
    movedPayees,
    moved: movedTransactions,
    paySources,
    counted: allTransactions,
  } = useMemo(
    () => countTransactions(moneyTransactions, payeeRules, payRules),
    [moneyTransactions, payeeRules, payRules],
  );

  /** Applies the changes and returns to the first page unless they set one. */
  function updateLedger(changes: Partial<LedgerState>, replace = false) {
    navigate(previous => ({ ...previous, ledger: { ...previous.ledger, page: 1, ...changes } }), replace);
  }

  function updateTrends(changes: Partial<TrendsState>) {
    navigate(previous => ({ ...previous, trends: { ...previous.trends, ...changes } }));
  }

  function updateMerchants(changes: Partial<MerchantsState>) {
    navigate(previous => ({ ...previous, merchants: { ...previous.merchants, ...changes } }));
  }

  /** Opens a page at the top, with any filters given. */
  function showView(next: View, changes: Partial<NavigationState> = {}) {
    navigate(previous => ({ ...previous, ...changes, view: next }));
    window.scrollTo(0, 0);
  }

  /** Takes pages out of the menu. Links to them still work. */
  const hidePages = (hidden: string[]) =>
    save('menu', { ...settings.menu, hidden: hidden.length > 0 ? hidden : undefined });

  /** Opens Settings at one of its panels. */
  function showSettings(panel: SettingsPanel) {
    // The panel has to be on the page before it can be scrolled to.
    flushSync(() => showView('settings'));
    document.getElementById(panel)?.scrollIntoView();
  }

  /** The ledger with only the given filters. */
  const ledgerWith = (filters: Partial<LedgerState>): LedgerState => ({
    ...initialNavigation.ledger,
    sortField: ledger.sortField,
    sortAsc: ledger.sortAsc,
    ...filters,
  });

  const showTransactions = (filters: Partial<LedgerState>) => showView('transactions', { ledger: ledgerWith(filters) });

  const showMonth = (monthKey: string) => showView('month', { month: monthKey });

  /** What the main navigation changes when it opens a page. */
  function openingChanges(next: View): Partial<NavigationState> {
    // Filters set by a link from another page do not outlast the visit. Filters chosen in the ledger do.
    return next === 'transactions' && (ledger.subscription || ledger.budget || ledger.widget || ledger.month)
      ? { ledger: ledgerWith({}) }
      : {};
  }

  const openView = (next: View) => showView(next, openingChanges(next));
  const viewUrl = (next: View) => navigationUrl({ ...navigation, ...openingChanges(next), view: next });

  // A sync can remove the chosen account, and Settings can hide it.
  const account = availableAccounts.some(({ id }) => id === chosenAccount) ? chosenAccount : 'all';
  const shownAccounts = account === 'all' ? availableAccounts : availableAccounts.filter(({ id }) => id === account);
  const combined = shownAccounts.length > 1;
  // Flex is credit, so money in pays it off instead of being kept.
  const isCredit = shownAccounts.length === 1 && accountKind(shownAccounts[0].id) === 'flex';
  const incomeLabel = isCredit ? 'Paid in' : availableAccounts.length > 1 ? 'Inflow' : 'Income';
  const transactions = useMemo(() => accountTransactions(allTransactions, account), [allTransactions, account]);
  const recurringCategories = useMemo(
    () => recurringCategoryNames(settings.recurringCategories, categoryNames),
    [settings.recurringCategories, categoryNames],
  );
  // Includes payments that have stopped, which pages about the past need.
  const series = useMemo(
    () => recurringSeries(transactions, recurringRules, recurringCategories, settings.holds),
    [transactions, recurringRules, recurringCategories, settings.holds],
  );
  const subscriptions = useMemo(() => series.filter(({ ended }) => !ended), [series]);
  const changes = useMemo(
    () => subscriptionChanges(series, stepDate(today, 'Monthly', -12), transactions.at(-1)?.date ?? today),
    [series, transactions, today],
  );
  const cardChecks = useMemo(
    () => unpaidCardChecks(accountTransactions(namedTransactions, account), addDays(today, -35)),
    [namedTransactions, account, today],
  );

  const everyRow = useMemo(() => accountTransactions(allTransactions, 'all'), [allTransactions]);

  const forecastSource = useMemo(
    () => ({
      rows: transactions,
      subscriptions: series,
      paySources: paySources.filter(({ accountIds }) => account === 'all' || accountIds.includes(account)),
      combined,
      today,
    }),
    [transactions, series, paySources, account, combined, today],
  );

  const namedBudgets = useMemo(
    () => readBudgets(settings.budgets, categoryNames, availableAccounts),
    [settings.budgets, categoryNames, availableAccounts],
  );
  const severalAccounts = availableAccounts.length > 1;
  // Budgets and savings are worked out from every account, so they are the same whichever one is in view.
  const everySource = useMemo(() => {
    const everySeries =
      account === 'all' ? series : recurringSeries(everyRow, recurringRules, recurringCategories, settings.holds);
    return { rows: everyRow, subscriptions: everySeries, paySources, combined: severalAccounts, today };
  }, [
    account,
    series,
    everyRow,
    recurringRules,
    recurringCategories,
    settings.holds,
    paySources,
    severalAccounts,
    today,
  ]);
  const allBudgets = useMemo(
    () => budgetProgress(settings.budgets, categoryNames, everySource, yearStart, availableAccounts),
    [settings.budgets, categoryNames, everySource, yearStart, availableAccounts],
  );
  const { budgets, wider: widerBudgets } = useMemo(() => {
    const shown = availableAccounts.map(({ id }) => id).filter(id => account === 'all' || id === account);
    return budgetsInView(allBudgets, shown, availableAccounts);
  }, [allBudgets, account, availableAccounts]);

  const everyAccountShown = shownAccounts.length === availableAccounts.length;
  const planned = useMemo(() => planBasis(everySource), [everySource]);
  const cover = useMemo(
    () =>
      emergencyCover(
        availableAccounts,
        everyRow,
        settings.emergency,
        categoryNames,
        today,
        availableAccounts.length > 1,
      ),
    [availableAccounts, everyRow, settings.emergency, categoryNames, today],
  );
  const savePence = settings.plan.savePence;
  const saving = useMemo(
    () => (everyAccountShown && planned && savePence ? savingReminder(everySource, savePence / 100) : null),
    [everyAccountShown, planned, savePence, everySource],
  );

  const widgetSource: WidgetSource = useMemo(
    () => ({
      everyRow,
      accounts: availableAccounts,
      shown: availableAccounts.map(({ id }) => id).filter(id => account === 'all' || id === account),
      categoryNames,
      today,
      yearStart,
    }),
    [everyRow, availableAccounts, account, categoryNames, today, yearStart],
  );

  const sqlSource: SqlWidgetSource = useMemo(
    () => ({
      transactions: namedTransactions,
      accounts: availableAccounts,
      shown: widgetSource.shown,
      today,
      yearStart,
    }),
    [namedTransactions, availableAccounts, widgetSource.shown, today, yearStart],
  );

  const insights = useMemo(
    () =>
      findInsights({
        rows: transactions,
        subscriptions,
        changes,
        budgets,
        saving,
        dismissed: settings.dismissed,
        today,
      }),
    [transactions, subscriptions, changes, budgets, saving, settings.dismissed, today],
  );

  const months = useMemo(() => monthKeys(transactions, currentMonth), [transactions, currentMonth]);
  const month = chosenMonth && months.includes(chosenMonth) ? chosenMonth : currentMonth;

  // Its first month says little about a year, so Trends opens on the last one.
  const lastYear = yearRange(today, yearStart, -1);
  const opensOnLastYear =
    stepDate(parseDateParts(yearRange(today, yearStart).from), 'Monthly') > today &&
    transactions.some(row => row.dateStr >= lastYear.from && row.dateStr <= lastYear.to);
  const trendPeriod = trends.period ?? (opensOnLastYear ? 'last-year' : 'this-year');

  function saveCategoryNames(edited: CategoryNames) {
    const next = renameCategories(categoryNames, edited);
    if (Object.keys(edited).every(key => next[key] === categoryNames[key])) return;
    save('categoryNames', next);
    // The ledger may be filtered by the old name.
    updateLedger({ category: 'All' });
  }

  function hideAccount(id: string, hide: boolean) {
    const { [id]: _, ...others } = settings.hiddenAccounts;
    save('hiddenAccounts', hide ? { ...others, [id]: true } : others);
    // The ledger may be filtered by something only that account has.
    updateLedger({ category: 'All', type: 'All', subscription: null, budget: null, widget: null });
  }

  function changePay(key: string, rule: PayRule) {
    // Keeps a payer that was found automatically when another is added.
    const current = paySources.map(source => [source.key, source.rule] as const);
    save('pay', { ...payRules, ...Object.fromEntries(current), [key]: rule });
  }

  function changeRecurring(key: string, rule: RecurringRule | null, previousKey = key) {
    const next = new Map(Object.entries(recurringRules));
    next.delete(previousKey);
    if (rule) next.set(key, rule);
    save('recurring', Object.fromEntries(next));
  }

  const options: TransactionOptions = {
    accounts: shownAccounts,
    recurringRules,
    subscriptions,
    series,
    holds: settings.holds,
    onSetHold: (id, hold) => {
      const { [id]: _, ...others } = settings.holds;
      save('holds', hold ? { ...others, [id]: hold } : others);
    },
    onSetRecurring: (row, byAmount, frequency) => {
      const key = recurringKey(row, byAmount);
      const rule = frequency && { name: row.name, frequency, amountPence: byAmount ? row.amountPence : null };
      changeRecurring(key, rule, findRecurringRule(recurringRules, row)?.key);
    },
    isPay: row => paySources.some(source => source.key === payerKey(row)),
    onSetPay: (row, isPay) =>
      changePay(payerKey(row), { name: row.name, frequency: isPay ? 'auto' : 'never', countsTowards: 'arrival' }),
    budgetsFor: row => namedBudgets.filter(budget => isInBudget(row, budget, severalAccounts)),
    onLeaveOut: (row, key, leave) => save('budgets', leaveOut(settings.budgets, key, row.id, leave)),
    onOpenSettings: () => showSettings('pay'),
    ...(snapshot.source === 'monzo' &&
      snapshot.sync.status !== 'disconnected' && {
        onRefetch: async row => {
          const changed = await refetchTransaction(row.id);
          if (changed) await onConnectionChange();
          return changed;
        },
      }),
  };

  function chooseAccount(next: string) {
    navigate(previous => ({
      ...previous,
      account: next,
      // Categories, types and recurring payments can differ between accounts.
      ledger: {
        ...previous.ledger,
        category: 'All',
        type: 'All',
        subscription: null,
        budget: null,
        widget: null,
        page: 1,
      },
    }));
  }

  const everyAccount = coversEveryAccount(view);
  const accountFilter = availableAccounts.length > 1 && (
    <DashboardSelect
      aria-label="Account"
      size="sm"
      disabled={everyAccount}
      value={everyAccount ? 'all' : account}
      onValueChange={chooseAccount}
      className="w-full"
      items={[
        { value: 'all', label: 'All accounts' },
        ...availableAccounts.map(({ id, label }) => ({ value: id, label })),
      ]}
    />
  );

  const settingsNotice = settingsFailed && (
    <Alert variant="destructive" className="mb-5">
      <AlertDescription>
        <p>Your latest settings could not be saved. They will be lost when you close this page.</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={retrySettings}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );

  const payPanel = {
    today,
    money,
    paySources,
    otherPayers: possiblePayers(movedTransactions).filter(({ key }) => !paySources.some(source => source.key === key)),
    onChangePay: changePay,
  };
  const accountsPanel = { accounts: importedAccounts, hiddenAccounts, onHideAccount: hideAccount, money };
  const movedPanel = {
    payees,
    movedPayees,
    onMovedPayeesChange: (keys: string[]) => save('movedPayees', updatePayeeRules(payees, payeeRules, keys)),
  };

  if (snapshot.source === 'monzo' && setupOpen) {
    const recurring = detectSubscriptions(
      accountTransactions(allTransactions, 'all'),
      recurringRules,
      recurringCategories,
      settings.holds,
    );
    const hasRecurring = recurring.length > 0 || Object.values(recurringRules).some(rule => rule.frequency === 'never');
    return (
      <Onboarding
        snapshot={snapshot}
        savedStep={onboarding.step}
        personal={{
          accounts: importedAccounts.length > 1 && <AccountsPanel {...accountsPanel} />,
          pay: <PayPanel {...payPanel} />,
          moved: payees.length > 0 && <MovedPanel {...movedPanel} />,
          recurring: hasRecurring && (
            <RecurringChoices
              subscriptions={recurring}
              rules={recurringRules}
              money={money}
              onChange={changeRecurring}
            />
          ),
          categories: unnamedCategories.length > 0 && (
            <CustomCategoriesStep categories={unnamedCategories} names={categoryNames} onRename={saveCategoryNames} />
          ),
          theme: <ThemePanel onChange={changeTheme} />,
        }}
        notice={settingsNotice}
        amountsHidden={amountsHidden}
        onToggleAmounts={toggleAmounts}
        onStep={step => save('onboarding', { step })}
        onReload={onConnectionChange}
        onClose={() => {
          save('onboarding', { closed: true });
          showView(start.view, { page: start.page });
        }}
      />
    );
  }

  const widgetIds = [...Object.keys(settings.widgets), ...Object.keys(settings.sqlWidgets)];
  const itemsOf = (key: string) => readPage(key, settings.pages[key], widgetIds);
  const pageItems = pageKey === null ? [] : itemsOf(pageKey);

  const pageRule = pageKey === null ? undefined : settings.pages[pageKey];
  const commonOnPage = withLabels(commonFilters(pageItems, settings.sqlWidgets), pageRule?.filterLabels);
  const sharesFilters = pageRule?.sharedFilters === true;
  const pageFilters = sharesFilters ? commonOnPage : [];

  const savePage = (key: string, items: PageItem[]) =>
    save('pages', { ...settings.pages, [key]: withItems(key, settings.pages[key], items) });

  const withSqlWidget = (id: string, rule: SqlWidgetRule) => ({ ...settings.sqlWidgets, [id]: rule });

  /** Saves a widget made from queries. A new one goes at the end of a page. */
  function saveSqlWidget(id: string, rule: SqlWidgetRule, key: string) {
    save('sqlWidgets', withSqlWidget(id, rule));
    if (!Object.hasOwn(settings.sqlWidgets, id)) savePage(key, [...itemsOf(key), { id, width: 'half' }]);
  }

  const openPage = (id: string) => showView('page', { page: id });

  /** Opens a new page, ready to add widgets to. */
  function addPage(name: string, icon: PageIcon) {
    const id = crypto.randomUUID();
    save('pages', { ...settings.pages, [id]: { name, icon, items: [] } });
    openPage(id);
    setEditing(true);
  }

  function deletePage(id: string) {
    const { [id]: _, ...others } = settings.pages;
    save('pages', others);
    const { hidden } = settings.menu;
    if (hidden?.includes(id)) hidePages(hidden.filter(page => page !== id));
    const left = menu.map(group => ({ ...group, items: group.items.filter(page => page !== id) }));
    const next = startPage(shownMenu(left, hidden));
    showView(next.view, { page: next.page });
  }

  /** Shows what a widget counts, whichever account is in view when it has accounts of its own. */
  function openWidget(id: string) {
    const { period, accounts } = settings.widgets[id];
    showView('transactions', { ledger: ledgerWith({ period, widget: id }), ...(accounts && { account: 'all' }) });
  }

  const openConnection = () => save('onboarding', { step: 'connect' });

  return (
    <Shell
      view={view}
      viewUrl={viewUrl}
      onOpenView={openView}
      menu={menuShown}
      pages={ownPages.map(([id, { name, icon }]) => ({
        id,
        name,
        icon,
        href: navigationUrl({ ...navigation, view: 'page', page: id }),
        active: id === ownPage,
      }))}
      onOpenPage={openPage}
      editing={editing}
      onToggleEditing={() => setEditing(!editing)}
      onAddPage={ownPages.length < maxPages ? () => setAddingPage(true) : undefined}
      onEditMenu={() => setEditingMenu(true)}
      updateAvailable={update.state === 'available'}
      accountFilter={accountFilter}
      onRefresh={onRefresh}
      refreshing={refreshing}
      fetchedAt={snapshot.fetchedAt}
      amountsHidden={amountsHidden}
      onToggleAmounts={toggleAmounts}
    >
      {snapshot.source === 'monzo' && view !== 'settings' && (
        <ConnectionNotice
          snapshot={snapshot}
          onOpenSettings={() => showView('settings')}
          onOpenSetup={openConnection}
        />
      )}
      {settingsNotice}
      {addingPage && (
        <PageDialog
          title="Add a page"
          detail="It appears in the menu, and can hold any widgets."
          action="Add page"
          onSave={addPage}
          onClose={() => setAddingPage(false)}
        />
      )}
      {editingMenu && (
        <Suspense>
          <MenuEditor
            groups={menu}
            hidden={settings.menu.hidden}
            pageName={id => settings.pages[id]?.name || viewTitles[id as View]}
            onChange={groups => save('menu', { ...settings.menu, groups })}
            onHide={hidePages}
            onReset={Object.keys(settings.menu).length > 0 ? () => save('menu', {}) : undefined}
            onClose={() => setEditingMenu(false)}
          />
        </Suspense>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 data-slot="page-title" className="font-heading text-2xl font-semibold tracking-tight">
          {title}
        </h1>
        {view === 'month' && (
          <MonthPicker
            months={months}
            value={month}
            currentMonth={currentMonth}
            onChange={monthKey => navigate(previous => ({ ...previous, month: monthKey }))}
          />
        )}
        {view === 'trends' && (
          <PeriodPicker
            value={trendPeriod}
            today={today}
            yearStart={yearStart}
            latest={latest}
            onChange={period => updateTrends({ period })}
          />
        )}
        {view === 'merchants' && (
          <PeriodPicker
            value={merchants.period}
            today={today}
            yearStart={yearStart}
            onChange={period => updateMerchants({ period })}
          />
        )}
        <FilterBar
          filters={pageFilters}
          choices={pageChoices}
          source={sqlSource}
          onChange={(name, value) => choosePageFilter(pageFilters, name, value)}
        />
      </div>
      {!everyAccount && transactions.length === 0 && (
        <p className="mb-4 text-sm text-muted-foreground">No GBP transactions available.</p>
      )}

      {view === 'sql' && (
        <Suspense fallback={<WorkspacePlaceholder />}>
          <SqlWorkspace
            source={sqlSource}
            amountsHidden={amountsHidden}
            onShowAmounts={toggleAmounts}
            saved={{
              queries: settings.queries,
              confirmed: saved.queries,
              fits: next => fits('queries', next),
              onChange: next => save('queries', next),
            }}
            widgets={
              widgetIds.length < maxWidgets
                ? {
                    pages: [
                      { value: overviewPage, label: viewTitles.overview },
                      ...ownPages.map(([value, { name }]) => ({ value, label: name })),
                    ].filter(({ value }) => itemsOf(value).length < maxPageItems),
                    fits: rule => fits('sqlWidgets', withSqlWidget('new', rule)),
                    onSave: (rule, key) => {
                      saveSqlWidget(crypto.randomUUID(), rule, key);
                      if (key === overviewPage) showView('overview');
                      else openPage(key);
                    },
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {view === 'page' && pageKey === null && (
        <p className="text-muted-foreground">
          This page no longer exists. Go to{' '}
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0 text-sm"
            onClick={() => showView(start.view, { page: start.page })}
          >
            {start.page === null ? viewTitles[start.view] : settings.pages[start.page].name}
          </Button>
          .
        </p>
      )}

      {pageKey !== null && (
        <WidgetPage
          key={pageKey}
          items={pageItems}
          widgets={settings.widgets}
          widgetSource={widgetSource}
          sqlWidgets={settings.sqlWidgets}
          sqlSource={sqlSource}
          sharedFilters={pageFilters}
          filterChoices={pageChoices}
          onOpenWidget={openWidget}
          editing={
            editing
              ? {
                  onItemsChange: items => savePage(pageKey, items),
                  onSaveWidget: (id, rule) => {
                    save('widgets', { ...settings.widgets, [id]: rule });
                    if (!Object.hasOwn(settings.widgets, id)) savePage(pageKey, [...pageItems, { id, width: 'half' }]);
                  },
                  onDeleteWidget: id => {
                    const { [id]: _, ...others } = settings.widgets;
                    const { [id]: __, ...sqlOthers } = settings.sqlWidgets;
                    save('pages', withoutWidget(settings.pages, id));
                    save('widgets', others);
                    save('sqlWidgets', sqlOthers);
                  },
                  filters:
                    sharesFilters || canShareFilters(pageItems, settings.sqlWidgets)
                      ? {
                          shared: sharesFilters,
                          common: commonOnPage,
                          onChange: shared => {
                            const { sharedFilters: _, ...page } = withItems(
                              pageKey,
                              settings.pages[pageKey],
                              pageItems,
                            );
                            save('pages', {
                              ...settings.pages,
                              [pageKey]: shared ? { ...page, sharedFilters: true } : page,
                            });
                          },
                          onShowLabel: (name, shown) => {
                            const page = withItems(pageKey, pageRule, pageItems);
                            const filterLabels = { ...page.filterLabels, [name]: shown };
                            save('pages', { ...settings.pages, [pageKey]: { ...page, filterLabels } });
                          },
                        }
                      : undefined,
                  widgetCount: widgetIds.length,
                  widgetSchema: widgetSchemaAddress(siteUrl),
                  sql: {
                    widgets: settings.sqlWidgets,
                    form: { source: sqlSource, saved: settings.queries, amountsHidden },
                    fits: (id, rule) => fits('sqlWidgets', withSqlWidget(id, rule)),
                    onSave: (id, rule) => saveSqlWidget(id, rule, pageKey),
                  },
                  form: {
                    source: widgetSource,
                    categoryOptions: spendingCategories(visibleTransactions, categoryNames),
                    merchantOptions: merchantNames(everyRow),
                    money,
                    amountsHidden,
                  },
                  ...(ownPage === undefined
                    ? {
                        onReset: () => {
                          const { [overviewPage]: _, ...others } = settings.pages;
                          save('pages', others);
                        },
                      }
                    : {
                        own: {
                          name: title,
                          icon: settings.pages[ownPage].icon,
                          onEdit: (name, icon) =>
                            save('pages', { ...settings.pages, [ownPage]: { ...settings.pages[ownPage], name, icon } }),
                          onDelete: () => deletePage(ownPage),
                        },
                      }),
                }
              : null
          }
          options={options}
          accounts={shownAccounts}
          transactions={transactions}
          series={series}
          subscriptions={subscriptions}
          source={forecastSource}
          today={today}
          currentMonth={currentMonth}
          combined={combined}
          incomeLabel={incomeLabel}
          money={money}
          amountsHidden={amountsHidden}
          insights={insights}
          onDismissInsights={ids => save('dismissed', dismissInsights(settings.dismissed, ids, today))}
          cover={cover}
          planBasis={planned}
          savePence={savePence}
          budgets={budgets}
          widerBudgets={widerBudgets}
          onOpenWiderBudget={budget =>
            showView('transactions', { account: 'all', ledger: ledgerWith(budgetFilters(budget, currentMonth)) })
          }
          everyAccountShown={everyAccountShown}
          onOpenView={openView}
          onOpenBudgetSettings={() => showSettings('budgets')}
          onOpenMonth={showMonth}
          onOpenTransactions={showTransactions}
        />
      )}

      {view === 'month' && (
        <Month
          accounts={shownAccounts}
          transactions={transactions}
          monthKey={month}
          currentMonth={currentMonth}
          today={today}
          combined={combined}
          incomeLabel={incomeLabel}
          isCredit={isCredit}
          money={money}
          onOpenTransactions={showTransactions}
          onOpenSettings={() => showSettings('moved')}
        />
      )}

      {view === 'trends' && (
        <Trends
          transactions={transactions}
          source={forecastSource}
          series={series}
          period={trendPeriod}
          compareWith={trends.compareWith}
          onCompareWithChange={compareWith => updateTrends({ compareWith })}
          today={today}
          yearStart={yearStart}
          combined={combined}
          incomeLabel={incomeLabel}
          isCredit={isCredit}
          measure={trends.measure}
          onMeasureChange={measure => updateTrends({ measure })}
          category={trends.category}
          onCategoryChange={category => updateTrends({ category })}
          chartCategories={trends.chartCategories}
          onChartCategoriesChange={chartCategories => updateTrends({ chartCategories })}
          chartView={chartView}
          onChartViewChange={setChartView}
          onOpenMonth={showMonth}
          onOpenDates={({ from, to }) => showTransactions({ period: customPeriod(from, to) })}
          money={money}
          amountsHidden={amountsHidden}
        />
      )}

      {view === 'recurring' && (
        <RecurringPayments
          options={options}
          today={today}
          money={money}
          amountsHidden={amountsHidden}
          changes={changes}
          cardChecks={cardChecks}
          onOpenTransactions={showTransactions}
        />
      )}

      {view === 'merchants' && (
        <Merchants
          accounts={shownAccounts}
          transactions={transactions}
          series={series}
          period={merchants.period}
          compareWith={merchants.compareWith}
          onCompareWithChange={compareWith => updateMerchants({ compareWith })}
          today={today}
          yearStart={yearStart}
          combined={combined}
          money={money}
          onOpenTransactions={showTransactions}
        />
      )}

      {view === 'settings' && (
        <Settings
          connection={
            <MonzoConnection
              snapshot={snapshot}
              refreshing={refreshing}
              onRefresh={onRefresh}
              onChange={onConnectionChange}
              onOpenSetup={openConnection}
            />
          }
          about={<AboutPanel update={update} manualCheck={manualCheck} offerInstall={snapshot.source === 'monzo'} />}
          onOpenSetup={
            snapshot.source === 'monzo' && snapshot.transactions.length > 0
              ? () => save('onboarding', { step: 'accounts' })
              : undefined
          }
          {...accountsPanel}
          onChangeTheme={changeTheme}
          amountsHidden={amountsHidden}
          onToggleAmounts={toggleAmounts}
          {...payPanel}
          {...movedPanel}
          recurringRules={recurringRules}
          onChangeRecurring={changeRecurring}
          recurringCategories={Object.keys(settings.recurringCategories)}
          // One that was chosen stays listed without transactions, so that it can be removed.
          categoryOptions={spendingCategories(
            visibleTransactions,
            categoryNames,
            Object.keys(settings.recurringCategories),
          )}
          onRecurringCategoriesChange={keys =>
            save('recurringCategories', Object.fromEntries(keys.map(key => [key, true as const])))
          }
          onOpenTransactions={filters => {
            // The list in Settings covers every account.
            showView('transactions', { account: 'all', ledger: ledgerWith(filters) });
          }}
          customCategories={unnamedCategories}
          categoryNames={categoryNames}
          onRenameCategories={saveCategoryNames}
          yearPanel={
            <YearPanel
              today={today}
              yearStart={yearStart}
              onChange={start => save('year', start === calendarYear ? {} : { start })}
            />
          }
          budgetsPanel={
            <BudgetsPanel
              budgets={settings.budgets}
              budgetOptions={spendingCategories(visibleTransactions, categoryNames)}
              categoryNames={categoryNames}
              accounts={availableAccounts}
              usualFor={(categories, period, accounts) =>
                usualSpending(inAccounts(everyRow, accounts), categories, today, severalAccounts, period)
              }
              startOf={period => budgetRange(period, today, yearStart).from}
              onChange={next => {
                const source = { rows: everyRow, combined: severalAccounts, today };
                save('budgets', keepCarried(settings.budgets, next, categoryNames, source, yearStart));
              }}
              money={money}
              amountsHidden={amountsHidden}
            >
              <SavingAmount
                basis={planned}
                savePence={savePence}
                severalAccounts={severalAccounts}
                onSave={pence => save('plan', pence ? { savePence: pence } : {})}
                money={money}
                amountsHidden={amountsHidden}
              />
              <EmergencyChoices
                accounts={availableAccounts}
                settings={settings.emergency}
                cover={cover}
                options={spendingCategories(visibleTransactions, categoryNames)}
                categoryNames={categoryNames}
                onChange={emergency => save('emergency', emergency)}
              />
            </BudgetsPanel>
          }
          assistants={
            snapshot.source === 'monzo' && (
              <AssistantsRow
                address={snapshot.setup.mcp ? `${window.location.origin}/mcp` : null}
                installer={update.state === 'unknown' ? null : update.updateUrl}
                access={settings.assistant.access}
                onChange={assistant => save('assistant', assistant)}
              />
            )
          }
        />
      )}

      {view === 'transactions' && (
        <Transactions
          transactions={transactions}
          options={options}
          budgets={namedBudgets}
          widgets={settings.widgets}
          widgetSource={widgetSource}
          combined={severalAccounts}
          ledger={ledger}
          // A search is one step in the history, however many letters are typed.
          onChange={changes => updateLedger(changes, 'search' in changes && ledger.search !== '')}
          today={today}
          yearStart={yearStart}
          money={money}
          amountsHidden={amountsHidden}
        />
      )}

      {/* Settings has its own button for this. */}
      {snapshot.source === 'monzo' && view !== 'settings' && !editing && <InstallPopup />}
    </Shell>
  );
}
