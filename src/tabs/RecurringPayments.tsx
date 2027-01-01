import { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import Headline from '@/components/Headline';
import Panel from '@/components/Panel';
import SubscriptionChanges from '@/components/SubscriptionChanges';
import TransactionIcon from '@/components/TransactionIcon';
import TransactionDialog, { type TransactionOptions } from '@/components/TransactionDialog';
import UpcomingPanel from '@/components/UpcomingPanel';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { DashboardTransaction, LedgerState } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import type { SubscriptionChange } from '../subscription-changes.ts';
import { annualCost, isPausedForNow, upcomingPayments, type Subscription } from '../subscriptions.ts';

const days = 30;

export default function RecurringPayments({
  options,
  today,
  money,
  amountsHidden,
  changes,
  cardChecks,
  onOpenTransactions,
}: {
  options: TransactionOptions;
  today: Date;
  money: FormatMoney;
  amountsHidden: boolean;
  changes: SubscriptionChange<DashboardTransaction>[];
  /** Cards saved at merchants that have not been paid. */
  cardChecks: DashboardTransaction[];
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
}) {
  const { accounts, subscriptions } = options;
  const counted = subscriptions.filter(subscription => !isPausedForNow(subscription));
  const [editing, setEditing] = useState<DashboardTransaction | null>(null);
  const upcoming = useMemo(() => upcomingPayments(subscriptions, today, days), [subscriptions, today]);
  const changesPanel = (
    <SubscriptionChanges
      changes={changes}
      cardChecks={cardChecks}
      accounts={accounts}
      money={money}
      onOpenTransactions={onOpenTransactions}
    />
  );
  if (subscriptions.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">
          No recurring payments found. To add one, choose a payment in Transactions and set how often it repeats.
        </p>
        {changesPanel}
      </div>
    );
  }

  const annualTotal = annualCost(subscriptions);
  // Late payments are marked in the table.
  const scheduled = upcoming.filter(payment => !payment.late);
  const next = scheduled.at(0);

  return (
    <div className="@container space-y-4">
      <TransactionDialog
        {...options}
        row={editing}
        onClose={() => setEditing(null)}
        money={money}
        amountsHidden={amountsHidden}
      />
      <Headline
        label="Estimated each month"
        value={money(annualTotal / 12)}
        details={[
          {
            label: 'Each year',
            value: money(annualTotal),
            note: counted.length === 1 ? '1 payment' : `${counted.length} payments`,
          },
        ]}
      >
        <p>
          {next && (
            <>
              <strong className="font-medium text-foreground">{next.name}</strong> is next, {money(next.amount)} on{' '}
              {formatDay(next.date)}.{' '}
            </>
          )}
          Something missing? Choose a payment in Transactions and set how often it repeats.
        </p>
      </Headline>

      {scheduled.length > 0 && <UpcomingPanel payments={scheduled} today={today} days={days} money={money} />}

      {changesPanel}

      <Panel title="All recurring payments" flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="hidden @4xl:table-cell">Category</TableHead>
              <TableHead className="hidden @4xl:table-cell">Repeats</TableHead>
              <TableHead className="max-md:hidden">Last paid</TableHead>
              <TableHead>Next</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right max-md:hidden">Yearly</TableHead>
              <TableHead className="hidden text-right @4xl:table-cell">Paid so far</TableHead>
              <TableHead>
                <span className="sr-only">Edit</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subscriptions.map(sub => (
              // The button makes the row's action available to keyboards and screen readers.
              <TableRow
                key={sub.key}
                className="group cursor-pointer"
                onClick={() => onOpenTransactions({ subscription: sub.key, period: 'all' })}
              >
                <TableCell className="max-md:w-full max-md:max-w-0 md:max-w-64">
                  <div className="flex items-center gap-3">
                    <TransactionIcon row={sub.items.at(-1)!} accounts={accounts} />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        title={`Show ${sub.name} payments`}
                        className="block max-w-full cursor-pointer truncate font-medium underline-offset-4 group-hover:underline"
                      >
                        {sub.name}
                      </button>
                      <span className="block truncate text-xs text-muted-foreground @4xl:hidden">
                        {sub.frequency}, {sub.category}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden text-muted-foreground @4xl:table-cell">{sub.category}</TableCell>
                <TableCell className="hidden text-muted-foreground @4xl:table-cell">{sub.frequency}</TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">{formatDay(sub.lastPaid)}</TableCell>
                <TableCell>
                  {isPausedForNow(sub) ? 'Paused' : formatDay(sub.nextDue)}
                  {nextNote(sub, today) && (
                    <span className="block text-xs text-muted-foreground">{nextNote(sub, today)}</span>
                  )}
                </TableCell>
                <TableCell className="text-right font-medium">{money(sub.avgAmount)}</TableCell>
                <TableCell className="text-right max-md:hidden">{money(sub.annualRunRate)}</TableCell>
                <TableCell className="hidden text-right text-muted-foreground @4xl:table-cell">
                  {money(sub.items.reduce((sum, row) => sum - row.amount, 0))}
                </TableCell>
                <TableCell className="w-0 pl-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Change how often ${sub.name} repeats, or pause or cancel it`}
                    onClick={event => {
                      event.stopPropagation();
                      setEditing(sub.items.at(-1)!);
                    }}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

/** What to know about the next date, if anything. */
function nextNote({ status, until, missed, nextDue }: Subscription<DashboardTransaction>, today: Date) {
  if (status === 'paused') return until ? 'Paused until then' : null;
  if (missed) return `Missed ${formatDay(missed)}`;
  return nextDue < today ? 'Not seen yet' : null;
}
