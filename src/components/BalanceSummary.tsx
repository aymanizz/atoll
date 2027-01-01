import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, Wallet } from 'lucide-react';
import Headline from '@/components/Headline';
import { AccountIcon, PotIcon } from '@/components/TransactionIcon';
import type { Account, AccountBalance, Pot } from '../../shared/snapshot.ts';
import { balanceTotals, flexBalances, holdings, potsPence } from '../balance.ts';
import { formatTime, type FormatMoney } from '../format.ts';

/** Whether there is a balance to lead the page with. */
export function showsBalance(accounts: Account[]) {
  return holdings(accounts).length > 0 || (accounts.length === 1 && accounts[0].balance !== null);
}

/** What the accounts in view hold, less what is owed on Flex. Shows nothing until a sync has read a balance. */
export default function BalanceSummary({ accounts, money }: { accounts: Account[]; money: FormatMoney }) {
  if (!showsBalance(accounts)) return null;
  const held = holdings(accounts);
  const flex = flexBalances(accounts);
  const flexPence = flex.reduce((sum, balance) => sum + balance.availablePence, 0);
  // Monzo does not document Flex balances, so only an amount below zero is described as owed.
  const flexLabel = flexPence <= 0 ? 'Owed on Flex' : 'Flex balance';
  const flexValue = money(Math.abs(flexPence) / 100);

  if (held.length === 0) {
    return (
      <Headline label={flexLabel} value={flexValue} details={[]}>
        <p>As of {formatTime(flex[0].asOf)}.</p>
      </Headline>
    );
  }

  const totals = balanceTotals(accounts);
  const missing = accounts.filter(({ balance }) => !balance).map(({ label }) => label);
  const oldest = accounts.flatMap(({ balance }) => balance?.asOf ?? []).sort()[0];
  const hasPots = totals.potsPence !== 0 || held.some(({ balance }) => balance.pots.length > 0);
  const details = [];
  // Without pots or Flex, everything is available and the total already says so.
  if (hasPots || flex.length > 0) {
    details.push({
      label: 'Available',
      value: money(totals.availablePence / 100),
      note: held.length === 1 ? `In ${held[0].label}` : `In ${held.length} accounts`,
    });
  }
  if (hasPots) details.push({ label: 'In pots', value: money(totals.potsPence / 100), note: 'Included' });
  if (flex.length > 0) {
    details.push({ label: flexLabel, value: flexValue, note: flexPence <= 0 ? 'Deducted' : 'Included' });
  }

  return (
    <div>
      <Headline
        label={accounts.length === 1 ? `${accounts[0].label} balance` : 'Total balance'}
        value={money(totals.totalPence / 100)}
        negative={totals.totalPence < 0}
        details={details}
      >
        <p>
          As of {formatTime(oldest)}.{missing.length > 0 && ` ${missing.join(' and ')} not included yet.`}
        </p>
      </Headline>
      {(held.length > 1 || hasPots) && (
        <ul
          className={`mt-4 grid items-start gap-4 ${held.length > 1 ? '@2xl:grid-cols-2' : ''} ${held.length > 2 ? '@5xl:grid-cols-3' : ''}`}
        >
          {held.map(({ id, label, balance }) => (
            <AccountCard
              key={id}
              account={accounts.find(account => account.id === id)!}
              accounts={accounts}
              label={label}
              balance={balance}
              money={money}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** One account's balance. Opening it shows what is available and what each pot holds. */
function AccountCard({
  account,
  accounts,
  label,
  balance,
  money,
}: {
  account: Account;
  accounts: Account[];
  label: string;
  balance: AccountBalance;
  money: FormatMoney;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  // Monzo lists only the user's own pots, which can leave out some that the total includes.
  const unlisted = potsPence(balance) - balance.pots.reduce((sum, pot) => sum + pot.balancePence, 0);
  const pots: Pot[] = unlisted === 0 ? balance.pots : [...balance.pots, { name: 'Other pots', balancePence: unlisted }];
  const summary = (
    <>
      <AccountIcon account={account} accounts={accounts} />
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      <span className={`text-lg font-semibold ${balance.totalPence < 0 ? 'text-destructive' : ''}`}>
        {money(balance.totalPence / 100)}
      </span>
    </>
  );

  return (
    <li data-slot="card" className="min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-sm">
      {pots.length === 0 ? (
        <div className="flex items-center gap-3 p-4">{summary}</div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {summary}
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      )}
      {pots.length > 0 && (
        <ul id={listId} hidden={!open} className="mx-4 mb-2 divide-y divide-border border-t border-border">
          <BalanceRow
            icon={
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-icon-md bg-muted text-muted-foreground"
              >
                <Wallet className="size-3.5" />
              </span>
            }
            name="Available"
            value={money(balance.availablePence / 100)}
          />
          {pots.map((pot, index) => (
            <BalanceRow
              // biome-ignore lint/suspicious/noArrayIndexKey: Pots can share a name and some have no ID.
              key={index}
              icon={<PotIcon pot={pot} small />}
              name={pot.name}
              value={money(pot.balancePence / 100)}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function BalanceRow({ icon, name, value }: { icon: ReactNode; name: string; value: string }) {
  return (
    <li className="flex h-10 items-center gap-3">
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span>{value}</span>
    </li>
  );
}
