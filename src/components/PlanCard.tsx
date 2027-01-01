import type { ReactNode } from 'react';
import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import { aboutPounds, type FormatMoney } from '../format.ts';
import { makePlan, type Plan, type PlanBasis } from '../plan.ts';

/** What is left to spend this month once bills and savings are taken off. One line until an amount to save is chosen. */
export default function PlanCard({
  basis,
  savePence,
  onOpenSettings,
  money,
}: {
  basis: PlanBasis;
  /** What to save each month. Missing until it is chosen in Settings. */
  savePence: number | undefined;
  onOpenSettings: () => void;
  money: FormatMoney;
}) {
  if (savePence === undefined) {
    // Nobody can save when bills take everything.
    return basis.income > basis.bills ? (
      <p className="text-muted-foreground">
        Want to save each month? <PanelLink onClick={onOpenSettings}>Choose an amount</PanelLink>
      </p>
    ) : null;
  }

  const plan = makePlan(basis, savePence / 100);
  const { spent, toSpend, left, daysLeft } = plan;

  return (
    <Panel title="This month’s plan" action={<PanelLink onClick={onOpenSettings}>Change savings</PanelLink>}>
      <p className={`font-heading text-2xl font-semibold tracking-tight ${left < 0 ? 'text-destructive' : ''}`}>
        {left < 0 ? `${money(-left)} over` : `${money(left)} left to spend`}
      </p>
      <p className="mt-1 text-muted-foreground">
        {describePace(plan, money)}
        {daysLeft === 1 ? ' Last day of the month.' : ` ${daysLeft} days left.`}
      </p>
      <div aria-hidden="true" data-slot="progress" className="mt-3 mb-1.5 h-2 rounded-sm bg-muted">
        <div
          data-slot="progress-indicator"
          className={`h-full rounded-sm ${left < 0 ? 'bg-destructive' : 'bg-cash-spending'}`}
          style={{ width: `${left < 0 ? 100 : toSpend > 0 ? Math.max(0, spent / toSpend) * 100 : 0}%` }}
        />
      </div>
      {toSpend > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {money(spent)} spent of {money(toSpend)}, apart from bills
        </p>
      )}

      <dl className="mt-4 divide-y divide-border border-t border-border">
        <Line label={plan.incomeIsUsual ? 'Usual income' : 'Income this month'} value={money(plan.income)} />
        <Line
          label="Bills"
          note={plan.spread > 0 && `${money(plan.spread)} of it towards quarterly and yearly ones`}
          value={money(-plan.bills)}
        />
        <Line label="Savings" note={describeSaved(plan, money)} value={money(-plan.save)} />
        <Line label="To spend" value={money(toSpend)} strong />
      </dl>

      {plan.spreadPaid > plan.spread && (
        <p className="pt-2 text-xs text-muted-foreground">
          {money(plan.spreadPaid)} of quarterly and yearly bills left this month. The plan counts only their monthly
          share, so your balance will be lower than it suggests.
        </p>
      )}
    </Panel>
  );
}

function Line({
  label,
  note,
  value,
  strong = false,
}: {
  label: string;
  note?: ReactNode;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'font-semibold' : ''}`}>
      <dt className="min-w-0">
        {label}
        {note && <span className="block text-[13px] text-muted-foreground">{note}</span>}
      </dt>
      <dd className="shrink-0">{value}</dd>
    </div>
  );
}

function describePace({ toSpend, left, perDay, endsWithSpare }: Plan, money: FormatMoney) {
  if (toSpend < 0) return 'Bills and savings come to more than your income.';
  if (left < 0) return 'You have spent more than the plan.';
  if (endsWithSpare) return 'You could move some of it to savings.';
  return perDay > 0 ? `That is ${aboutPounds(perDay, money)} a day.` : 'That is less than £1 a day.';
}

function describeSaved({ save, saved }: Plan, money: FormatMoney) {
  if (saved < 0) return `${money(-saved)} more taken out than saved so far`;
  return saved >= save ? `${money(saved)} saved so far` : `${money(saved)} saved so far, ${money(save - saved)} to go`;
}
