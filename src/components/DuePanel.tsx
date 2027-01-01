import { useMemo } from 'react';
import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import TransactionIcon from '@/components/TransactionIcon';
import type { Account } from '../../shared/snapshot.ts';
import type { DashboardTransaction } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { upcomingPayments, type Subscription } from '../subscriptions.ts';

const dueCount = 5;

/** The next recurring payments, with their total. */
export default function DuePanel({
  subscriptions,
  accounts,
  today,
  money,
  onOpenAll,
}: {
  subscriptions: Subscription<DashboardTransaction>[];
  /** The accounts in view. */
  accounts: Account[];
  today: Date;
  money: FormatMoney;
  onOpenAll: () => void;
}) {
  const upcoming = useMemo(() => upcomingPayments(subscriptions, today, 30), [subscriptions, today]);
  return (
    <Panel title="Due in the next 30 days" action={<PanelLink onClick={onOpenAll}>View all</PanelLink>}>
      {upcoming.length === 0 ? (
        <p className="text-muted-foreground">No payments expected.</p>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {upcoming.slice(0, dueCount).map(payment => (
              <li
                key={`${payment.name} ${payment.date.getTime()} ${payment.amount}`}
                className="flex h-11 items-center gap-3"
              >
                <span className="w-13 shrink-0 text-muted-foreground">{formatDay(payment.date)}</span>
                <TransactionIcon row={payment.latest} accounts={accounts} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{payment.name}</span>
                  {payment.late && <span className="block text-xs text-muted-foreground">Not seen yet</span>}
                </span>
                <span>{money(payment.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="flex h-11 items-center justify-between border-t border-border text-muted-foreground">
            {upcoming.length > dueCount ? `All ${upcoming.length}, estimated` : 'Total, estimated'}
            <strong className="font-semibold text-foreground">
              {money(upcoming.reduce((sum, payment) => sum + payment.amount, 0))}
            </strong>
          </p>
        </>
      )}
    </Panel>
  );
}
