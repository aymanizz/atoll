import { useState } from 'react';
import Panel from '@/components/Panel';
import TransactionIcon from '@/components/TransactionIcon';
import { Button } from '@/components/ui/button';
import type { Account } from '../../shared/snapshot.ts';
import type { DashboardTransaction, LedgerState } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import type { SubscriptionChange } from '../subscription-changes.ts';

const listLength = 6;

/** What started, stopped, resumed or changed price, with cards saved somewhere that has not charged yet. */
export default function SubscriptionChanges({
  changes,
  cardChecks,
  accounts,
  money,
  onOpenTransactions,
}: {
  changes: SubscriptionChange<DashboardTransaction>[];
  cardChecks: DashboardTransaction[];
  accounts: Account[];
  money: FormatMoney;
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
}) {
  const [all, setAll] = useState(false);
  if (changes.length === 0 && cardChecks.length === 0) return null;
  const yearly = changes.reduce((sum, change) => sum + change.yearly, 0);

  return (
    <Panel title="What changed">
      {changes.length > 0 && (
        <>
          <p className="text-muted-foreground">
            Over the last 12 months, these add up to{' '}
            <strong className="font-medium text-foreground">{money(Math.abs(yearly))}</strong> a year{' '}
            {yearly < 0 ? 'less' : 'more'}.
          </p>
          <ul className="mt-2 divide-y divide-border">
            {changes.slice(0, all ? undefined : listLength).map(change => (
              <li key={`${change.kind} ${change.row.id}`}>
                <button
                  type="button"
                  title={`Show ${change.name} payments`}
                  onClick={() =>
                    onOpenTransactions(
                      change.kind === 'stopped'
                        ? { search: change.row.name, period: 'all' }
                        : { subscription: change.key, period: 'all' },
                    )
                  }
                  className="group flex min-h-12 w-full items-center gap-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <TransactionIcon row={change.row} accounts={accounts} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium underline-offset-4 group-hover:underline">
                      {change.name}
                    </span>
                    <span className="block text-muted-foreground">{describe(change, money)}</span>
                  </span>
                  <span className="text-right whitespace-nowrap">
                    {change.kind !== 'resumed' && (
                      <>
                        {money(change.yearly, true)}
                        <span className="block text-xs text-muted-foreground">a year</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {changes.length > listLength && (
            <Button type="button" variant="link" size="xs" className="mt-1 px-0 text-sm" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${changes.length}`}
            </Button>
          )}
        </>
      )}
      {cardChecks.length > 0 && (
        <div className={changes.length > 0 ? 'mt-4 border-t border-border pt-4' : ''}>
          <h3 className="font-medium">Card saved, nothing paid yet</h3>
          <p className="text-muted-foreground">
            These checked your card in the last 35 days without charging it. One may be a free trial that is about to
            end.
          </p>
          <ul className="mt-1 divide-y divide-border">
            {cardChecks.map(row => (
              <li key={row.id} className="flex h-11 items-center gap-3">
                <TransactionIcon row={row} accounts={accounts} />
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                <span className="text-muted-foreground">{formatDay(row.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function describe(change: SubscriptionChange<DashboardTransaction>, money: FormatMoney) {
  const date = formatDay(change.date, true);
  if (change.kind === 'started') return `Started ${date}, ${money(change.amount)} each time`;
  if (change.kind === 'stopped') return `${change.cancelled ? 'Cancelled, last' : 'Last'} paid ${date}`;
  if (change.kind === 'resumed') return `Resumed ${date} after a break`;
  return `${change.to > change.from ? 'Up' : 'Down'} from ${money(change.from)} to ${money(change.to)} on ${date}`;
}
