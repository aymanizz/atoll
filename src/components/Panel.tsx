import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export default function Panel({
  id,
  title,
  action,
  flush = false,
  className,
  children,
}: {
  id?: string;
  title: ReactNode;
  action?: ReactNode;
  /** Lets a table run to the panel's edges. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card
      id={id}
      className={cn(
        'min-w-0 scroll-mt-[calc(4.25rem+var(--safe-top))] gap-0 overflow-visible lg:scroll-mt-4',
        flush ? 'overflow-clip pt-4 pb-0' : 'p-4 sm:p-5',
        className,
      )}
    >
      <div
        data-slot="card-header"
        className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2', flush ? 'px-4 sm:px-5' : 'mb-3.5')}
      >
        <h2 data-slot="card-title" className="text-base font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}
