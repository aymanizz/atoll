import { useMemo, useState } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import Headline from '@/components/Headline';
import Panel from '@/components/Panel';
import ToggleGroup from '@/components/ToggleGroup';
import TransactionIcon from '@/components/TransactionIcon';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Account } from '../../shared/snapshot.ts';
import { recurringIds } from '../commitments.ts';
import { formatDates, type DashboardTransaction, type LedgerState } from '../dashboard-data.ts';
import { formatGBP, type FormatMoney } from '../format.ts';
import { merchantTotals, smallPence, smallPurchases, weekdayAverages, type MerchantTotal } from '../merchants.ts';
import { chosenRange, comparePeriods, comparisons, type CompareWith } from '../period-comparison.ts';
import { customPeriod, datesIn } from '../period.ts';
import type { Subscription } from '../subscriptions.ts';

const listLength = 15;
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const orders = [
  { value: 'total', label: 'Most spent' },
  { value: 'visits', label: 'Most visits' },
] as const;
type Order = (typeof orders)[number]['value'];

/** Where the money goes: totals by merchant, and habits by day and by size. */
export default function Merchants({
  accounts,
  transactions,
  series,
  period,
  compareWith,
  onCompareWithChange,
  today,
  yearStart,
  combined,
  money,
  onOpenTransactions,
}: {
  /** The accounts in view. */
  accounts: Account[];
  transactions: DashboardTransaction[];
  /** Recurring payments, including those that have stopped. */
  series: Subscription<DashboardTransaction>[];
  period: string;
  compareWith: CompareWith;
  onCompareWithChange: (compareWith: CompareWith) => void;
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
  combined: boolean;
  money: FormatMoney;
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
}) {
  const [order, setOrder] = useState<Order>('total');
  const [all, setAll] = useState(false);
  const range = useMemo(
    () => chosenRange(period, transactions, today, yearStart),
    [period, transactions, today, yearStart],
  );
  const { dates, earlier } = useMemo(() => {
    const compared = comparePeriods(transactions, range, compareWith, today, combined, 'spending');
    // A comparison that starts late would leave out part of the period.
    if (compared.range.from === range.from) return { dates: compared.soFar, earlier: compared.baseline?.soFar ?? null };
    return { dates: comparePeriods(transactions, range, 'none', today, combined, 'spending').soFar, earlier: null };
  }, [transactions, range, compareWith, today, combined]);
  const recurring = useMemo(() => recurringIds(series), [series]);
  const merchants = useMemo(
    () => (dates ? merchantTotals(transactions, dates, earlier, combined) : []),
    [transactions, dates, earlier, combined],
  );
  const byDay = useMemo(
    () => (dates ? weekdayAverages(transactions, recurring, dates) : []),
    [transactions, recurring, dates],
  );
  const small = useMemo(
    () => (dates ? smallPurchases(transactions, recurring, dates) : null),
    [transactions, recurring, dates],
  );
  if (!dates || !small || merchants.length === 0) {
    return <p className="text-muted-foreground">No purchases in this period.</p>;
  }

  const total = merchants.reduce((sum, merchant) => sum + merchant.total, 0);
  const visits = merchants.reduce((sum, merchant) => sum + merchant.visits, 0);
  const sorted = order === 'visits' ? merchants.toSorted((a, b) => b.visits - a.visits) : merchants;
  const openMerchant = (name: string) =>
    onOpenTransactions({ search: name, period: customPeriod(dates.from, dates.to) });
  const weeks = datesIn(dates).length / 7;
  const highest = Math.max(1, ...byDay);
  const busiest = byDay.indexOf(Math.max(...byDay));

  return (
    <div className="@container space-y-4">
      <Headline
        label={`Spent at ${merchants.length.toLocaleString('en-GB')} ${merchants.length === 1 ? 'merchant' : 'merchants'}`}
        value={money(total)}
        details={[
          {
            label: 'Payments',
            value: visits.toLocaleString('en-GB'),
            note: `${(visits / weeks).toFixed(1)} a week`,
          },
          { label: 'Average payment', value: money(total / visits), note: 'After refunds' },
        ]}
      >
        <p>
          {formatDates(dates)}
          {earlier && `, compared with ${formatDates(earlier)}`}.
          {!earlier && compareWith !== 'none' && ' Your history does not go back far enough to compare.'} Transfers to
          people are left out.
        </p>
      </Headline>

      <Panel
        title="Merchants"
        flush
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DashboardSelect
              aria-label="Compare with"
              size="sm"
              items={comparisons.map(option => ({ ...option }))}
              value={compareWith}
              onValueChange={value => onCompareWithChange(value as CompareWith)}
            />
            <ToggleGroup label="Order" options={[...orders]} value={order} onChange={setOrder} />
          </div>
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="text-right max-sm:hidden">Visits</TableHead>
              <TableHead className="hidden text-right @3xl:table-cell">Average</TableHead>
              <TableHead className="hidden text-right @3xl:table-cell">Share</TableHead>
              <TableHead className="text-right">Spent</TableHead>
              {earlier && <TableHead className="text-right max-sm:hidden">Change</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.slice(0, all ? undefined : listLength).map(merchant => (
              <MerchantRow
                key={merchant.latest.id}
                merchant={merchant}
                share={merchant.total / total}
                accounts={accounts}
                money={money}
                onOpen={() => openMerchant(merchant.name)}
              />
            ))}
          </TableBody>
        </Table>
        {merchants.length > listLength && (
          <div className="px-4 py-2.5 sm:px-5">
            <Button type="button" variant="link" size="xs" className="px-0 text-sm" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${merchants.length}`}
            </Button>
          </div>
        )}
      </Panel>

      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <Panel title="By day of the week">
          <p className="mb-3 text-muted-foreground">
            {byDay[busiest] > 0
              ? `${weekdays[busiest]} is usually the most expensive day.`
              : 'Every payment in this period was a recurring one.'}
          </p>
          <ul>
            {byDay.map((amount, index) => (
              <li
                key={weekdays[index]}
                className="grid h-8.5 grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-3"
              >
                <span>{weekdays[index]}</span>
                <span
                  aria-hidden="true"
                  data-slot="progress-indicator"
                  className="h-2 rounded-sm bg-cash-spending"
                  style={{ width: `${(amount / highest) * 100}%` }}
                />
                <span className="text-right">{money(amount)}</span>
              </li>
            ))}
          </ul>
          <p className="pt-2 text-xs text-muted-foreground">
            The average for each day in the period, without recurring payments or refunds.
          </p>
        </Panel>

        <Panel title={`Small purchases, under ${formatGBP(smallPence / 100).replace('.00', '')}`}>
          <p className="font-heading text-2xl font-semibold tracking-tight">{money(small.total)}</p>
          <p className="mt-1 text-muted-foreground">
            {small.count === 0
              ? 'None in this period.'
              : `${small.count.toLocaleString('en-GB')} ${small.count === 1 ? 'purchase' : 'purchases'}, about ${(small.count / weeks).toFixed(1)} a week. At this rate they come to ${money((small.total / weeks) * 52)} a year.`}
          </p>
          <ul className="mt-3 divide-y divide-border">
            {small.merchants.slice(0, 5).map(merchant => (
              <li key={merchant.latest.id}>
                <button
                  type="button"
                  title={`Show ${merchant.name} transactions`}
                  onClick={() => openMerchant(merchant.name)}
                  className="group flex h-11 w-full items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <TransactionIcon row={merchant.latest} />
                  <span className="min-w-0 flex-1 truncate underline-offset-4 group-hover:underline">
                    {merchant.name}
                  </span>
                  <span className="text-muted-foreground">{merchant.count}×</span>
                  <span className="min-w-20 text-right">{money(merchant.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function MerchantRow({
  merchant: { name, visits, average, total, previous, latest },
  share,
  accounts,
  money,
  onOpen,
}: {
  merchant: MerchantTotal;
  share: number;
  accounts: Account[];
  money: FormatMoney;
  onOpen: () => void;
}) {
  return (
    // The button makes the row's action available to keyboards and screen readers.
    <TableRow className="group cursor-pointer" onClick={onOpen}>
      <TableCell className="w-full max-w-0">
        <div className="flex items-center gap-3">
          <TransactionIcon row={latest} accounts={accounts} />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              title={`Show ${name} transactions`}
              className="block max-w-full cursor-pointer truncate font-medium underline-offset-4 group-hover:underline"
            >
              {name}
            </button>
            <span className="block text-xs text-muted-foreground sm:hidden">
              {visits} {visits === 1 ? 'visit' : 'visits'}
            </span>
          </div>
        </div>
      </TableCell>
      <TableCell className="text-right max-sm:hidden">{visits.toLocaleString('en-GB')}</TableCell>
      <TableCell className="hidden text-right text-muted-foreground @3xl:table-cell">{money(average)}</TableCell>
      <TableCell className="hidden text-right text-muted-foreground @3xl:table-cell">
        {share < 0.01 ? 'Under 1%' : `${Math.round(share * 100)}%`}
      </TableCell>
      <TableCell className="text-right">
        <span className="font-medium">{money(total)}</span>
        {previous !== null && (
          <span className="block text-xs text-muted-foreground sm:hidden">
            <span className="sr-only">Change </span>
            {money(total - previous, true)}
          </span>
        )}
      </TableCell>
      {previous !== null && <TableCell className="text-right max-sm:hidden">{money(total - previous, true)}</TableCell>}
    </TableRow>
  );
}
