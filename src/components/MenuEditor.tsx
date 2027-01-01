import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, DragOverlay, type Announcements } from '@dnd-kit/core';
import { SortableContext, useSortable } from '@dnd-kit/sortable';
import { Eye, EyeOff, GripVertical, Pencil, Plus, X } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { DragChip, MoveButtons } from '@/components/DragParts';
import NameDialog from '@/components/NameDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { maxMenuGroups, type MenuGroup } from '../../shared/settings.ts';
import { dropOnRow, menuRows, moveGroup, moveToRow, removeGroup, shownMenu } from '../menu.ts';
import { collisions, stayInPlace, useDragSensors, useKeptFocus } from '../use-drag.ts';

/** Puts the pages of the menu in order and in groups. Each change is saved at once. */
export default function MenuEditor({
  groups,
  hidden,
  pageName,
  onChange,
  onHide,
  onReset,
  onClose,
}: {
  groups: MenuGroup[];
  /** Pages left out of the menu. */
  hidden: string[] | undefined;
  pageName: (id: string) => string;
  onChange: (groups: MenuGroup[]) => void;
  onHide: (hidden: string[]) => void;
  /** Left out while the menu is as it started. */
  onReset?: () => void;
  onClose: () => void;
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  /** The group being named. Its ID is null for a new one. */
  const [naming, setNaming] = useState<{ id: string | null } | null>(null);
  const [resetting, setResetting] = useState(false);
  const [status, setStatus] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const keepFocus = useKeptFocus(list);
  const sensors = useDragSensors();
  /** Whether Escape has just ended a drag, so that it does not also close the dialog. */
  const cancelled = useRef(false);

  const rows = menuRows(groups);
  const [main, ...others] = groups;
  const pages = groups.flatMap(({ items }) => items);
  const shown = shownMenu(groups, hidden).flatMap(({ items }) => items);
  const groupAt = (id: string) => others.find(group => group.id === id);
  const titleOf = (id: string | number) => groupAt(String(id))?.name ?? pageName(String(id));
  /** Where a page is, such as "2 of 7 in Home". */
  const describe = (menu: MenuGroup[], id: string) => {
    const group = menu.find(({ items }) => items.includes(id))!;
    return `${group.items.indexOf(id) + 1} of ${group.items.length}${group.name ? ` in ${group.name}` : ''}`;
  };

  function move(id: string, by: -1 | 1) {
    const isGroup = groupAt(id) !== undefined;
    const next = isGroup ? moveGroup(groups, id, by) : moveToRow(groups, id, rows.indexOf(id) + by);
    keepFocus(id, by);
    setStatus(isGroup ? `${titleOf(id)} moved.` : `${titleOf(id)} moved to ${describe(next, id)}.`);
    onChange(next);
  }

  function toggle(id: string) {
    const hide = shown.includes(id);
    setStatus(`${titleOf(id)} is ${hide ? 'hidden' : 'in the menu'}.`);
    onHide(pages.filter(page => (page === id ? hide : !shown.includes(page))));
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}, ${describe(groups, String(active.id))}.`,
    onDragOver: ({ over }) => (over ? `Over ${titleOf(over.id)}.` : 'Not over the menu.'),
    onDragEnd: ({ active, over }) => {
      const id = String(active.id);
      if (!over || over.id === id) return `${titleOf(id)} was not moved.`;
      return `${titleOf(id)} moved to ${describe(dropOnRow(groups, id, String(over.id)), id)}.`;
    },
    onDragCancel: ({ active }) => `${titleOf(active.id)} was not moved.`,
  };

  return (
    <Dialog open onOpenChange={open => !open && dragged === null && !cancelled.current && onClose()}>
      <DialogContent
        // The dialog would keep the arrow keys to itself.
        onKeyDown={event => dragged !== null && event.preventBaseUIHandler()}
        className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>Edit menu</DialogTitle>
          <DialogDescription>
            Drag pages into the order and groups you want, and hide any you do not use. On a phone, the first four shown
            are in the bar at the bottom.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={groups.length >= maxMenuGroups}
            onClick={() => setNaming({ id: null })}
          >
            <Plus aria-hidden="true" />
            Add a group
          </Button>
          {onReset && (
            <Button type="button" variant="outline" size="sm" onClick={() => setResetting(true)}>
              Reset menu
            </Button>
          )}
        </div>
        <p role="status" className="sr-only">
          {status}
        </p>
        <DndContext
          sensors={sensors}
          collisionDetection={collisions}
          accessibility={{
            announcements,
            screenReaderInstructions: {
              draggable:
                'Press Space or Enter to pick up a page. Use the arrow keys to choose a place, Space or Enter to drop it there, and Escape to cancel.',
            },
          }}
          onDragStart={({ active }) => setDragged(String(active.id))}
          onDragCancel={() => {
            setDragged(null);
            cancelled.current = true;
            setTimeout(() => {
              cancelled.current = false;
            });
          }}
          onDragEnd={({ active, over }) => {
            setDragged(null);
            if (over && over.id !== active.id) onChange(dropOnRow(groups, String(active.id), String(over.id)));
          }}
        >
          <SortableContext items={rows} strategy={stayInPlace}>
            <ul ref={list}>
              {rows.map((id, index) => {
                const group = groupAt(id);
                return group ? (
                  <GroupRow
                    key={id}
                    group={group}
                    first={group === others[0]}
                    last={group === others.at(-1)}
                    onMove={by => move(id, by)}
                    onRename={() => setNaming({ id })}
                    onRemove={() => {
                      setStatus(`${group.name} removed. Its pages are in the first group.`);
                      onChange(removeGroup(groups, id));
                    }}
                  />
                ) : (
                  <PageRow
                    key={id}
                    id={id}
                    title={pageName(id)}
                    hidden={!shown.includes(id)}
                    // The menu needs at least one page.
                    onToggle={shown.length === 1 && shown[0] === id ? undefined : () => toggle(id)}
                    first={index === 0}
                    last={index === rows.length - 1}
                    onMove={by => move(id, by)}
                  />
                );
              })}
            </ul>
          </SortableContext>
          {/* Outside the dialog, whose own position would shift it. */}
          {createPortal(
            <DragOverlay>{dragged !== null && <DragChip title={titleOf(dragged)} />}</DragOverlay>,
            document.body,
          )}
        </DndContext>
        {naming && (
          <NameDialog
            title={naming.id === null ? 'Add a group' : 'Rename group'}
            detail={
              naming.id === null ? 'It appears in the menu once it has a page.' : 'The new name appears in the menu.'
            }
            name={naming.id === null ? '' : groupAt(naming.id)?.name}
            action={naming.id === null ? 'Add group' : 'Rename'}
            onSave={name =>
              onChange(
                naming.id === null
                  ? [main, ...others, { id: crypto.randomUUID(), name, items: [] }]
                  : groups.map(group => (group.id === naming.id ? { ...group, name } : group)),
              )
            }
            onClose={() => setNaming(null)}
          />
        )}
        {resetting && onReset && (
          <ConfirmDialog
            title="Reset menu?"
            detail="Your groups are removed, hidden pages come back, and pages go back to their original order. Pages that you made are kept."
            action="Reset menu"
            onConfirm={onReset}
            onClose={() => setResetting(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface RowProps {
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
}

/** Shows where a page would go, when one is dragged over this row. */
function dropLine({ isOver, isDragging, below }: { isOver: boolean; isDragging: boolean; below: boolean }) {
  if (!isOver || isDragging) return '';
  const line = 'before:absolute before:inset-x-0 before:h-0.5 before:rounded-full before:bg-link';
  return `${line} ${below ? 'before:-bottom-px' : 'before:-top-px'}`;
}

function PageRow({
  id,
  title,
  hidden,
  onToggle,
  ...move
}: RowProps & { id: string; title: string; hidden: boolean; onToggle?: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging, isOver, activeIndex, overIndex } =
    useSortable({ id });
  const line = dropLine({ isOver, isDragging, below: activeIndex < overIndex });
  return (
    <li
      ref={setNodeRef}
      data-item={id}
      className={`relative flex items-center gap-1 ${isDragging ? 'opacity-40' : ''} ${line}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        data-control="drag"
        aria-label={`Move ${title}`}
        className="flex min-h-10 min-w-0 flex-1 cursor-grab touch-manipulation items-center gap-2 rounded-md px-1.5 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <GripVertical aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className={`min-w-0 truncate ${hidden ? 'text-muted-foreground line-through' : ''}`}>{title}</span>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${hidden ? 'Show' : 'Hide'} ${title}`}
        disabled={!onToggle}
        onClick={onToggle}
      >
        {hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
      <MoveButtons title={title} {...move} />
    </li>
  );
}

function GroupRow({
  group: { id, name, items },
  onRename,
  onRemove,
  ...move
}: RowProps & { group: MenuGroup; onRename: () => void; onRemove: () => void }) {
  // Pages can be dropped here, but a group moves with its buttons.
  const { setNodeRef, isOver, activeIndex, overIndex } = useSortable({ id, disabled: { draggable: true } });
  const line = dropLine({ isOver, isDragging: false, below: activeIndex < overIndex || items.length === 0 });
  return (
    <li ref={setNodeRef} data-item={id} className={`relative mt-3 border-t border-border pt-2 ${line}`}>
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate px-1.5 text-[13px] font-medium text-muted-foreground">{name}</h3>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Rename ${name}`} onClick={onRename}>
          <Pencil aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={onRemove}>
          <X aria-hidden="true" />
        </Button>
        <MoveButtons title={name} {...move} />
      </div>
      {items.length === 0 && <p className="px-1.5 py-2 text-muted-foreground">No pages yet. Drag one here.</p>}
    </li>
  );
}
