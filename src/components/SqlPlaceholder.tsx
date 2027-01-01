import SkeletonLine from '@/components/SkeletonLine';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { SqlWidgetRule } from '../../shared/settings.ts';

const nameWidths = ['w-32', 'w-24', 'w-36', 'w-20', 'w-28', 'w-26'];
const barHeights = ['h-3/5', 'h-4/5', 'h-2/5', 'h-full', 'h-1/2', 'h-3/4'];

const Loading = ({ children }: { children: string }) => (
  <p role="status" className="sr-only">
    {children}
  </p>
);

/** The outline of an SQL widget, so little moves when its results arrive. */
export default function SqlPlaceholder({ show, summary }: Pick<SqlWidgetRule, 'show' | 'summary'>) {
  return (
    <>
      <Loading>Loading…</Loading>
      <div aria-hidden="true">
        {(show === 'figure' || summary) && (
          <div className={`flex h-9 items-center ${show === 'figure' ? '' : 'mb-4'}`}>
            <Skeleton className="h-7 w-40" />
          </div>
        )}
        {show === 'chart' && (
          <div className="flex h-51 items-end gap-3 border-b border-border">
            {barHeights.map(height => (
              <Skeleton key={height} className={`flex-1 rounded-b-none ${height}`} />
            ))}
          </div>
        )}
        {show === 'list' && (
          <div className="space-y-2.5">
            {nameWidths.map(width => (
              <div key={width}>
                <div className="flex items-center justify-between gap-3">
                  <SkeletonLine className={width} />
                  <SkeletonLine className="w-14" />
                </div>
                <Skeleton className="mt-1 h-1.5" />
              </div>
            ))}
          </div>
        )}
        {show === 'table' && <Rows />}
      </div>
    </>
  );
}

/** The outline of the results on the SQL page. Waits a moment, so a quick query does not flash. */
export function ResultsPlaceholder() {
  return (
    <>
      <Loading>Running the query…</Loading>
      <Card
        aria-hidden="true"
        className="animate-in gap-0 py-0 delay-150 duration-300 fill-mode-both fade-in motion-reduce:animate-none"
      >
        <div className="border-b border-border p-4 sm:px-6">
          <SkeletonLine className="w-32" tall />
          <SkeletonLine className="w-16" />
        </div>
        <div className="px-4 sm:px-6">
          <Rows />
        </div>
      </Card>
    </>
  );
}

/** The outline of the SQL page while its code loads. */
export function WorkspacePlaceholder() {
  return (
    <>
      <Loading>Loading SQL…</Loading>
      <Card aria-hidden="true" className="gap-3 p-4 sm:p-6">
        <SkeletonLine className="w-24" />
        <SkeletonLine className="w-80" />
        <Skeleton className="h-56" />
        <Skeleton className="h-8 w-24" />
      </Card>
    </>
  );
}

const Rows = () => (
  <div className="divide-y divide-border">
    {nameWidths.map(width => (
      <div key={width} className="flex h-10 items-center justify-between gap-6">
        <SkeletonLine className={width} />
        <SkeletonLine className="w-14" />
      </div>
    ))}
  </div>
);
