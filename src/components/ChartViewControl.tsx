import ToggleGroup from '@/components/ToggleGroup';

export const chartViews = ['flow', 'net', 'cumulative'] as const;
export type ChartView = (typeof chartViews)[number];

const viewLabels: Record<ChartView, string> = { flow: 'In and out', net: 'Net', cumulative: 'Running total' };

export default function ChartViewControl({
  view,
  onViewChange,
}: {
  view: ChartView;
  onViewChange: (view: ChartView) => void;
}) {
  return (
    <ToggleGroup
      label="Chart view"
      options={chartViews.map(value => ({ value, label: viewLabels[value] }))}
      value={view}
      onChange={onViewChange}
    />
  );
}
