import { useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import type { ChartView } from '@/components/ChartViewControl';
import ChartLegend from '@/components/ChartLegend';
import ChartTooltip from '@/components/ChartTooltip';
import { roundScale } from '../chart-scale.ts';
import { categoryTotal, overspend, type CategoryEntry, type MonthData } from '../dashboard-data.ts';
import { formatAxisGBP, formatGBP } from '../format.ts';

interface CategorySeries {
  name: string;
  color: string;
  dash: string | undefined;
}

const categoryColors = [
  'var(--cash-income)',
  'light-dark(#2264a7, #7ebcff)',
  'light-dark(#a24615, #ffae75)',
  'light-dark(#a33d72, #e58bb8)',
];
const categoryDashes = [undefined, '7 3', '2 3', '9 3 2 3'];

const maxMonths = 24;
const minSlotWidth = 25;
const plotHeight = 188;
const paddingTop = 20;
const paddingLeft = 44;

function categoryEntries(month: MonthData, series: CategorySeries[]): CategoryEntry[] {
  return series.map(({ name }) => ({ name, amountPence: month.categories[name] ?? 0 }));
}

/** The latest months that fit, or the months around the selected one when it is older. */
function visibleMonths(months: MonthData[], count: number, selectedMonth: string | null) {
  const latest = Math.max(0, months.length - count);
  const selected = months.findIndex(month => month.ymKey === selectedMonth);
  const start = selected === -1 || selected >= latest ? latest : Math.max(0, selected - Math.floor(count / 2));
  return months.slice(start, start + count);
}

export default function MonthlyCashflowChart({
  monthlyData,
  view,
  incomeLabel,
  selectedMonth = null,
  onSelectMonth,
  amountsHidden,
  categories = [],
  stackColors,
}: {
  monthlyData: MonthData[];
  view: ChartView;
  incomeLabel: string;
  selectedMonth?: string | null;
  onSelectMonth: (monthKey: string) => void;
  amountsHidden: boolean;
  /** Charts these categories' net spending instead of cash flow. */
  categories?: string[];
  /** Stacks the categories as parts of one bar in these colours, from the bottom, instead of drawing lines. */
  stackColors?: string[];
}) {
  const [active, setActive] = useState<{ monthKey: string; anchor: SVGGElement } | null>(null);
  const [width, setWidth] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const measure = () => setWidth(frame.clientWidth);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const categoryMode = categories.length > 0;
  const showBars = !categoryMode && view === 'flow';
  const showNet = !categoryMode && view === 'net';
  const showBalance = !categoryMode && view === 'cumulative';
  const plotWidth = Math.max(0, width - paddingLeft);
  const fitting = Math.max(1, Math.min(maxMonths, Math.floor(plotWidth / minSlotWidth)));
  const months = visibleMonths(monthlyData, fitting, selectedMonth);
  const categorySeries = categories.map((name, index) => ({
    name,
    color: stackColors?.[index] ?? categoryColors[index % categoryColors.length],
    dash: categoryDashes[Math.floor(index / categoryColors.length) % categoryDashes.length],
  }));

  const values = stackColors
    ? months.map(month =>
        categoryEntries(month, categorySeries).reduce((sum, entry) => sum + Math.max(0, entry.amountPence) / 100, 0),
      )
    : categoryMode
      ? months.flatMap(month => categoryEntries(month, categorySeries).map(entry => entry.amountPence / 100))
      : months.flatMap(month => [
          ...(showBars ? [month.income, Math.max(0, month.spend)] : []),
          ...(showNet ? [month.net] : []),
          ...(showBalance ? [month.netBalance] : []),
        ]);
  const scale = roundScale([Math.min(0, ...values), Math.max(0, ...values)]);

  // Weeks always need their month. Months need their year only when there are several.
  const byWeek = months.some(month => month.ymKey.length > 7);
  const showGroups = byWeek || new Set(months.map(month => month.axis.group)).size > 1;
  const height = paddingTop + plotHeight + (showGroups ? 38 : 24);
  const slotWidth = plotWidth / months.length;
  const toX = (index: number) => paddingLeft + (index + 0.5) * slotWidth;
  const toY = (value: number) => paddingTop + plotHeight * ((scale.max - value) / (scale.max - scale.min || 1));
  const activeMonth = months.find(month => month.ymKey === active?.monthKey);

  return (
    <div className="relative w-full select-none">
      {!categoryMode && (
        <ChartLegend
          view={view}
          incomeLabel={incomeLabel}
          hasOverspend={!byWeek && months.some(month => overspend(month) > 0)}
          hasNegativeNet={months.some(month => month.net < 0)}
        />
      )}
      {categoryMode && (
        <ul aria-label="Chart legend" className="flex flex-wrap gap-x-4 gap-y-2 pb-3 text-xs text-foreground">
          {categorySeries.map(({ name, color, dash }) => (
            <li key={name} className="flex min-w-0 items-center gap-1.5">
              {stackColors ? (
                <span aria-hidden="true" className="size-2.5" style={{ background: color }} />
              ) : (
                <svg aria-hidden="true" width="18" height="8" className="shrink-0">
                  <line x1="0" x2="18" y1="4" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dash} />
                </svg>
              )}
              <span className="break-all">{name}</span>
            </li>
          ))}
        </ul>
      )}
      <div ref={frameRef}>
        {months.length === 0 && (
          <p className="py-10 text-center text-muted-foreground">No transactions in this period.</p>
        )}
        {width > 0 && months.length > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            aria-label={categoryMode ? 'Net spending by category in pounds' : 'Cash flow in pounds'}
            className="block overflow-visible text-xs"
          >
            {scale.ticks.map(tick => (
              <g key={tick} className="fill-muted-foreground">
                <line
                  x1={paddingLeft}
                  x2={width}
                  y1={toY(tick)}
                  y2={toY(tick)}
                  stroke={tick === 0 ? 'var(--ring)' : 'var(--border)'}
                />
                {!amountsHidden && (
                  <text x={paddingLeft - 8} y={toY(tick) + 4} textAnchor="end">
                    {formatAxisGBP(tick)}
                  </text>
                )}
              </g>
            ))}

            {months.map((month, index) => {
              const x = toX(index);
              const isSelected = selectedMonth === month.ymKey;
              const details = categoryMode
                ? describeCategories(categoryEntries(month, categorySeries))
                : `inflow ${formatGBP(month.income)}, spending ${formatGBP(month.spend)}, net ${formatGBP(month.net)}, running total ${formatGBP(month.netBalance)}`;
              const showTooltip = (event: SyntheticEvent<SVGGElement>) =>
                setActive({ monthKey: month.ymKey, anchor: event.currentTarget });
              const dismissTooltip = (event: SyntheticEvent<SVGGElement>) => {
                const anchor = event.currentTarget;
                setActive(previous => (previous?.anchor === anchor ? null : previous));
              };

              return (
                // biome-ignore lint/a11y/useSemanticElements: SVG has no button element.
                <g
                  key={month.ymKey}
                  tabIndex={0}
                  role="button"
                  aria-pressed={selectedMonth === null ? undefined : isSelected}
                  aria-label={amountsHidden ? month.label : `${month.label}, ${details}`}
                  onFocus={showTooltip}
                  onBlur={dismissTooltip}
                  onKeyDown={event => {
                    if (event.key === 'Escape') dismissTooltip(event);
                    if (['Enter', ' '].includes(event.key)) {
                      event.preventDefault();
                      onSelectMonth(month.ymKey);
                    }
                  }}
                  onPointerEnter={event => {
                    if (event.pointerType !== 'touch') showTooltip(event);
                  }}
                  onPointerLeave={event => {
                    if (event.pointerType !== 'touch') dismissTooltip(event);
                  }}
                  onClick={event => {
                    showTooltip(event);
                    onSelectMonth(month.ymKey);
                  }}
                  className="group cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {/* The tooltip is anchored to this hit area. */}
                  <rect
                    x={x - slotWidth / 2 + 1}
                    y={0}
                    width={Math.max(2, slotWidth - 2)}
                    height={height}
                    className={isSelected ? 'fill-muted' : 'fill-transparent group-hover:fill-muted/50'}
                  />
                  {showBars && (
                    <FlowBars
                      month={month}
                      x={x}
                      slotWidth={slotWidth}
                      toY={toY}
                      showLabel={!amountsHidden}
                      byWeek={byWeek}
                    />
                  )}
                  {stackColors && (
                    <StackedBar
                      entries={categoryEntries(month, categorySeries)}
                      colors={stackColors}
                      x={x}
                      slotWidth={slotWidth}
                      toY={toY}
                    />
                  )}
                  {showNet && <NetBar month={month} x={x} slotWidth={slotWidth} toY={toY} />}
                  <text
                    x={x}
                    y={paddingTop + plotHeight + 17}
                    textAnchor="middle"
                    className={isSelected ? 'fill-foreground font-semibold' : 'fill-muted-foreground'}
                  >
                    {month.axis.label}
                    {showGroups && month.axis.group !== months[index - 1]?.axis.group && (
                      <tspan x={x} dy="15">
                        {month.axis.group}
                      </tspan>
                    )}
                  </text>
                </g>
              );
            })}

            {!stackColors &&
              categorySeries.map(({ name, color, dash }) => (
                <Line
                  key={name}
                  points={months.map((month, index) => [toX(index), toY((month.categories[name] ?? 0) / 100)])}
                  color={color}
                  dash={dash}
                />
              ))}
            {showBalance && (
              <Line
                points={months.map((month, index) => [toX(index), toY(month.netBalance)])}
                color="var(--cash-cumulative)"
              />
            )}
          </svg>
        )}
      </div>
      {months.length > 0 && months.length < monthlyData.length && (
        <p className="pt-2 text-xs text-muted-foreground">
          Showing {months.length} of {monthlyData.length} {byWeek ? 'weeks' : 'months'}
        </p>
      )}
      {activeMonth && (
        <ChartTooltip
          anchor={active!.anchor}
          month={activeMonth}
          entries={categoryEntries(activeMonth, categorySeries)}
          totalLabel={stackColors ? 'Spending' : 'Selected total'}
          frameRef={frameRef}
          amountsHidden={amountsHidden}
        />
      )}
    </div>
  );
}

function describeCategories(entries: CategoryEntry[]) {
  const descriptions = entries.map(({ name, amountPence }) => `${name} ${formatGBP(amountPence / 100)}`);
  if (entries.length > 1) descriptions.push(`selected total ${formatGBP(categoryTotal(entries))}`);
  return descriptions.join(', ');
}

function Line({ points, color, dash }: { points: [x: number, y: number][]; color: string; dash?: string }) {
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: Nothing in this decorative group can be focused.
    <g aria-hidden="true" className="pointer-events-none">
      <polyline
        points={points.map(point => point.join(',')).join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeDasharray={dash}
      />
      {points.map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3" fill={color} stroke="var(--card)" />
      ))}
    </g>
  );
}

interface BarProps {
  month: MonthData;
  x: number;
  slotWidth: number;
  toY: (value: number) => number;
}

const barWidth = (slotWidth: number) => Math.min(18, slotWidth * 0.3);

function FlowBars({ month, x, slotWidth, toY, showLabel, byWeek }: BarProps & { showLabel: boolean; byWeek: boolean }) {
  const width = barWidth(slotWidth);
  // Most weeks have no pay, so spending more than arrived in one means little.
  const excess = byWeek ? 0 : overspend(month);
  // Refunds can exceed spending, which leaves nothing to draw.
  const spend = Math.max(0, month.spend);
  return (
    <>
      <rect
        data-slot="chart-bar"
        x={x - width - 1}
        y={toY(month.income)}
        width={width}
        height={toY(0) - toY(month.income)}
        className="fill-cash-income"
      />
      <rect
        data-slot="chart-bar"
        x={x + 1}
        y={toY(spend)}
        width={width}
        height={toY(0) - toY(spend)}
        className={excess > 0 ? 'fill-destructive' : 'fill-cash-spending'}
      />
      {showLabel && excess > 0 && (
        <text x={x + 1 + width / 2} y={toY(spend) - 6} textAnchor="middle" className="fill-destructive font-medium">
          −£{Math.round(excess).toLocaleString('en-GB')}
        </text>
      )}
    </>
  );
}

/** Parts of one total, with a gap between them. A part that refunds turned negative is not drawn. */
function StackedBar({
  entries,
  colors,
  x,
  slotWidth,
  toY,
}: Omit<BarProps, 'month'> & { entries: CategoryEntry[]; colors: string[] }) {
  const width = barWidth(slotWidth) * 2 + 2;
  const amounts = entries.map(({ amountPence }) => Math.max(0, amountPence) / 100);
  return amounts.map((amount, index) => {
    const base = toY(amounts.slice(0, index).reduce((sum, value) => sum + value, 0));
    const top = base - (toY(0) - toY(amount));
    const gap = index > 0 && base < toY(0) ? 2 : 0;
    return (
      <rect
        key={entries[index].name}
        data-slot="chart-bar"
        x={x - width / 2}
        y={top}
        width={width}
        height={Math.max(0, base - top - gap)}
        fill={colors[index]}
      />
    );
  });
}

function NetBar({ month, x, slotWidth, toY }: BarProps) {
  const width = barWidth(slotWidth);
  return (
    <rect
      data-slot="chart-bar"
      x={x - width - 1}
      y={toY(Math.max(0, month.net))}
      width={width * 2 + 2}
      height={Math.abs(toY(0) - toY(month.net))}
      className={month.net < 0 ? 'fill-destructive' : 'fill-cash-income'}
    />
  );
}
