import SeriesChart from '@/components/SeriesChart';
import type { WidgetMeasure } from '../../shared/settings.ts';
import { formatAxisGBP } from '../format.ts';
import type { WidgetBar } from '../widgets.ts';

const colors: Record<WidgetMeasure, string> = {
  spending: 'var(--cash-spending)',
  count: 'var(--cash-spending)',
  income: 'var(--cash-income)',
  kept: 'var(--cash-income)',
};

/** A bar for each week or month of a widget's period. */
export default function WidgetChart({
  bars,
  measure,
  format,
  title,
  amountsHidden,
}: {
  bars: WidgetBar[];
  measure: WidgetMeasure;
  format: (value: number) => string;
  title: string;
  amountsHidden: boolean;
}) {
  const counts = measure === 'count';
  const byWeek = bars.some(({ key }) => key.length > 7);
  const formatTick = counts ? (tick: number) => tick.toLocaleString('en-GB') : formatAxisGBP;
  return (
    <SeriesChart
      points={bars}
      series={[
        {
          title,
          color: colors[measure],
          negativeColor: measure === 'kept' ? 'var(--destructive)' : undefined,
          values: bars.map(({ value }) => value),
          format,
        },
      ]}
      label={`${title} by ${byWeek ? 'week' : 'month'}`}
      formatTick={counts || !amountsHidden ? formatTick : null}
      wholeTicks={counts}
      nameGroups={byWeek}
      pointName={byWeek ? 'weeks' : 'months'}
    />
  );
}
