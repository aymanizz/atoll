import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { categoryTotal, type CategoryEntry, type MonthData } from '../dashboard-data.ts';
import { formatGBP } from '../format.ts';

/** A box beside part of a chart, kept within a frame. */
export function AnchoredTooltip({
  anchor,
  title,
  frameRef,
  children,
}: {
  anchor: SVGGElement;
  title: string;
  /** The element the tooltip is positioned in and kept within. */
  frameRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Runs after every change, because any of them can change the tooltip's size.
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current!;
    const container = tooltip.parentElement!;
    const gap = 8;

    function reposition() {
      const hit = anchor.firstElementChild!.getBoundingClientRect();
      const frame = frameRef.current!.getBoundingClientRect();
      const origin = container.getBoundingClientRect();
      const leftEdge = Math.max(frame.left, gap);
      const rightEdge = Math.min(frame.right, document.documentElement.clientWidth - gap);
      const visibleLeft = Math.max(leftEdge, hit.left);
      const visibleRight = Math.min(rightEdge, hit.right);
      const viewportHeight = document.documentElement.clientHeight;

      if (!anchor.isConnected || visibleLeft >= visibleRight || hit.bottom <= 0 || hit.top >= viewportHeight) {
        tooltip.style.visibility = 'hidden';
        return;
      }

      const { width, height } = tooltip.getBoundingClientRect();
      const center = (visibleLeft + visibleRight) / 2;
      const left = Math.max(leftEdge, Math.min(center - width / 2, rightEdge - width));
      const above = hit.top - height - gap;
      const preferredTop = above >= gap ? above : hit.top + gap;
      const top = Math.max(gap, Math.min(preferredTop, viewportHeight - height - gap));
      tooltip.style.left = `${left - origin.left}px`;
      tooltip.style.top = `${top - origin.top}px`;
      tooltip.style.visibility = 'visible';
    }

    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  });

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      data-slot="chart-tooltip"
      className="pointer-events-none invisible absolute z-20 w-max max-w-[calc(100%-1rem)] space-y-1 rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
    >
      <div className="border-b border-border pb-1 font-semibold">{title}</div>
      {children}
    </div>
  );
}

export default function ChartTooltip({
  anchor,
  month,
  entries,
  totalLabel,
  frameRef,
  amountsHidden,
}: {
  anchor: SVGGElement;
  month: MonthData;
  /** Selected categories. When empty the tooltip shows cash flow. */
  entries: CategoryEntry[];
  /** Names their sum. */
  totalLabel: string;
  /** The element the tooltip is positioned in and kept within. */
  frameRef: RefObject<HTMLDivElement | null>;
  amountsHidden: boolean;
}) {
  const money = (amount: number) => formatGBP(amount, { hidden: amountsHidden });

  return (
    <AnchoredTooltip anchor={anchor} title={month.label} frameRef={frameRef}>
      {entries.length > 0 ? (
        <>
          {entries.map(({ name, amountPence }) => (
            <div key={name} className="flex justify-between gap-3">
              <span>{name}</span>
              <strong>{money(amountPence / 100)}</strong>
            </div>
          ))}
          {entries.length > 1 && (
            <div className="flex justify-between gap-3 border-t border-border pt-1">
              <span>{totalLabel}</span>
              <strong>{money(categoryTotal(entries))}</strong>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex justify-between gap-3">
            <span>Inflow</span>
            <strong>{money(month.income)}</strong>
          </div>
          <div className="flex justify-between gap-3">
            <span>Spending</span>
            <strong>{money(month.spend)}</strong>
          </div>
          <div className="flex justify-between gap-3 border-t border-border pt-1">
            <span>Net</span>
            <strong className={month.net < 0 ? 'text-destructive' : undefined}>{money(month.net)}</strong>
          </div>
          <div className="flex justify-between gap-3 text-muted-foreground">
            <span>Running total</span>
            <strong>{money(month.netBalance)}</strong>
          </div>
        </>
      )}
    </AnchoredTooltip>
  );
}
