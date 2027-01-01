import Panel from '@/components/Panel';
import { PotIcon } from '@/components/TransactionIcon';
import type { Account } from '../../shared/snapshot.ts';
import { holdings } from '../balance.ts';
import type { FormatMoney } from '../format.ts';
import { potGoals } from '../pot-goals.ts';

/** How close each pot is to the goal set for it in Monzo. Shows nothing when no pot has one. */
export default function PotGoals({ accounts, money }: { accounts: Account[]; money: FormatMoney }) {
  const goals = potGoals(accounts);
  if (goals.length === 0) return null;
  const several = holdings(accounts).length > 1;
  return (
    <Panel title="Savings goals">
      <ul className="grid gap-x-8 gap-y-5 @3xl:grid-cols-2">
        {goals.map(({ key, pot, accountLabel, goalPence, percent, leftPence }) => (
          <li key={key} className="flex min-w-0 items-center gap-3">
            <PotIcon pot={pot} />
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <span className="truncate">
                  {pot.name}
                  {several && <span className="text-muted-foreground"> · {accountLabel}</span>}
                </span>
                <span className="shrink-0">{percent}%</span>
              </p>
              <div aria-hidden="true" data-slot="progress" className="my-1.5 h-2 overflow-hidden rounded-full bg-muted">
                <div
                  data-slot="progress-indicator"
                  className="h-full rounded-full bg-cash-income"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted-foreground">
                <span>
                  {money(pot.balancePence / 100)} of {money(goalPence / 100)}
                </span>
                <span>{leftPence === 0 ? 'Goal reached' : `${money(leftPence / 100)} to go`}</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
