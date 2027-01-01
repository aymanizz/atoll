import { useId, useState, type FormEvent, type ReactNode } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import Panel from '@/components/Panel';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  categorySet,
  describeAccounts,
  describeCategories,
  fullName,
  type BudgetPeriod,
  type Budgets,
} from '../budgets.ts';
import { amountText, readAmount, type FormatMoney } from '../format.ts';
import type { CategorySet } from '../period-comparison.ts';
import { categoryName, type CategoryNames } from '../readable-transactions.ts';
import type { BudgetRule } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';

const coverage = [
  { value: 'only', label: 'Only these' },
  { value: 'except', label: 'Everything except' },
] as const;

const periods = [
  { value: 'month', label: 'Each month' },
  { value: 'year', label: 'Each year' },
] as const;

interface Draft extends BudgetRule {
  /** Null until it is saved. */
  key: string | null;
}

interface Shared {
  budgets: Budgets;
  /** Those in use. */
  accounts: Account[];
  /** Categories that can have one, as imported. */
  budgetOptions: { key: string; name: string }[];
  categoryNames: CategoryNames;
  /** The usual pounds spent on these categories from these accounts, or from all, in a month or year. */
  usualFor: (categories: CategorySet, period: BudgetPeriod, accounts: string[] | null) => number | null;
  /** The first date of this month, or of this year. */
  startOf: (period: BudgetPeriod) => string;
  onChange: (budgets: Budgets) => void;
  money: FormatMoney;
  amountsHidden: boolean;
}

/** Sets how much to spend each month or year on one category, several, or everything except some. */
export default function BudgetsPanel({ children, ...props }: Shared & { children: ReactNode }) {
  const { budgets, accounts, categoryNames, usualFor, onChange, money } = props;
  const [editing, setEditing] = useState<Draft | null>(null);
  const drafts = Object.entries(budgets)
    .map(([key, rule]) => {
      const draft = { key, ...rule };
      const set = categorySet(draft, categoryNames);
      return { draft, set, title: draft.name || describeCategories(set) };
    })
    .sort((a, b) => a.title.localeCompare(b.title));

  const remove = (key: string) => {
    const { [key]: _, ...others } = budgets;
    onChange(others);
  };

  const form = editing && <BudgetForm key={editing.key} {...props} draft={editing} onClose={() => setEditing(null)} />;

  return (
    <Panel id="budgets" title="Budgets and savings">
      {children}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
        <div className="min-w-60 flex-1">
          <p className="font-medium">Budgets</p>
          <p className="text-muted-foreground">
            Choose how much to spend each calendar month, or each year, on one category, several together, or everything
            except some. The Overview shows what is left. To leave out one transaction, choose it in Transactions.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={editing?.key === null}
          onClick={() => setEditing({ key: null, name: '', amountPence: 0, covers: 'only', categories: [] })}
        >
          Add a budget
        </Button>
      </div>
      {editing?.key === null && form}
      <ul className="divide-y divide-border border-t border-border empty:hidden">
        {drafts.map(({ draft, set, title }) => {
          if (editing?.key === draft.key) return <li key={draft.key}>{form}</li>;
          const period = draft.period ?? 'month';
          const usual = usualFor(set, period, draft.accounts ?? null);
          const leftOut = draft.leftOut?.length ?? 0;
          const accountNames = draft.accounts ? describeAccounts(draft.accounts, accounts) : null;
          const fullTitle = fullName({ name: title, accountNames });
          return (
            <li key={draft.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
              <span className="min-w-40 flex-1">
                <span className="block wrap-break-word">
                  <span className="font-medium">{title}</span>
                  {(accountNames || accounts.length > 1) && (
                    <span className="text-muted-foreground"> · {accountNames ?? 'All accounts'}</span>
                  )}
                </span>
                {draft.name && <span className="block text-muted-foreground">{describeCategories(set)}</span>}
                <span className="block text-muted-foreground">
                  {period === 'year' ? 'Each year' : 'Each month'}
                  {usual !== null && `, usually ${money(usual)}`}
                  {draft.carry && ', carries over'}
                  {leftOut > 0 && `, ${leftOut} ${leftOut === 1 ? 'transaction' : 'transactions'} left out`}
                </span>
              </span>
              <span>{money(draft.amountPence / 100)}</span>
              <span className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Edit the budget for ${fullTitle}`}
                  onClick={() => setEditing(draft)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove the budget for ${fullTitle}`}
                  onClick={() => remove(draft.key)}
                >
                  Remove
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function BudgetForm({
  draft,
  budgets,
  accounts,
  budgetOptions,
  categoryNames,
  usualFor,
  startOf,
  onChange,
  onClose,
  money,
  amountsHidden,
}: Shared & { draft: Draft; onClose: () => void }) {
  const id = useId();
  const [period, setPeriod] = useState<BudgetPeriod>(draft.period ?? 'month');
  const [covers, setCovers] = useState(draft.covers);
  const [categories, setCategories] = useState(draft.categories);
  // Empty for every account.
  const [chosenAccounts, setChosenAccounts] = useState(draft.accounts ?? []);
  const [name, setName] = useState(draft.name);
  const [carries, setCarries] = useState(draft.carry !== undefined);
  // Follows the usual amount until one is typed.
  const [typed, setTyped] = useState(draft.key === null ? null : amountText(draft.amountPence));

  const set = categorySet({ covers, categories }, categoryNames);
  const chosen = covers === 'except' || categories.length > 0;
  const usual = chosen ? usualFor(set, period, chosenAccounts.length > 0 ? chosenAccounts : null) : null;
  // Rounded up to £5, or £50 for a year.
  const step = period === 'year' ? 50 : 5;
  const suggested = usual && usual > 0 ? Math.ceil(usual / step) * step * 100 : step * 2000;
  const amount = typed ?? (chosen ? amountText(suggested) : '');
  const pence = readAmount(amount);
  // A category without recent payments may be missing from the options.
  const missing = categories.filter(key => !budgetOptions.some(option => option.key === key));
  const items = [...budgetOptions, ...missing.map(key => ({ key, name: categoryName(key, categoryNames) }))];

  function chooseAccounts(next: string[]) {
    // Choosing all of them is the same as leaving it open, which also covers any added later.
    const every = next.length === 0 || next.length === accounts.length;
    const hidden = chosenAccounts.filter(id => !accounts.some(account => account.id === id));
    setChosenAccounts(every ? [] : [...hidden, ...next]);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen || !pence) return;
    const key = draft.key ?? crypto.randomUUID();
    const rulePeriod = period === 'year' ? period : undefined;
    onChange({
      ...budgets,
      [key]: {
        name: name.trim(),
        amountPence: pence,
        covers,
        categories,
        ...(chosenAccounts.length > 0 && { accounts: chosenAccounts }),
        ...(period === 'year' && { period }),
        ...(draft.leftOut && { leftOut: draft.leftOut }),
        ...(carries && {
          // Months and years do not carry into each other.
          carry: draft.carry && draft.period === rulePeriod ? draft.carry : { from: startOf(period), pence: 0 },
        }),
      },
    });
    onClose();
  }

  return (
    <form onSubmit={submit} className="my-3 space-y-3 rounded-lg border border-border p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup label="How long the budget runs" options={[...periods]} value={period} onChange={setPeriod} />
        <ToggleGroup label="What the budget covers" options={[...coverage]} value={covers} onChange={setCovers} />
        <DashboardSelect
          multiple
          aria-label={covers === 'only' ? 'Categories in the budget' : 'Categories to leave out'}
          size="sm"
          items={items.map(option => ({ value: option.key, label: option.name }))}
          value={categories}
          onValueChange={setCategories}
          className="max-w-full min-w-0"
          renderValue={() =>
            categories.length === 0
              ? covers === 'only'
                ? 'Choose categories'
                : 'Nothing left out'
              : describeCategories({ covers: 'only', names: set.names })
          }
        />
        {(accounts.length > 1 || chosenAccounts.length > 0) && (
          <DashboardSelect
            multiple
            aria-label="Accounts the budget counts"
            size="sm"
            items={accounts.map(({ id: value, label }) => ({ value, label }))}
            value={accounts.map(account => account.id).filter(value => chosenAccounts.includes(value))}
            onValueChange={chooseAccounts}
            className="max-w-full min-w-0"
            renderValue={() =>
              chosenAccounts.length === 0 ? 'All accounts' : describeAccounts(chosenAccounts, accounts)
            }
          />
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-3">
        <label htmlFor={`${id}-name`} className="min-w-48 flex-1 space-y-1">
          <span className="block text-muted-foreground">Name, optional</span>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={60}
            placeholder={chosen ? describeCategories(set) : ''}
            onChange={event => setName(event.target.value)}
          />
        </label>
        {!amountsHidden && (
          <label htmlFor={`${id}-amount`} className="w-36 space-y-1">
            <span className="block text-muted-foreground">{period === 'year' ? 'Each year' : 'Each month'}, in £</span>
            <Input
              id={`${id}-amount`}
              inputMode="decimal"
              value={amount}
              maxLength={12}
              onChange={event => setTyped(event.target.value)}
              className="text-right"
            />
          </label>
        )}
      </div>
      {usual !== null && (
        <p className="text-muted-foreground">
          Usually {money(usual)} a {period}.
        </p>
      )}
      <label htmlFor={`${id}-carry`} className="flex min-h-8 cursor-pointer items-center gap-2.5">
        <Checkbox id={`${id}-carry`} checked={carries} onCheckedChange={setCarries} />
        Carry over what is not spent to the next {period}
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!chosen || !pence}>
          Save
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
