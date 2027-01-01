import SeriesChart from '@/components/SeriesChart';
import { formatAxisGBP } from '../format.ts';
import { formatValue, valueColumns, type MergedTable } from '../sql/results.ts';

/** Every look defines these, and they differ by lightness as well as hue. */
const seriesColors = ['var(--cash-spending)', 'var(--cash-income)', 'var(--cash-fixed)', 'var(--cash-cumulative)'];
export const maxSeries = seriesColors.length;

const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 });

/** Draws the numbers in the results of queries against their first column. */
export default function ResultChart({
  table,
  title,
  amountsHidden,
}: {
  table: MergedTable;
  title: string;
  amountsHidden: boolean;
}) {
  const columns = valueColumns(table);
  if (table.rows.length === 0) return <p className="text-muted-foreground">Nothing to show.</p>;
  if (columns.length === 0) {
    return (
      <p className="text-muted-foreground">
        A chart needs a column of numbers after the first column, which names each point.
      </p>
    );
  }
  const drawn = columns.slice(0, maxSeries);
  const money = drawn.every(column => column.money);
  return (
    <>
      <SeriesChart
        points={table.rows}
        series={drawn.map(column => ({
          title: column.title,
          color: seriesColors[column.color % maxSeries],
          line: column.line,
          values: column.values,
          format: value => formatValue(value, column, amountsHidden),
        }))}
        label={`${title} by ${table.labelTitle.toLowerCase()}`}
        formatTick={amountsHidden ? null : money ? formatAxisGBP : value => compact.format(value)}
        slotWidth={table.overTime ? 5 : 12 + 8 * drawn.length}
        wideLabels={!table.overTime}
        nameGroups={table.rows.some(({ axis }) => axis.group !== '')}
        keep={table.overTime ? 'last' : 'first'}
        pointName="rows"
      />
      {columns.length > maxSeries && (
        <p className="pt-2 text-xs text-muted-foreground">Showing the first {maxSeries} columns of numbers.</p>
      )}
    </>
  );
}
