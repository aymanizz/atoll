import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { roundScale } from '../chart-scale.ts';
import { formatAxisGBP, type FormatMoney } from '../format.ts';

const plotHeight = 170;
const paddingTop = 10;
const paddingLeft = 44;
const paddingRight = 8;
const height = paddingTop + plotHeight + 24;
const tooltipWidth = 176;

/** Running totals for a period so far, against another period in full. */
export default function RunningTotalChart({
  label,
  current,
  currentLabel,
  previous,
  previousLabel,
  estimated,
  length = 0,
  ticks,
  describeDay,
  money,
  amountsHidden,
}: {
  label: string;
  /** Pounds by the end of each day. Can be shorter than the other line. */
  current: number[];
  currentLabel: string;
  previous: number[] | null;
  previousLabel: string;
  /** What is expected after the current line ends, with a likely range. */
  estimated?: { values: number[]; low?: number[]; high?: number[] } | null;
  /** Days to leave room for, when the lines stop sooner. */
  length?: number;
  /** Labels on the horizontal axis, by position. */
  ticks: { index: number; label: string }[];
  describeDay: (index: number) => string;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const measure = () => setWidth(frame.clientWidth);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const start = current.length;
  const last = Math.max(start + (estimated?.values.length ?? 0), previous?.length ?? 0, length, 1) - 1;
  const values = [
    ...current,
    ...(previous ?? []),
    ...(estimated?.values ?? []),
    ...(estimated?.low ?? []),
    ...(estimated?.high ?? []),
  ];
  if (values.length === 0) values.push(0);
  const scale = roundScale([Math.min(...values), Math.max(...values)]);
  const plotWidth = Math.max(0, width - paddingLeft - paddingRight);
  const toX = (index: number) => paddingLeft + (index / Math.max(1, last)) * plotWidth;
  const toY = (value: number) => paddingTop + plotHeight * ((scale.max - value) / (scale.max - scale.min || 1));
  const points = (line: number[], from = 0) =>
    line.map((value, index) => `${toX(from + index)},${toY(value)}`).join(' ');
  // Joins what is estimated to the last known day.
  const joined = (line: number[]) => (start > 0 ? points([current[start - 1], ...line], start - 1) : points(line));
  const clamp = (index: number) => Math.max(0, Math.min(last, index));
  // The days charted can change while one is active.
  const active = activeIndex === null ? null : clamp(activeIndex);
  const shown = active ?? clamp(start - 1);
  const figures = (index: number) => {
    const lines: [label: string, value: string][] = [];
    if (index < current.length) lines.push([currentLabel, money(current[index])]);
    const ahead = index - start;
    if (estimated && ahead >= 0 && ahead < estimated.values.length) {
      lines.push(['Estimated', money(estimated.values[ahead])]);
      if (estimated.low && estimated.high) {
        lines.push(['Likely low', money(estimated.low[ahead])], ['Likely high', money(estimated.high[ahead])]);
      }
    }
    if (previous && index < previous.length) lines.push([previousLabel, money(previous[index])]);
    return lines;
  };

  function pointAt(event: PointerEvent<HTMLDivElement>) {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setActiveIndex(clamp(Math.round(((x - paddingLeft) / Math.max(1, plotWidth)) * last)));
  }

  function moveWithKeys(event: KeyboardEvent) {
    if (event.key === 'Escape') return setActiveIndex(null);
    const next = {
      ArrowLeft: shown - 1,
      ArrowDown: shown - 1,
      ArrowRight: shown + 1,
      ArrowUp: shown + 1,
      PageDown: shown - 30,
      PageUp: shown + 30,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveIndex(clamp(next));
  }

  return (
    <>
      <ul aria-label="Chart legend" className="flex flex-wrap gap-x-3.5 gap-y-1 pb-3 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-foreground" />
          {currentLabel}
        </li>
        {estimated && (
          <li className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dotted border-foreground" />
            Estimated
          </li>
        )}
        {estimated?.low && (
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 bg-muted-foreground/20" />
            Likely range
          </li>
        )}
        {previous && (
          <li className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-muted-foreground" />
            {previousLabel}
          </li>
        )}
      </ul>
      <div
        ref={frameRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={last + 1}
        aria-valuenow={shown + 1}
        aria-valuetext={`${describeDay(shown)}, ${figures(shown)
          .map(([name, value]) => `${name} ${amountsHidden ? 'hidden' : value}`)
          .join(', ')}`}
        onFocus={() => setActiveIndex(index => index ?? clamp(start - 1))}
        onBlur={() => setActiveIndex(null)}
        onKeyDown={moveWithKeys}
        onPointerDown={pointAt}
        onPointerMove={pointAt}
        onPointerLeave={() => setActiveIndex(null)}
        className="relative touch-pan-y outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="block overflow-visible text-xs">
            {scale.ticks.map(tick => (
              <g key={tick}>
                <line
                  x1={paddingLeft}
                  x2={width - paddingRight}
                  y1={toY(tick)}
                  y2={toY(tick)}
                  stroke={tick === 0 ? 'var(--ring)' : 'var(--border)'}
                />
                {!amountsHidden && (
                  <text x={paddingLeft - 8} y={toY(tick) + 4} textAnchor="end" className="fill-muted-foreground">
                    {formatAxisGBP(tick)}
                  </text>
                )}
              </g>
            ))}
            {ticks.map(tick => (
              <text
                key={tick.index}
                x={toX(tick.index)}
                y={paddingTop + plotHeight + 17}
                textAnchor="middle"
                className="fill-muted-foreground"
              >
                {tick.label}
              </text>
            ))}
            {active !== null && (
              <line
                x1={toX(active)}
                x2={toX(active)}
                y1={paddingTop}
                y2={paddingTop + plotHeight}
                stroke="var(--ring)"
              />
            )}
            {estimated?.low && estimated.high && (
              <polygon
                points={`${joined(estimated.high)} ${joined(estimated.low).split(' ').reverse().join(' ')}`}
                className="fill-muted-foreground/20"
              />
            )}
            {previous && (
              <polyline
                points={points(previous)}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}
            <polyline
              points={points(current)}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {estimated && (
              <polyline
                points={joined(estimated.values)}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="2"
                strokeDasharray="0.1 5"
                strokeLinecap="round"
              />
            )}
            {previous && active !== null && active < previous.length && (
              <circle
                cx={toX(active)}
                cy={toY(previous[active])}
                r="4"
                fill="var(--muted-foreground)"
                stroke="var(--card)"
                strokeWidth="2"
              />
            )}
            {shown < current.length && (
              <circle
                cx={toX(shown)}
                cy={toY(current[shown])}
                r="4"
                fill="var(--foreground)"
                stroke="var(--card)"
                strokeWidth="2"
              />
            )}
          </svg>
        )}
        {active !== null && (
          <div
            aria-hidden="true"
            data-slot="chart-tooltip"
            className="pointer-events-none absolute top-0 z-20 space-y-1 rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
            style={{
              width: tooltipWidth,
              // Beside the marker, on whichever side has room.
              left:
                toX(active) + 12 + tooltipWidth <= width
                  ? toX(active) + 12
                  : Math.max(0, toX(active) - 12 - tooltipWidth),
            }}
          >
            <div className="border-b border-border pb-1 font-semibold">{describeDay(active)}</div>
            {figures(active).map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3">
                <span>{name}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
