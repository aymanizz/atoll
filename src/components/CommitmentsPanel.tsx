import { useMemo } from 'react';
import MonthlyCashflowChart from '@/components/MonthlyCashflowChart';
import Panel from '@/components/Panel';
import { commitmentMonths, commitmentsByMonth, recurringIds, summarizeCommitments } from '../commitments.ts';
import type { DashboardTransaction } from '../dashboard-data.ts';
import type { FormatMoney } from '../format.ts';
import type { DateRange } from '../period.ts';
import type { Subscription } from '../subscriptions.ts';

/** How much of each month's spending was recurring payments, and how much was not. */
export default function CommitmentsPanel({
  transactions,
  series,
  range,
  today,
  combined,
  incomeLabel,
  onOpenMonth,
  money,
  amountsHidden,
}: {
  transactions: DashboardTransaction[];
  /** Recurring payments, including those that have stopped. */
  series: Subscription<DashboardTransaction>[];
  range: DateRange;
  today: Date;
  combined: boolean;
  incomeLabel: string;
  onOpenMonth: (monthKey: string) => void;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const months = useMemo(() => commitmentMonths(range, today), [range, today]);
  const data = useMemo(
    () => commitmentsByMonth(transactions, recurringIds(series), months, combined),
    [transactions, series, months, combined],
  );
  const { fixed, spread, usualIncome, usualFlexible, flexRepaid } = useMemo(
    () => summarizeCommitments(transactions, series, today, combined),
    [transactions, series, today, combined],
  );
  if (series.length === 0 || months.length === 0) return null;
  const share = usualIncome && usualIncome > 0 ? Math.round((fixed / usualIncome) * 100) : null;

  return (
    <Panel title="Fixed and flexible costs">
      <p className="font-heading text-2xl font-semibold tracking-tight">{money(fixed)} a month is fixed</p>
      <p className="mt-1 text-muted-foreground">
        {share !== null && `That is ${share}% of your usual ${incomeLabel.toLowerCase()}. `}
        {spread > 0 && `It includes ${money(spread)} a month for payments that leave less often. `}
        {usualFlexible !== null && `Everything else usually comes to ${money(usualFlexible)}.`}
      </p>
      <div className="mt-4">
        <MonthlyCashflowChart
          monthlyData={data}
          view="flow"
          incomeLabel={incomeLabel}
          categories={['Fixed', 'Flexible']}
          stackColors={['var(--cash-fixed)', 'var(--cash-spending)']}
          amountsHidden={amountsHidden}
          onSelectMonth={onOpenMonth}
        />
      </div>
      <p className="pt-2 text-xs text-muted-foreground">
        Fixed is every payment on the Recurring page, in the month it left. Flexible is the rest of your spending.
        {flexRepaid > 0 &&
          ` Flex repayments, usually ${money(flexRepaid)} a month, are not added, because the purchases already count.`}
      </p>
    </Panel>
  );
}
