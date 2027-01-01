import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import BalanceAhead from '@/components/BalanceAhead';
import BalanceSummary, { showsBalance } from '@/components/BalanceSummary';
import BudgetsCard from '@/components/BudgetsCard';
import CategoryComparisonList from '@/components/CategoryComparisonList';
import CustomWidget from '@/components/CustomWidget';
import DuePanel from '@/components/DuePanel';
import EmergencyCard from '@/components/EmergencyCard';
import Headline from '@/components/Headline';
import InsightsPanel from '@/components/InsightsPanel';
import type { PageCell, PageChanges } from '@/components/PageEditor';
import PaceWidget from '@/components/PaceWidget';
import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import PayNote from '@/components/PayNote';
import PlanCard from '@/components/PlanCard';
import PotGoals from '@/components/PotGoals';
import type { SqlWidgetSource } from '@/components/SqlWidget';
import SqlPlaceholder from '@/components/SqlPlaceholder';
import Subheading from '@/components/Subheading';
import TransactionDialog, { type TransactionOptions } from '@/components/TransactionDialog';
import TransactionList from '@/components/TransactionList';
import WidgetFrame from '@/components/WidgetFrame';
import WiderSavings from '@/components/WiderSavings';
import type { PageItem, Settings, SqlFilter } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';
import type { View } from '../../shared/views.ts';
import { budgetFilters, type BudgetProgress } from '../budgets.ts';
import type { DashboardTransaction, LedgerState } from '../dashboard-data.ts';
import type { EmergencyCover } from '../emergency.ts';
import { canForecastBalance, type ForecastSource } from '../forecast.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import type { Insight } from '../insights.ts';
import { monthDetails } from '../month-details.ts';
import { fillRows, findBuiltIn, type BuiltInId } from '../page-layout.ts';
import { nextPay } from '../pay.ts';
import type { PlanBasis } from '../plan.ts';
import { potGoals } from '../pot-goals.ts';
import type { FilterChoices } from '../sql/filters.ts';
import { pageValues } from '../sql/page-filters.ts';
import type { Subscription } from '../subscriptions.ts';
import { widgetTitle, type Widgets, type WidgetSource } from '../widgets.ts';

const PageEditor = lazy(() => import('@/components/PageEditor'));
const SqlWidget = lazy(() => import('@/components/SqlWidget'));

const categoryCount = 6;
const latestCount = 5;

/** The Overview, or a page that the user made: widgets in the order and widths chosen for them. */
export default function WidgetPage({
  items,
  widgets,
  widgetSource,
  sqlWidgets,
  sqlSource,
  sharedFilters,
  filterChoices,
  onOpenWidget,
  editing,
  accounts,
  transactions,
  source,
  options,
  series,
  subscriptions,
  today,
  currentMonth,
  combined,
  incomeLabel,
  money,
  amountsHidden,
  insights,
  onDismissInsights,
  cover,
  planBasis,
  savePence,
  budgets,
  widerBudgets,
  onOpenWiderBudget,
  everyAccountShown,
  onOpenView,
  onOpenBudgetSettings,
  onOpenMonth,
  onOpenTransactions,
}: {
  /** The widgets on the page, in order. */
  items: PageItem[];
  /** Those that the user made. */
  widgets: Widgets;
  widgetSource: WidgetSource;
  /** Those made from queries. */
  sqlWidgets: Settings['sqlWidgets'];
  sqlSource: SqlWidgetSource;
  /** Filters at the top of the page, which set those of its SQL widgets. */
  sharedFilters: SqlFilter[];
  filterChoices: FilterChoices;
  /** Opens the transactions that one counts. */
  onOpenWidget: (id: string) => void;
  /** Null while the page is only shown. */
  editing: PageChanges | null;
  /** The accounts in view. */
  accounts: Account[];
  /** Their whole history, newest first. */
  transactions: DashboardTransaction[];
  /** What estimates are based on. */
  source: ForecastSource;
  /** For the details of a payment. */
  options: TransactionOptions;
  /** Recurring payments, including those that have stopped. */
  series: Subscription<DashboardTransaction>[];
  subscriptions: Subscription<DashboardTransaction>[];
  today: Date;
  /** Today's month as YYYY-MM. */
  currentMonth: string;
  combined: boolean;
  incomeLabel: string;
  money: FormatMoney;
  amountsHidden: boolean;
  insights: Insight[];
  onDismissInsights: (ids: string[]) => void;
  /** Null until a pot is chosen. Counts every account. */
  cover: EmergencyCover | null;
  /** Null without enough history. Counts every account. */
  planBasis: PlanBasis | null;
  /** What the user chose to save each month. */
  savePence: number | undefined;
  /** Empty when they do not cover the accounts in view. */
  budgets: BudgetProgress[];
  /** Those that also count accounts out of view. */
  widerBudgets: BudgetProgress[];
  /** Opens the transactions of one of those, in every account. */
  onOpenWiderBudget: (budget: BudgetProgress) => void;
  /** Whether the plan and emergency savings count only accounts in view. */
  everyAccountShown: boolean;
  onOpenView: (view: View) => void;
  onOpenBudgetSettings: () => void;
  onOpenMonth: (monthKey: string) => void;
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
}) {
  const month = useMemo(
    () => monthDetails(transactions, currentMonth, today, combined),
    [transactions, currentMonth, today, combined],
  );
  const [openPayment, setOpenPayment] = useState<DashboardTransaction | null>(null);
  const pay = nextPay(source.paySources, today);
  const usually = (amount: number | undefined) =>
    amount === undefined ? 'No usual month yet' : `Usually ${money(amount)}${month.throughDay ? ' by now' : ''}`;
  const place = (wanted: BuiltInId) => items.findIndex(({ id }) => id === wanted);
  const leads = (one: BuiltInId, other: BuiltInId) => place(one) !== -1 && place(one) < place(other);
  const plan = planBasis && (
    <PlanCard basis={planBasis} savePence={savePence} onOpenSettings={onOpenBudgetSettings} money={money} />
  );
  const emergency = cover && <EmergencyCard cover={cover} onOpenSettings={onOpenBudgetSettings} money={money} />;

  /** Null for those with nothing to show now. */
  const builtIn: Record<BuiltInId, ReactNode> = {
    balance: showsBalance(accounts) ? <BalanceSummary accounts={accounts} money={money} /> : null,
    insights:
      insights.length > 0 ? (
        <InsightsPanel
          insights={insights}
          accounts={accounts}
          money={money}
          onOpenTransactions={onOpenTransactions}
          onOpenPayment={setOpenPayment}
          onDismiss={onDismissInsights}
        />
      ) : null,
    goals: potGoals(accounts).length > 0 ? <PotGoals accounts={accounts} money={money} /> : null,
    emergency: everyAccountShown
      ? emergency
      : emergency && <WiderSavings label="Emergency savings count all accounts">{emergency}</WiderSavings>,
    month: (
      <Headline
        // The balance leads when it is above.
        compact={showsBalance(accounts) && leads('balance', 'month')}
        label={`${today.toLocaleDateString('en-GB', { month: 'long' })} so far`}
        value={money(month.net, true)}
        details={[
          { label: incomeLabel, value: money(month.income), note: usually(month.usual?.income) },
          { label: 'Spending', value: money(month.spend), note: usually(month.usual?.spend) },
        ]}
      >
        {month.usual && (
          <p>
            Usually {money(month.usual.net, true)}
            {month.throughDay ? ' by now' : ''}.
          </p>
        )}
        {pay?.late && (
          <p>
            Pay of about {money(pay.amount)} was expected around {formatDay(pay.next)} and has not arrived yet.
          </p>
        )}
        <PayNote month={month} money={money} />
      </Headline>
    ),
    plan: everyAccountShown
      ? plan
      : // Without an amount there is only an invitation to choose one.
        plan &&
        savePence !== undefined && <WiderSavings label="Your monthly plan counts all accounts">{plan}</WiderSavings>,
    budgets:
      budgets.length > 0 || widerBudgets.length > 0 ? (
        <BudgetsCard
          budgets={budgets}
          wider={widerBudgets}
          onOpenWider={onOpenWiderBudget}
          money={money}
          onOpenBudget={budget => onOpenTransactions(budgetFilters(budget, currentMonth))}
          onOpenSettings={onOpenBudgetSettings}
        />
      ) : null,
    pace: <PaceWidget source={source} series={series} money={money} amountsHidden={amountsHidden} />,
    categories: (
      <Panel
        title="This month by category"
        action={<PanelLink onClick={() => onOpenMonth(currentMonth)}>See the month</PanelLink>}
      >
        <CategoryComparisonList
          categories={month.categories.slice(0, categoryCount)}
          money={money}
          onOpenCategory={category => onOpenTransactions({ month: currentMonth, category })}
        />
        {everyAccountShown && budgets.length === 0 && !savePence && (
          <p className="pt-2 text-muted-foreground">
            To see what is left to spend, <PanelLink onClick={onOpenBudgetSettings}>set a budget</PanelLink>.
          </p>
        )}
      </Panel>
    ),
    ahead: canForecastBalance(accounts) ? (
      <BalanceAhead source={source} accounts={accounts} money={money} amountsHidden={amountsHidden} />
    ) : null,
    due: (
      <DuePanel
        subscriptions={subscriptions}
        accounts={accounts}
        today={today}
        money={money}
        onOpenAll={() => onOpenView('recurring')}
      />
    ),
    latest: (
      <Panel
        title="Latest transactions"
        action={<PanelLink onClick={() => onOpenTransactions({})}>View all</PanelLink>}
      >
        <TransactionList
          rows={transactions.slice(0, latestCount)}
          accounts={accounts}
          money={money}
          amountsHidden={amountsHidden}
        />
      </Panel>
    ),
  };
  const cellOf = (item: PageItem): PageCell => {
    if (item.heading) {
      return {
        ...item,
        title: item.heading,
        content: <Subheading title={item.heading} description={item.description} />,
      };
    }
    const own = findBuiltIn(item.id);
    if (own) return { ...item, title: own.title, content: builtIn[own.id] || null };
    if (Object.hasOwn(sqlWidgets, item.id)) {
      const rule = sqlWidgets[item.id];
      return {
        ...item,
        title: rule.name,
        content: (
          <Suspense
            fallback={
              <WidgetFrame
                title={rule.name}
                description={rule.description}
                plain={rule.plain}
                leads={rule.show === 'figure'}
              >
                <SqlPlaceholder show={rule.show} summary={rule.summary} />
              </WidgetFrame>
            }
          >
            <SqlWidget
              id={item.id}
              rule={rule}
              source={sqlSource}
              amountsHidden={amountsHidden}
              pageChoices={pageValues(rule.filters ?? [], sharedFilters, filterChoices)}
            />
          </Suspense>
        ),
      };
    }
    const rule = widgets[item.id];
    return {
      ...item,
      title: widgetTitle(rule, widgetSource.categoryNames),
      content: (
        <CustomWidget
          rule={rule}
          source={widgetSource}
          money={money}
          amountsHidden={amountsHidden}
          onOpen={() => onOpenWidget(item.id)}
        />
      ),
    };
  };
  const cells = items.map(cellOf);

  const filled = fillRows(cells.filter(({ content }) => content));
  const shown =
    filled.length === 0 ? (
      <p className="text-muted-foreground">
        {items.length === 0
          ? 'This page is empty. Use the pencil button to add widgets.'
          : 'The widgets on this page have nothing to show at the moment.'}
      </p>
    ) : (
      <div className="grid gap-5 @4xl:grid-cols-2">
        {filled.map(({ id, width, content }) => (
          <div
            key={id}
            className={`group/cell @container min-w-0 *:data-[slot=card]:h-full ${width === 'full' ? '@4xl:col-span-2' : ''}`}
          >
            {content}
          </div>
        ))}
      </div>
    );

  return (
    <div className="@container">
      <TransactionDialog
        {...options}
        row={openPayment}
        onClose={() => setOpenPayment(null)}
        money={money}
        amountsHidden={amountsHidden}
      />
      {editing ? (
        <Suspense fallback={shown}>
          <PageEditor cells={cells} cellOf={cellOf} widgets={widgets} {...editing} />
        </Suspense>
      ) : (
        shown
      )}
    </div>
  );
}
