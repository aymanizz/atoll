import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { LazyPreview } from '@/components/WidgetPreview';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { builtIns } from '../page-layout.ts';

/** Lists the widgets that are not on the page. */
export default function AddWidget({
  placed,
  custom,
  preview,
  onAdd,
  onNew,
  onNewSql,
  onAssistant,
  onDelete,
  onClose,
}: {
  /** IDs of the widgets on the page. */
  placed: string[];
  /** Every widget that the user made. */
  custom: { id: string; title: string }[];
  /** Draws a widget. Null when it has nothing to show now. */
  preview: (id: string) => ReactNode;
  onAdd: (id: string) => void;
  /** Left out when there is no room for more. */
  onNew?: () => void;
  onNewSql: () => void;
  /** Opens the prompt for an AI assistant. */
  onAssistant: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const others = [
    ...custom.map(widget => ({ ...widget, own: true })),
    ...builtIns.map(({ id, title }) => ({ id, title, own: false })),
  ].filter(({ id }) => !placed.includes(id));
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add widget</DialogTitle>
          <DialogDescription>It goes at the end of the page. You can move it from there.</DialogDescription>
        </DialogHeader>
        {onNew ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={onNew}>
              <Plus aria-hidden="true" />
              New widget
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onNewSql}>
              <Plus aria-hidden="true" />
              New SQL widget
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onAssistant}>
              Use an AI assistant
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground">To make another widget, delete one first.</p>
        )}
        {others.length === 0 ? (
          <p className="text-muted-foreground">Every widget is on this page.</p>
        ) : (
          <ul className="divide-y divide-border">
            {others.map(({ id, title, own }) => (
              <li key={id} className="space-y-2 py-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 font-medium wrap-break-word">{title}</span>
                  <span className="flex shrink-0 gap-2">
                    {own && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${title}`}
                        onClick={() => setDeleting({ id, title })}
                      >
                        Delete
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Add ${title}`}
                      onClick={() => onAdd(id)}
                    >
                      Add
                    </Button>
                  </span>
                </div>
                <LazyPreview draw={() => preview(id)} />
              </li>
            ))}
          </ul>
        )}
        {deleting && (
          <ConfirmDialog
            title={`Delete ${deleting.title}?`}
            detail="It is removed from every page. Transactions are not affected."
            action="Delete widget"
            onConfirm={() => onDelete(deleting.id)}
            onClose={() => setDeleting(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
