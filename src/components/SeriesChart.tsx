import { Fragment, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import { AnchoredTooltip } from '@/components/ChartTooltip';
import { roundScale } from '../chart-scale.ts';

const plotHeight = 168;
const paddingTop = 12;
const paddingLeft = 44;
/** Room for a short label, such as a month. */
const labelWidth = 25;

export interface ChartPoint {
  key: string;
  /** In full, for the tooltip. */
  label: string;
  /** On the axis: a short name, over the year or month it is in. */
  axis: { label: string; group: string };
}

export interface ChartSeries {
  title: string;
  /** A CSS colour. */
  color: string;
  /** For bars below zero. Missing for the same colour. */
  negativeColor?: string;
  line?: boolean;
  /** One for each point. Null leaves a gap. */
  values: (number | null)[];
  format: (value: number) => string;
}

/** Bars and lines on the same axes, for points such as months or categories. */
export default function SeriesChart({
  points,
  series,
  label,
  formatTick,
  wholeTicks = false,
  slotWidth = labelWidth,
  wideLabels = false,
  nameGroups = false,
  keep = 'last',
  pointName,
}: {
  points: ChartPoint[];
  series: ChartSeries[];
  /** Describes the chart to screen readers. */
  label: string;
  /** Null to leave the amounts out. */
  formatTick: ((value: number) => string) | null;
  /** Leaves out parts of one, for things that are counted. */
  wholeTicks?: boolean;
  /** The least room for a point. Points without it are left out. */
  slotWidth?: number;
  /** Shortens labels to fit, for names that can be long. */
  wideLabels?: boolean;
  /** Names the year or month on the axis even when there is only one, for points such as days. */
  nameGroups?: boolean;
  /** Which points stay when there is no room for all. */
  keep?: 'first' | 'last';
  /** What the points are, such as "months". */
  pointName: string;
}) {
  const [active, setActive] = useState<{ key: string; anchor: SVGGElement } | null>(null);
  const [width, setWidth] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const observer = new ResizeObserver(() => setWidth(frame.clientWidth));
    setWidth(frame.clientWidth);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const plotWidth = Math.max(0, width - paddingLeft);
  const count = Math.min(points.length, Math.max(1, Math.floor(plotWidth / slotWidth)));
  const start = keep === 'last' ? points.length - count : 0;
  const shown = points.slice(start, start + count).map((point, index) => ({ ...point, place: start + index }));
  const values = series.flatMap(line => shown.flatMap(({ place }) => line.values[place] ?? []));
  const scale = roundScale([Math.min(0, ...values), Math.max(0, ...values)]);
  const ticks = wholeTicks ? scale.ticks.filter(Number.isInteger) : scale.ticks;
  const showGroups = nameGroups || new Set(shown.map(({ axis }) => axis.group)).size > 1;
  const height = paddingTop + plotHeight + (showGroups ? 38 : 24);
  const slot = plotWidth / shown.length;
  const every = Math.ceil((wideLabels ? 52 : labelWidth) / slot);
  const letters = Math.floor((slot * every) / 7.5);
  const bars = series.filter(({ line }) => !line);
  const barWidth = Math.min(38, (slot * (bars.length > 1 ? 0.75 : 0.6)) / Math.max(1, bars.length));
  const toX = (index: number) => paddingLeft + (index + 0.5) * slot;
  const toY = (value: number) => paddingTop + plotHeight * ((scale.max - value) / (scale.max - scale.min || 1));
  const activePoint = shown.find(({ key }) => key === active?.key);
  const valuesAt = (place: number) =>
    series.flatMap(({ title, values: all, format }) => {
      const value = all[place];
      return value == null ? [] : [{ title, text: format(value) }];
    });
  const describe = (place: number) =>
    valuesAt(place)
      .map(({ title, text }) => (series.length > 1 ? `${title} ${text}` : text))
      .join(', ') || 'None';

  return (
    <div className="relative w-full select-none">
      {series.length > 1 && (
        <ul aria-label="Chart legend" className="flex flex-wrap gap-x-3.5 gap-y-1 pb-3 text-xs text-muted-foreground">
          {series.map(({ title, color, line }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Two series can have the same title.
            <li key={index} className="flex items-center gap-1.5">
              <span className={line ? 'h-0.5 w-3' : 'size-2.5'} style={{ backgroundColor: color }} />
              {title}
            </li>
          ))}
        </ul>
      )}
      <div ref={frameRef}>
        {width > 0 && shown.length > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            aria-label={label}
            className="block overflow-visible text-xs"
          >
            {ticks.map(tick => (
              <g key={tick} className="fill-muted-foreground">
                <line
                  x1={paddingLeft}
                  x2={width}
                  y1={toY(tick)}
                  y2={toY(tick)}
                  stroke={tick === 0 ? 'var(--ring)' : 'var(--border)'}
                />
                {formatTick && (
                  <text x={paddingLeft - 8} y={toY(tick) + 4} textAnchor="end">
                    {formatTick(tick)}
                  </text>
                )}
              </g>
            ))}
            {shown.map(({ key, label: name, axis, place }, index) => {
              const x = toX(index);
              const show = (event: SyntheticEvent<SVGGElement>) => setActive({ key, anchor: event.currentTarget });
              const hide = () => setActive(previous => (previous?.key === key ? null : previous));
              const text = axis.label.length > letters ? `${axis.label.slice(0, letters - 1)}…` : axis.label;
              return (
                // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: It takes focus only to be read.
                <g
                  key={key}
                  tabIndex={0}
                  role="img"
                  aria-label={`${name}, ${describe(place)}`}
                  onFocus={show}
                  onBlur={hide}
                  onPointerEnter={show}
                  onPointerLeave={hide}
                  className="group focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {/* The tooltip is anchored to this hit area. */}
                  <rect
                    x={x - slot / 2 + Math.min(1, slot / 8)}
                    y={0}
                    width={Math.max(2, slot - 2)}
                    height={height}
                    className="fill-transparent group-hover:fill-muted/50"
                  />
                  {bars.map(({ values: all, color, negativeColor }, bar) => {
                    const value = all[place];
                    if (value == null) return null;
                    return (
                      <rect
                        // biome-ignore lint/suspicious/noArrayIndexKey: Two series can have the same title.
                        key={bar}
                        data-slot="chart-bar"
                        x={x + (bar - bars.length / 2) * barWidth}
                        y={toY(Math.max(0, value))}
                        width={barWidth}
                        height={Math.abs(toY(0) - toY(value))}
                        fill={(value < 0 && negativeColor) || color}
                      />
                    );
                  })}
                  {index % every === 0 && (
                    <text x={x} y={paddingTop + plotHeight + 17} textAnchor="middle" className="fill-muted-foreground">
                      {wideLabels ? text : axis.label}
                      {showGroups && axis.group !== shown[index - every]?.axis.group && (
                        <tspan x={x} dy="15">
                          {axis.group}
                        </tspan>
                      )}
                    </text>
                  )}
                </g>
              );
            })}
            {series.map(({ line, values: all, color }, index) =>
              line ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: Two series can have the same title.
                <Fragment key={index}>
                  <path
                    d={shown
                      .flatMap(({ place }, at) => {
                        const value = all[place];
                        if (value == null) return [];
                        const joined = at > 0 && all[place - 1] != null;
                        return [`${joined ? 'L' : 'M'} ${toX(at)} ${toY(value)}`];
                      })
                      .join(' ')}
                    fill="none"
                    stroke={color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    className="pointer-events-none"
                  />
                  {shown.map(({ key, place }, at) => {
                    const value = all[place];
                    // A dot for each would hide a long line, but a point on its own has no line.
                    const alone = all[place - 1] == null && all[place + 1] == null;
                    if (value == null || (slot < 14 && !alone && key !== active?.key)) return null;
                    return (
                      <circle
                        key={key}
                        cx={toX(at)}
                        cy={toY(value)}
                        r="3"
                        fill={color}
                        className="pointer-events-none"
                      />
                    );
                  })}
                </Fragment>
              ) : null,
            )}
          </svg>
        )}
      </div>
      {width > 0 && shown.length < points.length && (
        <p className="pt-2 text-xs text-muted-foreground">
          Showing the {keep === 'last' ? 'latest' : 'first'} {shown.length} of {points.length} {pointName}
        </p>
      )}
      {activePoint && (
        <AnchoredTooltip anchor={active!.anchor} title={activePoint.label} frameRef={frameRef}>
          {series.length === 1 ? (
            <strong>{describe(activePoint.place)}</strong>
          ) : (
            valuesAt(activePoint.place).map(({ title, text }) => (
              <div key={title} className="flex justify-between gap-3">
                <span>{title}</span>
                <strong>{text}</strong>
              </div>
            ))
          )}
        </AnchoredTooltip>
      )}
    </div>
  );
}
