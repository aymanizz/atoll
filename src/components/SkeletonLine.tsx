import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** A line of text, centred in the height a real one takes. */
export default function SkeletonLine({ className, tall }: { className: string; tall?: boolean }) {
  return (
    <div className={`flex max-w-full items-center ${tall ? 'h-7' : 'h-5'}`}>
      <Skeleton className={cn(tall ? 'h-4.5' : 'h-3', className)} />
    </div>
  );
}
