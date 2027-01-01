import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

/** A widget to look at, which cannot be used. A long one is cut short. */
export default function WidgetPreview({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div inert className={`@container min-h-14 overflow-hidden rounded-lg *:data-[slot=card]:shadow-none ${className}`}>
      {children ?? <p className="p-3 text-muted-foreground">Nothing to show at the moment.</p>}
    </div>
  );
}

/** Draws its preview once it is scrolled to, so that a long list does not work out every widget at once. */
export function LazyPreview({ draw }: { draw: () => ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) setSeen(true);
    });
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, [seen]);
  return (
    <div ref={place}>
      {seen ? (
        <WidgetPreview className="max-h-72">{draw()}</WidgetPreview>
      ) : (
        <Skeleton aria-hidden="true" className="h-48" />
      )}
    </div>
  );
}
