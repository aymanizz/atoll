import { useMemo } from 'react';
import DashboardSelect from '@/components/DashboardSelect';
import Panel from '@/components/Panel';
import { isFrequency, type RecurringRule } from '../../shared/settings.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { frequencyItems } from '../schedule.ts';
import type { RecurringRules, Subscription } from '../subscriptions.ts';

/** The payments found, with those left out so that they can be put back. */
export default function RecurringChoices({
  subscriptions,
  rules,
  money,
  onChange,
}: {
  subscriptions: Subscription<unknown>[];
  rules: RecurringRules;
  money: FormatMoney;
  onChange: (key: string, rule: RecurringRule) => void;
}) {
  const choices = useMemo(() => {
    const found = subscriptions.map(({ key, name, frequency, avgAmount, amountPence, lastPaid }) => ({
      key,
      detail: `Usually ${money(avgAmount)}, last on ${formatDay(lastPaid)}`,
      rule: rules[key] ?? { name, frequency, amountPence },
    }));
    const leftOut = Object.entries(rules)
      .filter(([, rule]) => rule.frequency === 'never')
      .map(([key, rule]) => ({ key, detail: 'Left out', rule }));
    return [...found, ...leftOut].sort((a, b) => a.rule.name.localeCompare(b.rule.name));
  }, [subscriptions, rules, money]);

  return (
    <Panel title="Payments found">
      <ul className="-my-2.5 divide-y divide-border">
        {choices.map(({ key, detail, rule }) => (
          <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            <span className="min-w-40 flex-1">
              <span className="block font-medium wrap-break-word">{rule.name}</span>
              <span className="block text-muted-foreground">{detail}</span>
            </span>
            <DashboardSelect
              aria-label={`How often ${rule.name} repeats`}
              size="sm"
              items={[...frequencyItems, { value: 'never', label: 'Not recurring' }]}
              value={rule.frequency}
              onValueChange={value => {
                if (value === 'never' || isFrequency(value)) onChange(key, { ...rule, frequency: value });
              }}
            />
          </li>
        ))}
      </ul>
    </Panel>
  );
}
