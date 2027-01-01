import type { ComponentProps, ReactNode } from 'react';
import { X } from 'lucide-react';
import type { AmountsProps } from '@/components/Navigation';
import CustomCategories from '@/components/CustomCategories';
import DashboardSelect from '@/components/DashboardSelect';
import Panel from '@/components/Panel';
import SearchPicker from '@/components/SearchPicker';
import ThemePanel from '@/components/ThemePanel';
import { Button } from '@/components/ui/button';
import { isFrequency, type PayRule, type RecurringRule } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';
import type { LedgerState } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import type { TransferPayee } from '../moved-payees.ts';
import { addDays, frequencyItems } from '../schedule.ts';
import { lateInMonth, type PaySource } from '../pay.ts';
import type { CategoryNames, CustomCategory } from '../readable-transactions.ts';
import type { RecurringRules } from '../subscriptions.ts';

/** Panels that other pages link to, by the ID of each. */
export type SettingsPanel = 'pay' | 'budgets' | 'moved';

const rowClass = 'flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5';

interface AccountsPanelProps {
  /** Every imported account, excluded or not. */
  accounts: Account[];
  hiddenAccounts: Set<string>;
  onHideAccount: (id: string, hide: boolean) => void;
  money: FormatMoney;
}

interface PayPanelProps {
  today: Date;
  money: FormatMoney;
  paySources: PaySource[];
  /** Payers that can be added. */
  otherPayers: { key: string; name: string }[];
  /** Changes or adds a payer. */
  onChangePay: (key: string, rule: PayRule) => void;
}

interface MovedPanelProps {
  /** Transfer payees that can be left out of income and spending. */
  payees: TransferPayee[];
  /** Keys of the payees left out. */
  movedPayees: string[];
  onMovedPayeesChange: (keys: string[]) => void;
}

/** The connection, the theme and choices that change how every page reads the transactions. */
export default function Settings({
  connection,
  about,
  onOpenSetup,
  accounts,
  hiddenAccounts,
  onHideAccount,
  onChangeTheme,
  amountsHidden,
  onToggleAmounts,
  today,
  money,
  paySources,
  otherPayers,
  onChangePay,
  recurringRules,
  onChangeRecurring,
  recurringCategories,
  categoryOptions,
  onRecurringCategoriesChange,
  onOpenTransactions,
  payees,
  movedPayees,
  onMovedPayeesChange,
  customCategories,
  categoryNames,
  onRenameCategories,
  yearPanel,
  budgetsPanel,
  assistants,
}: AccountsPanelProps &
  AmountsProps &
  PayPanelProps &
  MovedPanelProps & {
    connection: ReactNode;
    about: ReactNode;
    /** Opens the guided setup at these choices. Left out when there is nothing imported to choose from. */
    onOpenSetup?: () => void;
    onChangeTheme: ComponentProps<typeof ThemePanel>['onChange'];
    recurringRules: RecurringRules;
    /** Null removes the choice, so the payment is found automatically or not at all. */
    onChangeRecurring: (key: string, rule: RecurringRule | null) => void;
    /** Categories where repeated payments can change in price, as imported. */
    recurringCategories: string[];
    categoryOptions: { key: string; name: string }[];
    onRecurringCategoriesChange: (keys: string[]) => void;
    onOpenTransactions: (filters: Partial<LedgerState>) => void;
    customCategories: CustomCategory[];
    categoryNames: CategoryNames;
    onRenameCategories: (edited: CategoryNames) => void;
    yearPanel: ReactNode;
    budgetsPanel: ReactNode;
    /** Left out of the demo, which has no address for them. */
    assistants: ReactNode;
  }) {
  const rules = Object.entries(recurringRules).sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const chosenCategories = categoryOptions.filter(({ key }) => recurringCategories.includes(key));

  return (
    <div className="max-w-4xl space-y-4">
      {connection}
      <p className="pt-2 text-muted-foreground">
        {import.meta.env.MODE === 'demo'
          ? 'The choices below apply to every account. The demo keeps them in this browser only.'
          : 'The choices below apply to every account and are the same for everyone who signs in, on every device. They do not change anything in Monzo.'}
        {onOpenSetup && (
          <>
            {' '}
            <Button type="button" variant="link" size="xs" className="px-0 text-sm" onClick={onOpenSetup}>
              Go through them step by step
            </Button>
          </>
        )}
      </p>

      <AccountsPanel accounts={accounts} hiddenAccounts={hiddenAccounts} onHideAccount={onHideAccount} money={money} />

      <ThemePanel onChange={onChangeTheme} />

      <Panel title="Monetary values">
        <div className={rowClass}>
          <p className="min-w-40 flex-1 text-muted-foreground">
            {amountsHidden ? 'Amounts are hidden' : 'Amounts are shown'} on every page. This is chosen on each device.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`${amountsHidden ? 'Show' : 'Hide'} monetary values`}
            onClick={onToggleAmounts}
          >
            {amountsHidden ? 'Show' : 'Hide'}
          </Button>
        </div>
      </Panel>

      <PayPanel
        today={today}
        money={money}
        paySources={paySources}
        otherPayers={otherPayers}
        onChangePay={onChangePay}
      />

      {yearPanel}

      {budgetsPanel}

      <Panel title="Recurring payments">
        <p className="text-muted-foreground">
          Payments that repeat are found automatically. To add, change or leave one out, choose any payment in{' '}
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0 text-sm"
            onClick={() => onOpenTransactions({})}
          >
            Transactions
          </Button>
          . Your choices are listed below.
        </p>
        <div className={rowClass}>
          <span className="min-w-40 flex-1">
            <span className="block font-medium">Categories</span>
            <span className="block text-muted-foreground">
              Payments that repeat in these categories count even when the amount changes. In others, they count when
              Monzo marks them as recurring or the price stays the same every month.
            </span>
          </span>
          <DashboardSelect
            multiple
            aria-label="Categories for recurring payments"
            size="sm"
            items={categoryOptions.map(({ key, name }) => ({ value: key, label: name }))}
            value={recurringCategories}
            onValueChange={onRecurringCategoriesChange}
            className="max-w-60 min-w-0"
            renderValue={() =>
              chosenCategories.length > 2
                ? `${chosenCategories.length} categories`
                : chosenCategories.map(({ name }) => name).join(', ') || 'None'
            }
          />
        </div>
        <ul className="divide-y divide-border">
          {rules.map(([key, rule]) => (
            <li key={key} className={rowClass}>
              <span className="min-w-40 flex-1">
                <span className="block font-medium wrap-break-word">{rule.name}</span>
                <span className="block text-muted-foreground">
                  {rule.amountPence === null
                    ? 'Every payment'
                    : `Only payments of ${money(Math.abs(rule.amountPence) / 100)}`}
                </span>
              </span>
              <DashboardSelect
                aria-label={`How often ${rule.name} repeats`}
                size="sm"
                items={[...frequencyItems, { value: 'never', label: 'Not recurring' }]}
                value={rule.frequency}
                onValueChange={value => {
                  if (value === 'never' || isFrequency(value)) onChangeRecurring(key, { ...rule, frequency: value });
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Reset ${rule.name} to automatic`}
                onClick={() => onChangeRecurring(key, null)}
              >
                Reset
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <MovedPanel payees={payees} movedPayees={movedPayees} onMovedPayeesChange={onMovedPayeesChange} />

      <CustomCategories
        categories={customCategories}
        names={categoryNames}
        onRename={onRenameCategories}
        onOpen={category => onOpenTransactions({ category, period: 'all' })}
      />

      {assistants && <Panel title="Advanced">{assistants}</Panel>}

      {about}
    </div>
  );
}

export function AccountsPanel({ accounts, hiddenAccounts, onHideAccount, money }: AccountsPanelProps) {
  if (accounts.length < 2) return null;
  return (
    <Panel title="Accounts">
      <p className="text-muted-foreground">
        Exclude an account to leave it out of every page, including totals, budgets and estimates. Transfers to and from
        it then count as money out and in. Nothing is deleted, so you can include it again at any time.
      </p>
      <ul className="divide-y divide-border">
        {accounts.map(({ id, label, balance }) => {
          const hidden = hiddenAccounts.has(id);
          return (
            <li key={id} className={rowClass}>
              <span className="min-w-40 flex-1">
                <span className="block font-medium">{label}</span>
                <span className="block text-muted-foreground">
                  {[hidden && 'Excluded', balance && money(balance.totalPence / 100)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`${hidden ? 'Include' : 'Exclude'} ${label}`}
                // One account always stays in view.
                disabled={!hidden && hiddenAccounts.size === accounts.length - 1}
                onClick={() => onHideAccount(id, !hidden)}
              >
                {hidden ? 'Include' : 'Exclude'}
              </Button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function PayPanel({ today, money, paySources, otherPayers, onChangePay }: PayPanelProps) {
  return (
    <Panel
      id="pay"
      title="Pay"
      action={
        otherPayers.length > 0 && (
          <SearchPicker
            label="Add a payer"
            placeholder="Search payers"
            options={otherPayers}
            onChange={([key]) => {
              const payer = otherPayers.find(option => option.key === key);
              if (payer) onChangePay(key, { name: payer.name, frequency: 'auto', countsTowards: 'arrival' });
            }}
          >
            Add a payer
          </SearchPicker>
        )
      }
    >
      <p className="text-muted-foreground">
        Add everyone who pays you regularly, such as an employer or a pension. Each one has its own schedule.
      </p>
      {paySources.length === 0 && <p className="pt-3">No regular pay found yet.</p>}
      <ul className="divide-y divide-border">
        {paySources.map(source => (
          <PaySourceRow
            key={source.key}
            source={source}
            today={today}
            money={money}
            onChange={changes => onChangePay(source.key, { ...source.rule, ...changes })}
          />
        ))}
      </ul>
    </Panel>
  );
}

export function MovedPanel({ payees, movedPayees, onMovedPayeesChange }: MovedPanelProps) {
  if (payees.length === 0) return null;
  const moved = payees.filter(({ key }) => movedPayees.includes(key));
  return (
    <Panel
      id="moved"
      title="Saved or moved"
      action={
        <SearchPicker
          label="Choose payees counted as saved or moved"
          placeholder="Search payees"
          options={payees}
          chosen={movedPayees}
          onChange={onMovedPayeesChange}
        >
          Choose payees
        </SearchPicker>
      }
    >
      <p className="text-muted-foreground">
        Choose the payees that are your own savings or accounts. Transfers to and from them do not count as spending or
        income in any month.
      </p>
      {moved.length === 0 ? (
        <p className="pt-3">No payees chosen.</p>
      ) : (
        <ul aria-label="Payees counted as saved or moved" className="flex flex-wrap gap-2 pt-3">
          {moved.map(({ key, name }) => (
            <li key={key} className="flex max-w-full items-center rounded-md border border-border bg-muted">
              <span className="min-w-0 py-1 pl-2.5 wrap-break-word">{name}</span>
              <button
                type="button"
                aria-label={`Stop counting ${name} as saved or moved`}
                onClick={() => onMovedPayeesChange(movedPayees.filter(other => other !== key))}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function PaySourceRow({
  source,
  today,
  money,
  onChange,
}: {
  source: PaySource;
  today: Date;
  money: FormatMoney;
  onChange: (changes: Partial<PayRule>) => void;
}) {
  const { name, rule, frequency, amount, last, next } = source;
  const monthly = frequency === 'Monthly';
  return (
    <li className={rowClass}>
      <span className="min-w-52 flex-1">
        <span className="block font-medium wrap-break-word">{name}</span>
        <span className="block text-muted-foreground">
          Usually {money(amount)}, last on {formatDay(last)}.{' '}
          {next < addDays(today, -14) ? 'It seems to have stopped.' : `Next expected around ${formatDay(next)}.`}
        </span>
      </span>
      <DashboardSelect
        aria-label={`How often ${name} pays`}
        size="sm"
        items={[
          {
            value: 'auto',
            label: rule.frequency === 'auto' ? `Automatic (${frequency.toLowerCase()})` : 'Automatic',
          },
          ...frequencyItems,
        ]}
        value={rule.frequency}
        onValueChange={value => {
          if (value === 'auto' || isFrequency(value)) onChange({ frequency: value });
        }}
      />
      {monthly && (
        <DashboardSelect
          aria-label={`Month that pay from ${name} counts towards`}
          size="sm"
          items={[
            { value: 'arrival', label: 'Counts in the month it arrives' },
            { value: 'next', label: `After the ${lateInMonth}th, counts in the next month` },
          ]}
          value={rule.countsTowards}
          onValueChange={value => onChange({ countsTowards: value === 'next' ? 'next' : 'arrival' })}
        />
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`Remove ${name} from pay`}
        onClick={() => onChange({ frequency: 'never' })}
      >
        Remove
      </Button>
    </li>
  );
}
