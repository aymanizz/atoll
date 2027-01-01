import { useId, useState, type FormEvent } from 'react';
import CustomWidget from '@/components/CustomWidget';
import DashboardSelect from '@/components/DashboardSelect';
import Field from '@/components/Field';
import SearchPicker from '@/components/SearchPicker';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  canNarrow,
  isWidgetRule,
  maxDescription,
  maxName,
  widgetForms,
  widgetMeasures,
  type WidgetForm as Form,
  type WidgetMeasure,
  type WidgetRule,
} from '../../shared/settings.ts';
import { describeAccounts, describeCategories } from '../budgets.ts';
import type { FormatMoney } from '../format.ts';
import { presets } from '../period.ts';
import { categoryName } from '../readable-transactions.ts';
import { measureNames, newWidget, widgetTitle, type WidgetSource } from '../widgets.ts';

const coverage = [
  { value: 'only', label: 'Only these' },
  { value: 'except', label: 'Everything except' },
] as const;

const formNames: Record<Form, string> = {
  figure: 'A figure',
  chart: 'A chart over time',
  categories: 'A list by category',
  merchants: 'A list by merchant',
  latest: 'The latest transactions',
};

/** Where a widget can go. */
export const frames = [
  { value: 'card', label: 'In a card' },
  { value: 'plain', label: 'On the page' },
] as const;

const comparisons = [
  { value: 'none', label: 'Nothing' },
  { value: 'last-year', label: 'Same dates last year' },
  { value: 'before', label: 'Period before' },
];

export interface WidgetFormProps {
  source: WidgetSource;
  /** Categories that can be chosen, as imported. */
  categoryOptions: { key: string; name: string }[];
  /** Names of merchants that can be chosen. */
  merchantOptions: string[];
  money: FormatMoney;
  amountsHidden: boolean;
}

/** Makes a widget, or changes one. */
export default function WidgetForm({
  rule: initial,
  isNew,
  onSave,
  onClose,
  source,
  categoryOptions,
  merchantOptions,
  money,
  amountsHidden,
}: WidgetFormProps & {
  /** What to start from. Null for the usual start. */
  rule: WidgetRule | null;
  isNew: boolean;
  onSave: (rule: WidgetRule) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [rule, setRule] = useState(initial ?? newWidget);
  const change = (changes: Partial<WidgetRule>) => setRule(previous => ({ ...previous, ...changes }));
  const { accounts, categoryNames } = source;
  const narrows = canNarrow(rule.measure);
  const forms = widgetForms[rule.measure];
  const complete: WidgetRule = { ...rule, name: rule.name.trim(), description: rule.description?.trim() || undefined };
  const valid = isWidgetRule(complete);

  // One without recent payments may be missing from the options.
  const missing = rule.categories.filter(key => !categoryOptions.some(option => option.key === key));
  const categoryItems = [...categoryOptions, ...missing.map(key => ({ key, name: categoryName(key, categoryNames) }))];
  const merchants = rule.merchants ?? [];
  const merchantItems = [...new Set([...merchants, ...merchantOptions])].map(name => ({ key: name, name }));

  function changeMeasure(measure: WidgetMeasure) {
    const show = widgetForms[measure].includes(rule.show) ? rule.show : 'figure';
    const everything: Partial<WidgetRule> = { covers: 'except', categories: [], merchants: undefined };
    change({ measure, show, ...(!canNarrow(measure) && everything) });
  }

  function changeAccounts(chosen: string[]) {
    // Accounts that are excluded now stay chosen for when they are included again.
    const excluded = (rule.accounts ?? []).filter(other => !accounts.some(account => account.id === other));
    const next = [...excluded, ...chosen];
    change({ accounts: next.length > 0 ? next : undefined });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    onSave(complete);
    onClose();
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="top-4 max-h-[calc(100dvh-2rem)] translate-y-0 gap-4 overflow-y-auto sm:top-[6dvh] sm:max-h-[88dvh] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isNew ? 'New widget' : 'Edit widget'}</DialogTitle>
          <DialogDescription>
            {isNew ? 'Choose what it counts and how to show it.' : 'Changes apply on every page that has it.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Measure">
            <DashboardSelect
              aria-label="Measure"
              size="sm"
              items={widgetMeasures.map(value => ({
                value,
                label: value === 'count' ? 'Number of payments' : measureNames[value],
              }))}
              value={rule.measure}
              onValueChange={value => changeMeasure(value as WidgetMeasure)}
            />
          </Field>
          {narrows && (
            <>
              <Field label="Categories">
                <ToggleGroup
                  label="Which categories count"
                  options={[...coverage]}
                  value={rule.covers}
                  onChange={covers => change({ covers })}
                />
                <DashboardSelect
                  multiple
                  aria-label={rule.covers === 'only' ? 'Categories to count' : 'Categories to leave out'}
                  size="sm"
                  items={categoryItems.map(({ key, name }) => ({ value: key, label: name }))}
                  value={rule.categories}
                  onValueChange={categories => change({ categories })}
                  className="max-w-full min-w-0"
                  renderValue={() => {
                    if (rule.categories.length > 0) {
                      const names = rule.categories.map(key => categoryName(key, categoryNames));
                      return describeCategories({ covers: 'only', names });
                    }
                    return rule.covers === 'only' ? 'Choose categories' : 'Nothing left out';
                  }}
                />
              </Field>
              <Field label="Merchants">
                <SearchPicker
                  label="Merchants to count"
                  placeholder="Search merchants"
                  options={merchantItems}
                  chosen={merchants}
                  onChange={next => change({ merchants: next.length > 0 ? next : undefined })}
                >
                  <span className="max-w-64 truncate">
                    {merchants.length > 0 ? describeCategories({ covers: 'only', names: merchants }) : 'Every merchant'}
                  </span>
                </SearchPicker>
              </Field>
            </>
          )}
          {(accounts.length > 1 || rule.accounts) && (
            <Field label="Accounts">
              <DashboardSelect
                multiple
                aria-label="Accounts to count"
                size="sm"
                items={accounts.map(({ id: value, label }) => ({ value, label }))}
                value={accounts.map(account => account.id).filter(value => rule.accounts?.includes(value))}
                onValueChange={changeAccounts}
                className="max-w-full min-w-0"
                renderValue={() => (rule.accounts ? describeAccounts(rule.accounts, accounts) : 'Those in view')}
              />
            </Field>
          )}
          <Field label="Period">
            <DashboardSelect
              aria-label="Period"
              size="sm"
              items={[...presets]}
              value={rule.period}
              onValueChange={value => {
                const period = presets.find(preset => preset.value === value)!.value;
                change({ period, ...(period === 'all' && { compareWith: undefined }) });
              }}
            />
          </Field>
          <Field label="Show as">
            <DashboardSelect
              aria-label="Show as"
              size="sm"
              items={forms.map(value => ({
                value,
                label: value === 'merchants' && rule.measure === 'income' ? 'A list by payer' : formNames[value],
              }))}
              value={rule.show}
              onValueChange={value => {
                const show = forms.find(form => form === value)!;
                change({ show, ...(show !== 'figure' && { compareWith: undefined }) });
              }}
            />
          </Field>
          {rule.show === 'figure' && rule.period !== 'all' && (
            <Field label="Compare with">
              <DashboardSelect
                aria-label="Compare with"
                size="sm"
                items={comparisons}
                value={rule.compareWith ?? 'none'}
                onValueChange={value =>
                  change({ compareWith: value === 'last-year' || value === 'before' ? value : undefined })
                }
              />
            </Field>
          )}
          <Field label="Placed">
            <ToggleGroup
              label="Placed"
              options={[...frames]}
              value={rule.plain ? 'plain' : 'card'}
              onChange={frame => change({ plain: frame === 'plain' ? true : undefined })}
            />
          </Field>
          <label htmlFor={`${id}-name`} className="block space-y-1">
            <span className="block text-muted-foreground">Name, optional</span>
            <Input
              id={`${id}-name`}
              value={rule.name}
              maxLength={maxName}
              placeholder={valid ? widgetTitle({ ...rule, name: '' }, categoryNames) : ''}
              onChange={event => change({ name: event.target.value })}
            />
          </label>
          <label htmlFor={`${id}-description`} className="block space-y-1">
            <span className="block text-muted-foreground">Description, optional</span>
            <Textarea
              id={`${id}-description`}
              value={rule.description ?? ''}
              maxLength={maxDescription}
              onChange={event => change({ description: event.target.value })}
            />
          </label>
          <section aria-label="Preview" className="@container">
            {valid ? (
              <CustomWidget rule={complete} source={source} money={money} amountsHidden={amountsHidden} />
            ) : (
              <p className="rounded-xl border border-dashed border-input p-4 text-muted-foreground">
                Choose at least one category.
              </p>
            )}
          </section>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!valid}>
              {isNew ? 'Add widget' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
