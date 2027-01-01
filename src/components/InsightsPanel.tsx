import { Gauge, X } from 'lucide-react';
import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import TransactionIcon from '@/components/TransactionIcon';
import { Button } from '@/components/ui/button';
import type { Account } from '../../shared/snapshot.ts';
import type { DashboardTransaction, LedgerState } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import type { Insight } from '../insights.ts';

/** A few things that may need attention. Hidden when there are none. */
export default function InsightsPanel({
  insights,
  accounts,
  money,
  onOpenTransactions,
  onOpenPayment,
  onDismiss,
}: {
  insights: Insight[];
  accounts: Account[];
  money: FormatMoney;
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
  /** Opens the details of a payment, where it can be marked as paused or cancelled. */
  onOpenPayment: (row: DashboardTransaction) => void;
  onDismiss: (ids: string[]) => void;
}) {
  if (insights.length === 0) return null;
  return (
    <Panel
      title="Worth a look"
      action={
        insights.length > 1 && (
          <PanelLink onClick={() => onDismiss(insights.map(({ id }) => id))}>Dismiss all</PanelLink>
        )
      }
    >
      <ul className="-my-1.5 divide-y divide-border">
        {insights.map(insight => {
          const { title, detail } = describe(insight, money);
          return (
            <li key={insight.id} className="flex items-center gap-2">
              <button
                type="button"
                title={insight.kind === 'missed' ? 'Say what happened' : 'Show the transactions'}
                onClick={() =>
                  insight.kind === 'missed' && insight.row
                    ? onOpenPayment(insight.row)
                    : onOpenTransactions(insight.filters)
                }
                className="group flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {insight.row ? (
                  <TransactionIcon row={insight.row} accounts={accounts} />
                ) : (
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-icon-lg bg-muted text-muted-foreground">
                    <Gauge aria-hidden="true" className="size-5" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block font-medium wrap-break-word underline-offset-4 group-hover:underline">
                    {title}
                  </span>
                  <span className="block text-muted-foreground">{detail}</span>
                </span>
              </button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Dismiss: ${title}`}
                onClick={() => onDismiss([insight.id])}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function describe(insight: Insight, money: FormatMoney): { title: string; detail: string } {
  const { name } = insight;
  switch (insight.kind) {
    case 'price':
      return {
        title: `${name} went ${insight.to > insight.from ? 'up' : 'down'} to ${money(insight.to)}`,
        detail: `It was ${money(insight.from)} until ${formatDay(insight.date)}. That is ${money(Math.abs(insight.yearly))} ${insight.yearly > 0 ? 'more' : 'less'} a year.`,
      };
    case 'started':
      return {
        title: `${name} is a new recurring payment`,
        detail: `${money(insight.amount)} each time since ${formatDay(insight.date)}, about ${money(insight.yearly)} a year.`,
      };
    case 'late':
      return {
        title: `${name} has not been seen`,
        detail: `About ${money(insight.amount)} was expected around ${formatDay(insight.date)}.`,
      };
    case 'missed':
      return {
        title: `${name} was not paid around ${formatDay(insight.date)}`,
        detail: 'Was it cancelled, paused or free? Choose it to say which.',
      };
    case 'charged':
      return {
        title: `${name} was paid after you marked it cancelled`,
        detail: `${money(insight.amount)} on ${formatDay(insight.date)}.`,
      };
    case 'double':
      return {
        title: `${name} may have charged you twice`,
        detail: `Two payments of ${money(insight.amount)} within a day, on ${formatDay(insight.date)}.`,
      };
    case 'large':
      return {
        title: `${money(insight.amount)} at ${name} is more than usual`,
        detail: `You usually pay about ${money(insight.usual)} there. This was on ${formatDay(insight.date)}.`,
      };
    case 'saving':
      return {
        title: 'Nothing saved since you were paid',
        detail: `Pay from ${name} arrived on ${formatDay(insight.date)}. Your plan is to save ${money(insight.save)} a month.`,
      };
    case 'budget': {
      const { status, left, limit, expected, period } = insight.budget;
      return status === 'over'
        ? {
            title: `${name} is over budget`,
            detail: `${money(-left)} more than the ${money(limit)} for this ${period}.`,
          }
        : {
            title: `${name} is heading over budget`,
            detail: `Estimated at ${money(expected!)} by the end of the ${period}, against ${money(limit)}.`,
          };
    }
  }
}
