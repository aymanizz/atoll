import TransactionIcon from '@/components/TransactionIcon';
import type { Account } from '../../shared/snapshot.ts';
import type { DashboardTransaction } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';

/** A few transactions, one to a line. */
export default function TransactionList({
  rows,
  accounts,
  money,
  amountsHidden,
}: {
  rows: DashboardTransaction[];
  /** The accounts in view. */
  accounts: Account[];
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map(row => (
        <li key={row.id} className="flex h-11 items-center gap-3">
          <span className="w-13 shrink-0 text-muted-foreground">{formatDay(row.date)}</span>
          <TransactionIcon row={row} accounts={accounts} />
          <span className="min-w-0 flex-1 truncate">{row.name}</span>
          <span className="hidden text-muted-foreground @md:inline">{row.category}</span>
          <span className={`min-w-22 text-right ${!amountsHidden && row.amount > 0 ? 'text-positive' : ''}`}>
            {money(row.amount, true)}
          </span>
        </li>
      ))}
    </ul>
  );
}
