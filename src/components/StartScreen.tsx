import { useEffect, useState, type ReactNode } from 'react';
import { viewTitles } from '@/components/Navigation';
import Shell from '@/components/Shell';
import SkeletonLine from '@/components/SkeletonLine';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { View } from '../../shared/views.ts';
import { readMenu } from '../menu.ts';
import { navigationUrl } from '../navigation.ts';
import { useAmountsHidden } from '../stored-preference.ts';
import { useNavigation, usePageTitle } from '../use-navigation.ts';

const startingMenu = readMenu(undefined, []);

/** Stands in for the dashboard until there are transactions to show. Pages can already be opened. */
export default function StartScreen({ children }: { children?: ReactNode }) {
  // Any date is kept in the address here. The dashboard checks it.
  const [navigation, navigate] = useNavigation('9999-12-31');
  const [amountsHidden, toggleAmounts] = useAmountsHidden();
  const { view } = navigation;
  usePageTitle(viewTitles[view]);

  return (
    <Shell
      view={view}
      viewUrl={next => navigationUrl({ ...navigation, view: next })}
      onOpenView={next => navigate(previous => ({ ...previous, view: next }))}
      // Unknown until the settings arrive.
      menu={startingMenu}
      pages={[]}
      onOpenPage={() => {}}
      accountFilter={children ? null : <Skeleton className="h-9 w-full" />}
      amountsHidden={amountsHidden}
      onToggleAmounts={toggleAmounts}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 data-slot="page-title" className="font-heading text-2xl font-semibold tracking-tight">
          {viewTitles[view]}
        </h1>
        {!children && (view === 'month' || view === 'trends') && <Skeleton className="h-10 w-48" />}
      </div>
      {children ?? <Loading view={view} />}
    </Shell>
  );
}

const slowAfter = 8000;

function Loading({ view }: { view: View }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), slowAfter);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <p role="status" className={slow ? 'mb-4 text-muted-foreground' : 'sr-only'}>
        {slow ? 'Still loading transactions. This is taking longer than usual.' : 'Loading transactions…'}
      </p>
      {/* Waits a moment, so a quick load does not flash. */}
      <div
        aria-hidden="true"
        className="@container animate-in space-y-4 delay-150 duration-300 fill-mode-both fade-in motion-reduce:animate-none"
      >
        {placeholders[view]}
      </div>
    </>
  );
}

/** Laid out like a Headline. */
function FiguresPlaceholder({ lines, figures, compact }: { lines: number; figures: number; compact?: boolean }) {
  return (
    <div className="flex flex-col gap-4 pb-1 @3xl:flex-row @3xl:items-end @3xl:justify-between @3xl:gap-8">
      <div>
        <SkeletonLine className="w-28" />
        <div className={`flex items-center ${compact ? 'h-8' : 'h-9 sm:h-10'}`}>
          <Skeleton className={compact ? 'h-6 w-36' : 'h-7 w-44'} />
        </div>
        <div className="mt-1">
          {lineWidths.slice(0, lines).map(width => (
            <SkeletonLine key={width} className={width} />
          ))}
        </div>
      </div>
      <div className="flex @3xl:shrink-0">
        {lineWidths.slice(0, figures).map(key => (
          <div
            key={key}
            className="min-w-0 flex-auto border-l border-border px-3 first:border-l-0 first:pl-0 last:pr-0 sm:px-4 @3xl:px-7 @3xl:first:border-l @3xl:first:pl-7"
          >
            <SkeletonLine className="w-14" />
            <SkeletonLine className="w-16 sm:w-20" tall />
            <SkeletonLine className="w-18 sm:w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

const lineWidths = ['w-48', 'w-64', 'w-72', 'w-56'];

function ChartPlaceholder() {
  return (
    <Card className="gap-0 p-4 sm:p-5">
      <SkeletonLine className="w-40" tall />
      <div className="mt-3 mb-6">
        <SkeletonLine className="w-52" tall />
        <SkeletonLine className="w-80" />
      </div>
      <div className="flex h-72 flex-col justify-between">
        {['top', 'upper', 'middle', 'lower', 'axis'].map(line => (
          <div key={line} className="border-t border-border" />
        ))}
      </div>
    </Card>
  );
}

const nameWidths = ['w-36', 'w-24', 'w-44', 'w-28', 'w-32', 'w-20', 'w-40', 'w-26'];

function RowsPlaceholder({ filters }: { filters?: boolean }) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap gap-2 border-b border-border p-4 sm:px-5">
        {filters ? (
          <>
            <Skeleton className="h-10 min-w-60 grow sm:max-w-sm" />
            <Skeleton className="h-10 w-40" />
            <Skeleton className="h-10 w-36" />
          </>
        ) : (
          <SkeletonLine className="w-44" tall />
        )}
      </div>
      <div className="divide-y divide-border">
        {nameWidths.map(width => (
          <div key={width} className="flex h-10 items-center gap-6 px-4 sm:px-5">
            <SkeletonLine className="w-12" />
            <SkeletonLine className={width} />
            <Skeleton className="ml-auto h-3 w-14" />
          </div>
        ))}
      </div>
    </Card>
  );
}

function TextPlaceholder() {
  return (
    <Card className="gap-0 p-4 sm:p-5">
      <SkeletonLine className="mb-3.5 w-40" tall />
      <SkeletonLine className="w-72" />
      <SkeletonLine className="w-56" />
      <SkeletonLine className="w-64" />
    </Card>
  );
}

/** The outline of each page, so little moves when the figures arrive. */
const placeholders: Record<View, ReactNode> = {
  overview: (
    <>
      <div className="border-b border-border pb-4">
        <FiguresPlaceholder lines={2} figures={3} />
      </div>
      <FiguresPlaceholder lines={4} figures={2} compact />
      <ChartPlaceholder />
    </>
  ),
  month: (
    <>
      <FiguresPlaceholder lines={3} figures={2} />
      <RowsPlaceholder />
    </>
  ),
  trends: (
    <>
      <ChartPlaceholder />
      <RowsPlaceholder />
    </>
  ),
  recurring: (
    <>
      <FiguresPlaceholder lines={2} figures={2} />
      <RowsPlaceholder />
    </>
  ),
  merchants: (
    <>
      <FiguresPlaceholder lines={2} figures={2} />
      <RowsPlaceholder />
    </>
  ),
  transactions: <RowsPlaceholder filters />,
  page: (
    <>
      <TextPlaceholder />
      <ChartPlaceholder />
    </>
  ),
  sql: <TextPlaceholder />,
  settings: (
    <>
      <TextPlaceholder />
      <TextPlaceholder />
      <TextPlaceholder />
    </>
  ),
};
