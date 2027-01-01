import { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Repeat, Search, X } from 'lucide-react';
import DashboardSelect from '@/components/DashboardSelect';
import PeriodPicker from '@/components/PeriodPicker';
import TransactionIcon from '@/components/TransactionIcon';
import TransactionDialog, { type TransactionOptions } from '@/components/TransactionDialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { budgetTransactions, fullName, inAccounts, type Budget } from '../budgets.ts';
import {
  filterLedger,
  parseDateParts,
  type DashboardTransaction,
  type LedgerState,
  type SortField,
} from '../dashboard-data.ts';
import { customPeriod, defaultPeriod, filterByPeriod, monthRange } from '../period.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { widgetTitle, widgetTransactions, type Widgets, type WidgetSource } from '../widgets.ts';

const pageSize = 15;

/** Includes the chosen value, which an old link can set to one that no longer appears. */
function filterOptions(values: string[], chosen: string, allLabel: string) {
  const names = [...new Set(chosen === 'All' ? values : [...values, chosen])].filter(Boolean).sort();
  return [{ value: 'All', label: allLabel }, ...names.map(name => ({ value: name, label: name }))];
}

export default function Transactions({
  transactions,
  options,
  budgets,
  widgets,
  widgetSource,
  combined,
  ledger,
  onChange,
  today,
  yearStart,
  money,
  amountsHidden,
}: {
  /** The whole history of the accounts in view, newest first. */
  transactions: DashboardTransaction[];
  options: TransactionOptions;
  budgets: Budget[];
  /** Those that the user made. */
  widgets: Widgets;
  widgetSource: WidgetSource;
  /** Whether transfers between accounts cancel out, which for a budget does not depend on the accounts in view. */
  combined: boolean;
  ledger: LedgerState;
  /** Applies the changes and returns to the first page unless they set one. */
  onChange: (changes: Partial<LedgerState>) => void;
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const [openRow, setOpenRow] = useState<DashboardTransaction | null>(null);
  const { accounts, subscriptions } = options;
  const recurringIds = useMemo(
    () => new Set(subscriptions.flatMap(sub => sub.items.map(item => item.id))),
    [subscriptions],
  );
  const showAccounts = accounts.length > 1;
  const budget = ledger.budget === null ? null : budgets.find(({ key }) => key === ledger.budget);
  const widget = ledger.widget !== null && Object.hasOwn(widgets, ledger.widget) ? widgets[ledger.widget] : null;
  const ledgerMonth = ledger.month && parseDateParts(`${ledger.month}-01`);
  const monthPeriod =
    ledgerMonth && customPeriod(`${ledger.month}-01`, monthRange(ledgerMonth.getFullYear(), ledgerMonth.getMonth()).to);
  const { periodTransactions, leftOut } = useMemo(() => {
    if (widget) {
      const counted = widgetTransactions(widget, widgetSource, monthPeriod || ledger.period);
      return { periodTransactions: counted, leftOut: [] };
    }
    const inPeriod = ledger.month
      ? transactions.filter(row => row.ymKey === ledger.month)
      : filterByPeriod(transactions, ledger.period, today, yearStart);
    if (!budget) return { periodTransactions: inPeriod, leftOut: [] };
    const inBudget = budgetTransactions(inAccounts(inPeriod, budget.accounts), budget.covers, combined);
    return {
      periodTransactions: inBudget.filter(({ id }) => !budget.leftOut.has(id)),
      leftOut: inBudget.filter(({ id }) => budget.leftOut.has(id)),
    };
  }, [
    transactions,
    ledger.month,
    ledger.period,
    today,
    yearStart,
    budget,
    combined,
    widget,
    widgetSource,
    monthPeriod,
  ]);
  const categoryOptions = useMemo(
    () =>
      filterOptions(
        transactions.flatMap(row => [row.category, ...Object.keys(row.split ?? {})]),
        ledger.category,
        'All categories',
      ),
    [transactions, ledger.category],
  );
  const typeOptions = useMemo(
    () =>
      filterOptions(
        transactions.map(row => row.type),
        ledger.type,
        'All types',
      ),
    [transactions, ledger.type],
  );
  const historyIds = useMemo(() => {
    if (ledger.subscription === null) return null;
    return new Set(subscriptions.find(sub => sub.key === ledger.subscription)?.items.map(item => item.id));
  }, [ledger.subscription, subscriptions]);
  const rows = useMemo(
    () => filterLedger(periodTransactions, ledger, historyIds),
    [periodTransactions, ledger, historyIds],
  );
  const net = rows.reduce((sum, row) => sum + row.amountPence, 0) / 100;
  // The period is ordered by date.
  const multipleYears = periodTransactions[0]?.dateStr.slice(0, 4) !== periodTransactions.at(-1)?.dateStr.slice(0, 4);
  const scope =
    ledger.subscription !== null &&
    (subscriptions.find(sub => sub.key === ledger.subscription)?.name ?? 'a payment that is no longer recurring');

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  // A sync can leave fewer pages than the one selected.
  const page = ledger.page > totalPages ? 1 : ledger.page;
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <Card className="@container gap-0 py-0">
      <TransactionDialog
        {...options}
        // Updating a transaction replaces its row, so the dialog shows the latest one.
        row={openRow && (transactions.find(row => row.id === openRow.id) ?? openRow)}
        onClose={() => setOpenRow(null)}
        money={money}
        amountsHidden={amountsHidden}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 pb-2 sm:px-5">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-60 grow sm:max-w-sm">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="text"
              placeholder="Search merchant, note or ID"
              value={ledger.search}
              aria-label="Search transactions"
              onChange={event => onChange({ search: event.target.value })}
              className="px-9"
            />
            {ledger.search && (
              <Button
                aria-label="Clear search"
                onClick={() => onChange({ search: '' })}
                variant="ghost"
                size="icon-xs"
                className="absolute top-1/2 right-1.5 -translate-y-1/2"
              >
                <X />
              </Button>
            )}
          </div>

          <PeriodPicker
            value={monthPeriod || ledger.period}
            today={today}
            yearStart={yearStart}
            onChange={period => onChange({ period, month: null })}
          />
          <DashboardSelect
            aria-label="Transaction category"
            value={ledger.category}
            onValueChange={category => onChange({ category })}
            className="max-w-full min-w-0"
            items={categoryOptions}
          />
          <DashboardSelect
            aria-label="Transaction type"
            value={ledger.type}
            onValueChange={type => onChange({ type })}
            className="max-w-full min-w-0"
            items={typeOptions}
          />
        </div>

        <p role="status" className="text-muted-foreground">
          {rows.length.toLocaleString('en-GB')} {rows.length === 1 ? 'transaction' : 'transactions'}, net{' '}
          {money(net, true)}
        </p>
      </div>

      {scope && (
        <p className="flex items-center gap-3 px-4 pb-1 sm:px-5">
          <span>
            Only <strong className="font-medium">{scope}</strong>
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0 text-sm"
            onClick={() => onChange({ subscription: null, period: defaultPeriod })}
          >
            Show all
          </Button>
        </p>
      )}

      {budget && (
        <p className="flex items-center gap-3 px-4 pb-1 sm:px-5">
          <span>
            Only what counts towards <strong className="font-medium">{fullName(budget)}</strong>
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0 text-sm"
            onClick={() => onChange({ budget: null })}
          >
            Show all
          </Button>
        </p>
      )}
      {widget && (
        <p className="flex items-center gap-3 px-4 pb-1 sm:px-5">
          <span>
            Only what counts in{' '}
            <strong className="font-medium">{widgetTitle(widget, widgetSource.categoryNames)}</strong>
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0 text-sm"
            onClick={() => onChange({ widget: null })}
          >
            Show all
          </Button>
        </p>
      )}
      {leftOut.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 px-4 pb-1 text-muted-foreground sm:px-5">
          <span>Left out:</span>
          {leftOut.map(row => (
            <Button
              key={row.id}
              type="button"
              variant="link"
              size="xs"
              className="px-0 text-sm"
              onClick={() => setOpenRow(row)}
            >
              {row.name}, {money(Math.abs(row.amount))} on {formatDay(row.date)}
            </Button>
          ))}
        </div>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <SortHeader field="date" label="Date" ledger={ledger} onChange={onChange} />
            <SortHeader field="name" label="Merchant" ledger={ledger} onChange={onChange} />
            <SortHeader
              field="category"
              label="Category"
              className="max-md:hidden"
              ledger={ledger}
              onChange={onChange}
            />
            {showAccounts && <TableHead className="max-md:hidden">Account</TableHead>}
            <TableHead className="hidden @4xl:table-cell">Type</TableHead>
            <SortHeader field="amount" label="Amount" className="text-right" ledger={ledger} onChange={onChange} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                No transactions match these filters.
              </TableCell>
            </TableRow>
          )}
          {pageRows.map(row => {
            const account = showAccounts && accounts.find(({ id }) => id === row.accountId)?.label;
            return (
              // The button makes the row's action available to keyboards and screen readers.
              <TableRow key={row.id} className="group cursor-pointer" onClick={() => setOpenRow(row)}>
                <TableCell className="text-muted-foreground">
                  {formatDay(row.date, multipleYears)}
                  {row.timeStr && <span className="pl-2 text-xs max-xl:hidden">{row.timeStr.slice(0, 5)}</span>}
                </TableCell>
                <TableCell className="max-md:w-full max-md:max-w-0 md:max-w-64 @4xl:max-w-80">
                  <div className="flex items-center gap-3">
                    <TransactionIcon row={row} accounts={accounts} />
                    <div className="min-w-0 flex-1 truncate">
                      <button
                        type="button"
                        title="Show details and recurring options"
                        className="max-w-full cursor-pointer truncate align-bottom font-medium underline-offset-4 group-hover:underline"
                      >
                        {row.name}
                      </button>
                      {recurringIds.has(row.id) && (
                        <Repeat aria-label="Recurring" className="ml-1.5 inline size-3.5 text-muted-foreground" />
                      )}
                      {!amountsHidden && row.notes && <span className="pl-2 text-muted-foreground">{row.notes}</span>}
                      <span className="block truncate text-xs text-muted-foreground md:hidden">
                        {account ? `${row.category}, ${account}` : row.category}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">{row.category}</TableCell>
                {showAccounts && <TableCell className="text-muted-foreground max-md:hidden">{account}</TableCell>}
                <TableCell className="hidden text-muted-foreground @4xl:table-cell">{row.type}</TableCell>
                <TableCell
                  className={`text-right font-medium ${!amountsHidden && row.amount > 0 ? 'text-positive' : ''}`}
                >
                  {money(row.amount, true)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-muted-foreground sm:px-5">
          <div>
            Page {page} of {totalPages}
          </div>
          <div className="flex items-center gap-1">
            <Button
              onClick={() => onChange({ page: page - 1 })}
              aria-label="Previous page"
              disabled={page === 1}
              variant="outline"
              size="icon-sm"
            >
              <ChevronLeft />
            </Button>
            <Button
              onClick={() => onChange({ page: page + 1 })}
              aria-label="Next page"
              disabled={page === totalPages}
              variant="outline"
              size="icon-sm"
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function SortHeader({
  field,
  label,
  className = '',
  ledger,
  onChange,
}: {
  field: SortField;
  label: string;
  className?: string;
  ledger: LedgerState;
  onChange: (changes: Partial<LedgerState>) => void;
}) {
  const active = ledger.sortField === field;
  // Dates start with the newest. Other columns start in ascending order.
  const nextAsc = active ? !ledger.sortAsc : field !== 'date';
  const Direction = ledger.sortAsc ? ChevronUp : ChevronDown;
  return (
    <TableHead
      scope="col"
      className={className}
      aria-sort={active ? (ledger.sortAsc ? 'ascending' : 'descending') : 'none'}
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="-mx-2 px-2 text-xs font-normal"
        onClick={() => onChange({ sortField: field, sortAsc: nextAsc })}
      >
        {label}
        {active && <Direction />}
      </Button>
    </TableHead>
  );
}
