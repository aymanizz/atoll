import { useState, type ReactNode } from 'react';
import { CalendarDays } from 'lucide-react';
import { enGB } from 'react-day-picker/locale';
import DashboardSelect from '@/components/DashboardSelect';
import TransactionIcon from '@/components/TransactionIcon';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { isFrequency, type Hold, type RecurringRule, type Settings } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';
import { fullName, type Budget } from '../budgets.ts';
import { parseDateParts, type DashboardTransaction } from '../dashboard-data.ts';
import { formatDay, formatForeign, type FormatMoney } from '../format.ts';
import { canBePay } from '../pay.ts';
import { dateKey } from '../period.ts';
import { frequencyItems } from '../schedule.ts';
import {
  findRecurringRule,
  needsAmount,
  priceChanges,
  type RecurringRules,
  type Subscription,
} from '../subscriptions.ts';

type Scope = 'payee' | 'amount';

export interface TransactionOptions {
  /** The accounts in view. With several, each transaction says which one it is from. */
  accounts: Account[];
  recurringRules: RecurringRules;
  subscriptions: Subscription<DashboardTransaction>[];
  /** Including those that have stopped or were cancelled. */
  series: Subscription<DashboardTransaction>[];
  holds: Settings['holds'];
  /** Pauses or cancels a recurring payment after its last payment. Null when it is still being paid. */
  onSetHold: (lastPaymentId: string, hold: Hold | null) => void;
  /** Records a choice for the payee or for this exact amount. Null goes back to finding it automatically. */
  onSetRecurring: (row: DashboardTransaction, byAmount: boolean, frequency: RecurringRule['frequency'] | null) => void;
  isPay: (row: DashboardTransaction) => boolean;
  onSetPay: (row: DashboardTransaction, isPay: boolean) => void;
  /** The budgets whose accounts and categories cover a transaction, including those it is left out of. */
  budgetsFor: (row: DashboardTransaction) => Budget[];
  onLeaveOut: (row: DashboardTransaction, budgetKey: string, leave: boolean) => void;
  onOpenSettings: () => void;
  /** Reads the transaction from Monzo again and says whether it changed. Missing in the demo. */
  onRefetch?: (row: DashboardTransaction) => Promise<boolean>;
}

/** Details of one transaction, and whether it is a recurring payment or pay. */
export default function TransactionDialog({
  row,
  onClose,
  accounts,
  money,
  amountsHidden,
  onRefetch,
  budgetsFor,
  onLeaveOut,
  ...options
}: TransactionOptions & {
  /** Null when closed. */
  row: DashboardTransaction | null;
  onClose: () => void;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const account = accounts.length > 1 && accounts.find(({ id }) => id === row?.accountId);
  return (
    <Dialog open={row !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="block max-h-[calc(100dvh-2rem-2*max(var(--safe-top),var(--safe-bottom)))] w-[calc(100%-2rem-2*max(var(--safe-left),var(--safe-right)))] max-w-md overflow-y-auto p-5"
      >
        {row && (
          <>
            <div className="flex items-center gap-3">
              <TransactionIcon row={row} accounts={accounts} />
              <DialogTitle className="min-w-0 flex-1 text-lg font-semibold wrap-break-word">{row.name}</DialogTitle>
              <span className="text-lg font-semibold">{money(row.amount, true)}</span>
            </div>
            <p className="mt-1 text-muted-foreground">
              {formatDay(row.date, true)}, {row.category}, {row.type}
              {account && `, ${account.label}`}
            </p>
            {!amountsHidden && row.split && (
              <p className="mt-1 text-muted-foreground">
                Split:{' '}
                {Object.entries(row.split)
                  .map(([category, pence]) => `${category} ${money(Math.abs(pence) / 100)}`)
                  .join(', ')}
              </p>
            )}
            {!amountsHidden && row.localCurrency && row.localAmount !== undefined && (
              <p className="mt-1 text-muted-foreground">
                {formatForeign(Math.abs(row.localAmount), row.localCurrency)} in the local currency
              </p>
            )}
            {!amountsHidden && row.notes && <p className="mt-1 wrap-break-word text-muted-foreground">{row.notes}</p>}
            {onRefetch && <Refetch key={row.id} onRefetch={() => onRefetch(row)} />}
            <BudgetChoices budgets={budgetsFor(row)} row={row} onLeaveOut={onLeaveOut} />
            <div className="mt-4 border-t border-border pt-4">
              <Choice row={row} money={money} onClose={onClose} {...options} />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Refetch({ onRefetch }: { onRefetch: () => Promise<boolean> }) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState('');

  async function refetch() {
    setPending(true);
    setResult('');
    try {
      setResult((await onRefetch()) ? 'Updated.' : 'Already up to date.');
    } catch {
      setResult('Could not read it from Monzo. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={refetch}>
        {pending ? 'Updating…' : 'Update from Monzo'}
      </Button>
      <span role="status" className="text-muted-foreground">
        {result}
      </span>
    </div>
  );
}

/** The budgets a transaction counts towards, each of which it can be left out of. */
function BudgetChoices({
  budgets,
  row,
  onLeaveOut,
}: Pick<TransactionOptions, 'onLeaveOut'> & { budgets: Budget[]; row: DashboardTransaction }) {
  if (budgets.length === 0) return null;
  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="font-medium">Budgets</p>
      <ul>
        {budgets.map(budget => {
          const { key, period, leftOut } = budget;
          const name = fullName(budget);
          const isOut = leftOut.has(row.id);
          return (
            <li key={key} className="mt-2 flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block wrap-break-word">{name}</span>
                <span className="block text-muted-foreground">
                  {isOut ? 'Left out of' : 'Counts towards'} this {period === 'year' ? 'yearly' : 'monthly'} budget
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={isOut ? `Count towards ${name}` : `Leave out of ${name}`}
                onClick={() => onLeaveOut(row, key, !isOut)}
              >
                {isOut ? 'Count it' : 'Leave out'}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type ChoiceProps = Omit<TransactionOptions, 'accounts' | 'budgetsFor' | 'onLeaveOut'> & {
  row: DashboardTransaction;
  money: FormatMoney;
  onClose: () => void;
};

function Choice(props: ChoiceProps) {
  const { row, onClose } = props;
  if (row.internalTransfer) {
    return <Message onClose={onClose}>This is a transfer between your own accounts.</Message>;
  }
  if (row.amountPence < 0) return <RecurringChoice {...props} />;
  if (canBePay(row)) return <PayChoice {...props} />;
  return (
    <Message onClose={onClose}>
      {row.moved
        ? 'This counts as moved from your own savings, so it cannot be pay.'
        : 'Money in outside the Income and Transfers categories counts as a refund. If this is pay, change its category to Income in Monzo.'}
    </Message>
  );
}

function Message({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <>
      <p className="text-muted-foreground">{children}</p>
      <div className="mt-5 flex justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  );
}

function RecurringChoice({
  row,
  money,
  recurringRules,
  series,
  holds,
  onSetRecurring,
  onSetHold,
  onClose,
}: ChoiceProps) {
  const existing = findRecurringRule(recurringRules, row)?.rule;
  const found = series.find(sub => sub.items.some(item => item.id === row.id));
  const amountOnly = needsAmount(row);
  const [frequency, setFrequency] = useState<string>(existing?.frequency ?? 'auto');
  const [scope, setScope] = useState<Scope>(amountOnly || existing?.amountPence ? 'amount' : 'payee');
  const last = found?.items.at(-1);
  const hold = last && Object.hasOwn(holds, last.id) ? holds[last.id] : null;
  const [status, setStatus] = useState<Hold['kind'] | 'active'>(hold?.kind ?? 'active');
  const [until, setUntil] = useState((hold?.kind === 'paused' && hold.until) || '');
  const prices = found ? priceChanges(found.items, found.frequency).slice(-3).reverse() : [];
  const automatic = existing ? 'Automatic' : `Automatic (${found ? found.frequency.toLowerCase() : 'not recurring'})`;

  function save() {
    onSetRecurring(row, scope === 'amount', frequency === 'never' || isFrequency(frequency) ? frequency : null);
    if (last && frequency !== 'never') {
      const next: Hold | null =
        status === 'paused'
          ? { kind: status, ...(until && { until }) }
          : status === 'cancelled'
            ? { kind: status }
            : null;
      onSetHold(last.id, next);
    }
    onClose();
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-medium">Repeats</span>
        <DashboardSelect
          aria-label="Repeats"
          value={frequency}
          onValueChange={setFrequency}
          items={[{ value: 'auto', label: automatic }, ...frequencyItems, { value: 'never', label: 'Not recurring' }]}
        />
      </div>
      {frequency !== 'auto' && !amountOnly && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="font-medium">Applies to</p>
          <ToggleGroup
            label="Applies to"
            options={[
              { value: 'payee', label: 'Every payment' },
              { value: 'amount', label: `Only ${money(-row.amount)}` },
            ]}
            value={scope}
            onChange={setScope}
          />
        </div>
      )}
      <p className="mt-3 text-muted-foreground">
        {frequency === 'auto'
          ? 'The dashboard looks for payments that repeat.'
          : scope === 'amount'
            ? `Covers payments of exactly ${money(-row.amount)} to ${row.name}, past and future.`
            : `Covers every payment to ${row.name}, past and future.`}
      </p>
      {last && frequency !== 'never' && (
        <div className="mt-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-medium">Status</span>
            <DashboardSelect
              aria-label="Status"
              value={status}
              onValueChange={value => setStatus(value === 'paused' || value === 'cancelled' ? value : 'active')}
              items={[
                { value: 'active', label: found?.status === 'stopped' ? 'Stopped' : 'Active' },
                { value: 'paused', label: 'Paused or free' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
          </div>
          {status === 'paused' && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium">Next payment, if you know</span>
              <NextPaymentPicker value={until} earliest={last.date} expected={found!.nextDue} onChange={setUntil} />
            </div>
          )}
          {status !== 'active' && (
            <p className="mt-3 text-muted-foreground">
              {status === 'cancelled'
                ? 'No more payments are expected. If one arrives, the Overview tells you.'
                : until
                  ? 'Nothing is expected before that date. It still counts in the yearly total.'
                  : 'Nothing is expected, and it is left out of the totals, until a payment arrives.'}{' '}
              This does not change anything with {row.name}.
            </p>
          )}
        </div>
      )}
      {prices.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <p className="font-medium">Price changes</p>
          <ul className="text-muted-foreground">
            {prices.map(({ row: changed, from, to }) => (
              <li key={changed.id}>
                {formatDay(changed.date, true)}: {money(from)} to {money(to)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" onClick={save}>
          Save
        </Button>
      </div>
    </>
  );
}

function NextPaymentPicker({
  value,
  earliest,
  expected,
  onChange,
}: {
  /** As YYYY-MM-DD, or empty when it is not known. */
  value: string;
  earliest: Date;
  /** When it would be due if it were not paused. The calendar opens there until a date is chosen. */
  expected: Date;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseDateParts(value) : undefined;
  const label = selected ? formatDay(selected, true) : 'Choose a date';

  function choose(next: string) {
    onChange(next);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button type="button" variant="outline" className="min-w-40 justify-between px-3 font-normal" />}
        aria-label={`Next payment, ${selected ? label : 'not known'}`}
      >
        {label}
        <CalendarDays aria-hidden="true" className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Choose the next payment date" className="w-auto gap-0 p-0">
        <Calendar
          mode="single"
          required
          autoFocus
          locale={enGB}
          selected={selected}
          defaultMonth={selected ?? expected}
          startMonth={earliest}
          disabled={{ before: earliest }}
          onSelect={day => choose(dateKey(day))}
        />
        {value && (
          <Button type="button" variant="ghost" className="m-3 mt-0" onClick={() => choose('')}>
            Clear date
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function PayChoice({ row, isPay, onSetPay, onOpenSettings, onClose }: ChoiceProps) {
  const pay = isPay(row);
  return (
    <>
      <p className="text-muted-foreground">
        {pay
          ? `Money from ${row.name} is treated as your pay. Its schedule is in Settings.`
          : `If ${row.name} pays you regularly, the dashboard can expect the next payment.`}
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {pay && (
          <Button type="button" variant="outline" onClick={onOpenSettings}>
            Pay settings
          </Button>
        )}
        <Button
          type="button"
          variant={pay ? 'outline' : 'default'}
          onClick={() => {
            onSetPay(row, !pay);
            onClose();
          }}
        >
          {pay ? 'Not my pay' : 'This is my pay'}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  );
}
