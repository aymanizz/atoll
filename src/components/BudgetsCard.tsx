import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import { budgetGroups, lastDays, roughly, type BudgetProgress } from '../budgets.ts';
import { aboutPounds, type FormatMoney } from '../format.ts';

const looks = {
  // The amount already says that it is over.
  over: { label: null, text: 'text-destructive', bar: 'bg-destructive' },
  'heading over': { label: 'Heading over', text: 'text-warning', bar: 'bg-warning' },
  within: { label: null, text: '', bar: 'bg-cash-spending' },
} as const;

/** What is left of each budget, with those in trouble first. Shows nothing without budgets. */
export default function BudgetsCard({
  budgets,
  wider,
  money,
  onOpenBudget,
  onOpenWider,
  onOpenSettings,
}: {
  budgets: BudgetProgress[];
  /** Those that also count accounts out of view. One button shows or hides them all. */
  wider: BudgetProgress[];
  money: FormatMoney;
  /** Opens the transactions that count towards it. */
  onOpenBudget: (budget: BudgetProgress) => void;
  /** The same for one of the wider ones, in every account. */
  onOpenWider: (budget: BudgetProgress) => void;
  onOpenSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (budgets.length === 0 && wider.length === 0) return null;
  return (
    <Panel title="Budgets" action={<PanelLink onClick={onOpenSettings}>Change budgets</PanelLink>}>
      <BudgetList budgets={budgets} money={money} onOpen={onOpenBudget} />
      {wider.length > 0 && (
        <div className={budgets.length > 0 ? 'mt-3 border-t border-border pt-1' : ''}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {wider.length === 1
              ? '1 budget also counts other accounts'
              : `${wider.length} budgets also count other accounts`}
            <ChevronDown
              aria-hidden="true"
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
          <div id={id} hidden={!open} className="pt-1">
            <BudgetList budgets={wider} money={money} onOpen={onOpenWider} namesAccounts />
          </div>
        </div>
      )}
      {(budgets.length > 0 || open) && (
        <p aria-hidden="true" className="flex items-center gap-1.5 pt-2 text-xs text-muted-foreground">
          <span className="h-3 w-0.5 bg-foreground" />
          Today
        </p>
      )}
    </Panel>
  );
}

interface ListProps {
  money: FormatMoney;
  onOpen: (budget: BudgetProgress) => void;
  /** Whether to say so when a budget counts every account. */
  namesAccounts?: boolean;
}

/** Monthly budgets beside yearly ones. */
function BudgetList({ budgets, ...props }: ListProps & { budgets: BudgetProgress[] }) {
  const groups = budgetGroups(budgets);
  if (groups.length === 0) return null;
  const several = groups.length > 1;
  return (
    <div className={`grid gap-x-8 gap-y-5 ${several ? '@3xl:grid-cols-2' : ''}`}>
      {groups.map(group => {
        const [{ daysLeft }] = group.budgets;
        return (
          <section key={group.period} className="min-w-0">
            <h3 className="text-xs text-muted-foreground">
              This {group.period}, {daysLeft === 1 ? 'last day' : `${daysLeft} days left`}
            </h3>
            <ul className={`grid gap-x-8 ${several ? '' : '@3xl:grid-cols-2'}`}>
              {group.budgets.map(budget => (
                <li key={budget.key} className="min-w-0">
                  <BudgetRow budget={budget} {...props} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function BudgetRow({ budget, money, onOpen, namesAccounts }: ListProps & { budget: BudgetProgress }) {
  const { name, status, spent, limit, carried, left, elapsed, leftOutCount } = budget;
  const { label, text, bar } = looks[status];
  const accountNames = budget.accountNames ?? (namesAccounts ? 'All accounts' : null);
  return (
    <button
      type="button"
      title="Show the transactions that count"
      onClick={() => onOpen(budget)}
      className="group block w-full py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate underline-offset-4 group-hover:underline">
          {name}
          {accountNames && <span className="text-muted-foreground"> · {accountNames}</span>}
        </span>
        <span className="flex shrink-0 items-baseline gap-2">
          {label && <span className={`text-xs font-medium ${text}`}>{label}</span>}
          <span className={`text-lg font-semibold ${status === 'over' ? text : ''}`}>
            {status === 'over' ? `${money(-left)} over` : `${money(left)} left`}
          </span>
        </span>
      </span>
      <span aria-hidden="true" data-slot="progress" className="relative my-1.5 block h-2 rounded-sm bg-muted">
        <span
          data-slot="progress-indicator"
          className={`block h-full rounded-sm ${bar}`}
          style={{ width: `${Math.min(1, Math.max(0, spent) / limit) * 100}%` }}
        />
        <span
          className="absolute -inset-y-1 w-0.5 -translate-x-full bg-foreground"
          style={{ left: `${elapsed * 100}%` }}
        />
      </span>
      <span className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted-foreground">
        <span>
          {money(spent)} of {money(limit)}
          {carried > 0 && `, ${money(carried)} carried over`}
          {leftOutCount > 0 && `, ${leftOutCount} left out`}
        </span>
        <span>{describePace(budget, money)}</span>
      </span>
    </button>
  );
}

const averageMonth = 365.25 / 12;

function describePace(budget: BudgetProgress, money: FormatMoney) {
  const { status, left, perDay, daysLeft, expected, period, carry, endsWithSpare } = budget;
  if (status === 'over') return null;
  if (status === 'heading over') return `About ${money(expected!)} by the end of the ${period}`;
  if (endsWithSpare) return 'What is left could go to savings';
  if (daysLeft <= lastDays) return carry && left > 0 ? `Carries over to next ${period}` : null;
  // Only a year has this long left.
  const [each, unit] = daysLeft > 31 ? [roughly(perDay * averageMonth), 'month'] : [roughly(perDay), 'day'];
  return each > 0 ? `${aboutPounds(each, money).replace('about', 'About')} a ${unit}` : `Less than £1 a ${unit}`;
}
