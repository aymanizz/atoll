import { useMemo } from 'react';
import PanelLink from '@/components/PanelLink';
import TransactionIcon from '@/components/TransactionIcon';
import TransactionList from '@/components/TransactionList';
import WidgetChart from '@/components/WidgetChart';
import WidgetFrame from '@/components/WidgetFrame';
import type { WidgetRule } from '../../shared/settings.ts';
import type { FormatMoney } from '../format.ts';
import { periodLabel } from '../period.ts';
import {
  measureNames,
  widgetAccountNames,
  widgetAccounts,
  widgetBars,
  widgetFigure,
  widgetLines,
  widgetTitle,
  widgetTransactions,
  type WidgetResult,
  type WidgetSource,
} from '../widgets.ts';

const lineCount = 6;
const latestCount = 5;

interface Shared {
  rule: WidgetRule;
  source: WidgetSource;
  money: FormatMoney;
  amountsHidden: boolean;
}

/** A widget that the user made, in a card or straight on the page. */
export default function CustomWidget({
  onOpen,
  ...props
}: Shared & {
  /** Opens the transactions it counts. Left out of a preview. */
  onOpen?: () => void;
}) {
  const { rule, source } = props;
  const title = widgetTitle(rule, source.categoryNames);
  const scope = [
    // The title says what it counts when it has no name of its own.
    rule.name ? measureNames[rule.measure] : null,
    periodLabel(rule.period, source.today, source.yearStart),
    widgetAccountNames(rule, source.accounts),
  ];
  const empty = widgetAccounts(rule, source).length === 0;
  const action = onOpen && !empty && <PanelLink onClick={onOpen}>View transactions</PanelLink>;
  return (
    <WidgetFrame
      title={title}
      action={action}
      scope={scope}
      description={rule.description}
      plain={rule.plain}
      // A figure leads, like the one for this month on the Overview.
      leads={rule.show === 'figure'}
    >
      {empty ? (
        <p className="text-muted-foreground">The accounts it counts are excluded in Settings.</p>
      ) : (
        <Contents {...props} title={title} />
      )}
    </WidgetFrame>
  );
}

function Contents({ rule, source, money, amountsHidden, title }: Shared & { title: string }) {
  const format = (value: number) => {
    if (rule.measure === 'count') return value.toLocaleString('en-GB');
    return money(value, rule.measure === 'kept');
  };
  switch (rule.show) {
    case 'figure':
      return <Figure rule={rule} source={source} format={format} />;
    case 'chart':
      return <Chart rule={rule} source={source} format={format} title={title} amountsHidden={amountsHidden} />;
    case 'latest':
      return <Latest rule={rule} source={source} money={money} amountsHidden={amountsHidden} />;
    default:
      return <Lines rule={rule} source={source} format={format} by={rule.show} />;
  }
}

type Part = Pick<Shared, 'rule' | 'source'> & { format: (value: number) => string };

function describePrevious(rule: WidgetRule, { previous, partial }: WidgetResult, format: Part['format']) {
  if (previous === null) return 'Not enough history to compare.';
  if (rule.compareWith === 'last-year') return `${format(previous)} on the same dates last year.`;
  return `${format(previous)} ${partial ? 'by this point in' : 'in'} the period before.`;
}

function Figure({ rule, source, format }: Part) {
  const result = useMemo(() => widgetFigure(rule, source), [rule, source]);
  return (
    <>
      <p className="font-heading text-3xl font-semibold tracking-tight">{format(result.total)}</p>
      {rule.compareWith && <p className="mt-1 text-muted-foreground">{describePrevious(rule, result, format)}</p>}
    </>
  );
}

function Chart({ rule, source, ...props }: Part & { title: string; amountsHidden: boolean }) {
  const bars = useMemo(() => widgetBars(rule, source), [rule, source]);
  return <WidgetChart bars={bars} measure={rule.measure} {...props} />;
}

function Latest({ rule, source, money, amountsHidden }: Shared) {
  const rows = useMemo(() => widgetTransactions(rule, source).slice(0, latestCount), [rule, source]);
  if (rows.length === 0) return <Nothing />;
  return (
    <TransactionList rows={rows} accounts={widgetAccounts(rule, source)} money={money} amountsHidden={amountsHidden} />
  );
}

function Lines({ rule, source, format, by }: Part & { by: 'categories' | 'merchants' }) {
  const lines = useMemo(() => widgetLines(rule, source, by), [rule, source, by]);
  if (lines.length === 0) return <Nothing />;
  const largest = lines[0].value;
  return (
    <>
      <ul className="space-y-2.5">
        {lines.slice(0, lineCount).map(({ name, value, latest }) => (
          <li key={name} className="flex items-center gap-3">
            {by === 'merchants' && <TransactionIcon row={latest} />}
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate">{name}</span>
                <span className="shrink-0">{format(value)}</span>
              </span>
              <span aria-hidden="true" data-slot="progress" className="mt-1 block h-1.5 rounded-sm bg-muted">
                <span
                  data-slot="progress-indicator"
                  className={`block h-full rounded-sm ${rule.measure === 'income' ? 'bg-cash-income' : 'bg-cash-spending'}`}
                  style={{ width: `${(value / largest) * 100}%` }}
                />
              </span>
            </span>
          </li>
        ))}
      </ul>
      {lines.length > lineCount && (
        <p className="pt-3 text-[13px] text-muted-foreground">and {lines.length - lineCount} more</p>
      )}
    </>
  );
}

const Nothing = () => <p className="text-muted-foreground">Nothing in this period.</p>;
