import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Follows the pointer in place of what is dragged. */
export function DragChip({ title }: { title: string }) {
  return (
    <div className="flex h-full max-h-12 w-max max-w-72 cursor-grabbing items-center gap-2 rounded-md border border-ring bg-popover px-3 py-2 text-sm font-medium text-popover-foreground shadow-lg">
      <GripVertical aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{title}</span>
    </div>
  );
}

/** Moves an item one place, for people who do not drag. */
export function MoveButtons({
  title,
  first,
  last,
  onMove,
}: {
  title: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
}) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-control="earlier"
        aria-label={`Move ${title} earlier`}
        disabled={first}
        onClick={() => onMove(-1)}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-control="later"
        aria-label={`Move ${title} later`}
        disabled={last}
        onClick={() => onMove(1)}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
    </>
  );
}
