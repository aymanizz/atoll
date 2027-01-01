import type { ChartView } from '@/components/ChartViewControl';

export default function ChartLegend({
  view,
  incomeLabel,
  hasOverspend,
  hasNegativeNet,
}: {
  view: ChartView;
  incomeLabel: string;
  hasOverspend: boolean;
  hasNegativeNet: boolean;
}) {
  const swatches: [label: string, className: string][] = [];
  if (view === 'flow') {
    swatches.push([incomeLabel, 'size-2.5 bg-cash-income'], ['Spending', 'size-2.5 bg-cash-spending']);
    if (hasOverspend) swatches.push(['Overspent', 'size-2.5 bg-destructive']);
  }
  if (view === 'net') {
    swatches.push(['Net', 'size-2.5 bg-cash-income']);
    if (hasNegativeNet) swatches.push(['Negative net', 'size-2.5 bg-destructive']);
  }
  if (view === 'cumulative') swatches.push(['Running total of net', 'h-0.5 w-3 bg-cash-cumulative']);
  return (
    <ul aria-label="Chart legend" className="flex flex-wrap gap-x-3.5 gap-y-1 pb-3 text-xs text-muted-foreground">
      {swatches.map(([label, className]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className={className} />
          {label}
        </li>
      ))}
    </ul>
  );
}
