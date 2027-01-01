import { useMemo } from 'react';
import CategoryComparisonList from '@/components/CategoryComparisonList';
import Headline from '@/components/Headline';
import Panel from '@/components/Panel';
import PayNote from '@/components/PayNote';
import PanelLink from '@/components/PanelLink';
import TransactionIcon from '@/components/TransactionIcon';
import type { Account } from '../../shared/snapshot.ts';
import { parseDateParts, type DashboardTransaction, type LedgerState } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { monthDetails } from '../month-details.ts';

const listLength = 6;

export default function Month({
  accounts,
  transactions,
  monthKey,
  currentMonth,
  today,
  combined,
  incomeLabel,
  isCredit,
  money,
  onOpenTransactions,
  onOpenSettings,
}: {
  /** The accounts in view. */
  accounts: Account[];
  transactions: DashboardTransaction[];
  /** YYYY-MM. */
  monthKey: string;
  currentMonth: string;
  today: Date;
  combined: boolean;
  incomeLabel: string;
  /** Whether the view covers only Flex. */
  isCredit: boolean;
  money: FormatMoney;
  onOpenTransactions: (filters: Partial<LedgerState>) => void;
  onOpenSettings: () => void;
}) {
  const details = useMemo(
    () => monthDetails(transactions, monthKey, today, combined),
    [transactions, monthKey, today, combined],
  );
  const { income, spend, net, moved, usual, throughDay, merchants, payments, txCount } = details;
  const inProgress = monthKey === currentMonth;
  const name = parseDateParts(`${monthKey}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const outcome = isCredit
    ? net < 0
      ? 'More borrowed than paid off'
      : 'More paid off than borrowed'
    : net < 0
      ? 'Overspent'
      : 'Kept';
  const excludesFlex = Math.abs(income - spend - net) >= 0.005;
  const usually = (amount: number | undefined) =>
    amount === undefined ? 'No usual month yet' : `Usually ${money(amount)}${throughDay ? ' by now' : ''}`;

  return (
    <div className="@container space-y-4">
      <Headline
        label={inProgress ? `${name} so far` : `${outcome} in ${name}`}
        value={inProgress ? money(net, true) : money(Math.abs(net))}
        negative={net < 0 && !inProgress}
        details={[
          { label: incomeLabel, value: money(income), note: usually(usual?.income) },
          { label: 'Spending', value: money(spend), note: usually(usual?.spend) },
        ]}
      >
        <PayNote month={details} money={money} />
        {moved !== 0 && (
          <p>
            {money(Math.abs(moved))} {moved > 0 ? 'saved or moved' : 'moved back from savings'} is not counted as{' '}
            {moved > 0 ? 'spending' : 'income'}. <PanelLink onClick={onOpenSettings}>Change</PanelLink>
          </p>
        )}
        <p>
          <PanelLink onClick={() => onOpenTransactions({ month: monthKey })}>
            {`See ${txCount.toLocaleString('en-GB')} ${txCount === 1 ? 'transaction' : 'transactions'}`}
          </PanelLink>
        </p>
        {excludesFlex && (
          <p className="mt-1 text-xs">
            {incomeLabel} and spending leave out matched Flex repayments and entries labelled Flex, so they do not add
            up to the total.
          </p>
        )}
      </Headline>

      <Panel title="Spending by category">
        <CategoryComparisonList
          categories={details.categories}
          money={money}
          onOpenCategory={category => onOpenTransactions({ month: monthKey, category })}
        />
        {usual && (
          <p className="pt-2 text-xs text-muted-foreground">
            Usual is the median of up to 12 full months before this one
            {throughDay ? `, counting each month up to day ${throughDay}` : ''}. Refunds are taken off spending.
          </p>
        )}
      </Panel>

      <div className="grid gap-4 @3xl:grid-cols-2">
        <Panel title="Where it went">
          {merchants.length === 0 ? (
            <p className="text-muted-foreground">No payments this month.</p>
          ) : (
            <ul className="divide-y divide-border">
              {merchants.slice(0, listLength).map(merchant => (
                <li key={merchant.name}>
                  <button
                    type="button"
                    title={`Show ${merchant.name} transactions`}
                    onClick={() => onOpenTransactions({ month: monthKey, search: merchant.name })}
                    className="group flex h-11 w-full items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {/* Every merchant has a payment, which has its icon. */}
                    <TransactionIcon row={payments.find(({ name }) => name === merchant.name)!} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate underline-offset-4 group-hover:underline">{merchant.name}</span>
                      <span className="block text-xs text-muted-foreground sm:hidden">
                        {paymentCount(merchant.count)}
                      </span>
                    </span>
                    <span className="text-muted-foreground max-sm:hidden">{paymentCount(merchant.count)}</span>
                    <span className="min-w-22 text-right">{money(merchant.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Largest payments">
          {payments.length === 0 ? (
            <p className="text-muted-foreground">No payments this month.</p>
          ) : (
            <ul className="divide-y divide-border">
              {payments.slice(0, listLength).map(row => (
                <li key={row.id} className="flex h-11 items-center gap-3">
                  <span className="w-13 shrink-0 text-muted-foreground">{formatDay(row.date)}</span>
                  <TransactionIcon row={row} accounts={accounts} />
                  <span className="min-w-0 flex-1 truncate">{row.name}</span>
                  <span className="hidden text-muted-foreground sm:inline">{row.category}</span>
                  <span className="min-w-22 text-right">{money(-row.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function paymentCount(count: number) {
  return `${count} ${count === 1 ? 'payment' : 'payments'}`;
}
