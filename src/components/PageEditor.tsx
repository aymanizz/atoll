import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, useId } from 'react';
import { DndContext, DragOverlay, type Announcements } from '@dnd-kit/core';
import { SortableContext, useSortable } from '@dnd-kit/sortable';
import { GripVertical, Pencil, Plus, X } from 'lucide-react';
import AddWidget from '@/components/AddWidget';
import ConfirmDialog from '@/components/ConfirmDialog';
import { DragChip, MoveButtons } from '@/components/DragParts';
import NameDialog from '@/components/NameDialog';
import PageDialog from '@/components/PageDialog';
import type { SqlWidgetFormProps } from '@/components/SqlWidgetForm';
import WidgetPreview from '@/components/WidgetPreview';
import WidgetForm, { type WidgetFormProps } from '@/components/WidgetForm';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  maxPageItems,
  maxWidgets,
  type PageIcon,
  type PageItem,
  type Settings,
  type SqlWidgetRule,
  type WidgetRule,
  type WidgetWidth,
  type SqlFilter,
} from '../../shared/settings.ts';
import { findBuiltIn, moveItem, resizeItem } from '../page-layout.ts';
import { collisions, findItem, stayInPlace, useDragSensors, useKeptFocus } from '../use-drag.ts';
import { widgetTitle, type Widgets } from '../widgets.ts';

const AssistantWidget = lazy(() => import('@/components/AssistantWidget'));
const SqlWidgetForm = lazy(() => import('@/components/SqlWidgetForm'));

export interface PageCell extends PageItem {
  title: string;
  /** Null when there is nothing to show now. */
  content: ReactNode;
}

/** What can be changed about a page. Each change is saved at once. */
export interface PageChanges {
  onItemsChange: (items: PageItem[]) => void;
  /** Saves a widget that the user made. A new one goes on the page too. */
  onSaveWidget: (id: string, rule: WidgetRule) => void;
  /** Takes it off every page. */
  onDeleteWidget: (id: string) => void;
  form: WidgetFormProps;
  /** Widgets made from queries. */
  sql: {
    widgets: Settings['sqlWidgets'];
    form: Omit<SqlWidgetFormProps, 'fits'>;
    fits: (id: string, rule: SqlWidgetRule) => boolean;
    /** A new one goes on the page too. */
    onSave: (id: string, rule: SqlWidgetRule) => void;
  };
  /** Where filters that SQL widgets have in common are. Left out when fewer than two have filters. */
  filters?: {
    shared: boolean;
    /** Those they have in common, as the top of the page shows them. */
    common: SqlFilter[];
    onChange: (shared: boolean) => void;
    onShowLabel: (name: string, shown: boolean) => void;
  };
  /** How many widgets the user made, of every kind. */
  widgetCount: number;
  /** Where the JSON schema of widgets is. Null when there is no site that has it. */
  widgetSchema: string | null;
  /** Left out for a page without an original layout. */
  onReset?: () => void;
  /** Left out for the Overview. */
  own?: { name: string; icon?: PageIcon; onEdit: (name: string, icon: PageIcon) => void; onDelete: () => void };
}

const widths: { value: WidgetWidth; label: string }[] = [
  { value: 'half', label: 'Half' },
  { value: 'full', label: 'Full' },
];

const filterPlaces: { value: 'widgets' | 'page'; label: string }[] = [
  { value: 'widgets', label: 'In each widget' },
  { value: 'page', label: 'At the top' },
];

/** The widgets on a page with controls to move, resize, add and remove them. */
export default function PageEditor({
  cells,
  cellOf,
  widgets,
  onItemsChange,
  onSaveWidget,
  onDeleteWidget,
  form,
  sql,
  filters,
  widgetCount,
  widgetSchema,
  onReset,
  own,
}: PageChanges & {
  cells: PageCell[];
  /** Draws any widget as it would be on this page. */
  cellOf: (item: PageItem) => PageCell;
  widgets: Widgets;
}) {
  const labelId = useId();
  const [dragged, setDragged] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The widget open in the form. Its ID is null for a new one, which can start from one that was pasted. */
  const [making, setMaking] = useState<{ id: string | null; start?: WidgetRule } | null>(null);
  /** The same for one made from queries. */
  const [querying, setQuerying] = useState<{ id: string; isNew: boolean; start?: SqlWidgetRule } | null>(null);
  const [asking, setAsking] = useState(false);
  /** The subheading being written. Null for a new one. */
  const [writing, setWriting] = useState<{ item: PageItem | null } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [status, setStatus] = useState('');
  const grid = useRef<HTMLUListElement>(null);
  const keepFocus = useKeptFocus(grid);
  /** A widget just added at the end, which may be out of sight. */
  const [added, setAdded] = useState<string | null>(null);
  const sensors = useDragSensors();
  const items = cells.map(({ title: _, content: __, ...item }): PageItem => item);
  const titleOf = (id: string | number) => cells.find(cell => cell.id === id)?.title ?? 'Widget';
  const placeOf = (id: string | number) => `${items.findIndex(item => item.id === id) + 1} of ${items.length}`;

  useEffect(() => {
    if (added === null) return;
    // Waits for the dialog to close, which puts the focus back at the top of the page.
    const timer = setTimeout(() => {
      const cell = findItem(grid.current!, added);
      cell?.scrollIntoView({ block: 'center' });
      cell?.querySelector<HTMLButtonElement>('[data-control="drag"]')?.focus({ preventScroll: true });
      setAdded(null);
    }, 200);
    return () => clearTimeout(timer);
  }, [added]);

  function step(id: string, by: -1 | 1) {
    const to = items.findIndex(item => item.id === id) + by;
    keepFocus(id, by);
    setStatus(`${titleOf(id)} moved to ${to + 1} of ${items.length}.`);
    onItemsChange(moveItem(items, id, to));
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}, ${placeOf(active.id)}.`,
    onDragOver: ({ over }) => (over ? `Over ${titleOf(over.id)}, ${placeOf(over.id)}.` : 'Not over a widget.'),
    onDragEnd: ({ active, over }) =>
      over ? `${titleOf(active.id)} moved to ${placeOf(over.id)}.` : `${titleOf(active.id)} was not moved.`,
    onDragCancel: ({ active }) => `${titleOf(active.id)} was not moved.`,
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={items.length >= maxPageItems} onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add widget
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={items.length >= maxPageItems}
          onClick={() => setWriting({ item: null })}
        >
          <Plus aria-hidden="true" />
          Add subheading
        </Button>
        {onReset && (
          <Button type="button" variant="outline" size="sm" onClick={() => setResetting(true)}>
            Reset layout
          </Button>
        )}
        {own && (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => setRenaming(true)}>
              Name and icon
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(true)}>
              Delete page
            </Button>
          </>
        )}
      </div>
      {filters && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-muted-foreground">Filters in common</span>
          <ToggleGroup
            label="Filters in common"
            options={filterPlaces}
            value={filters.shared ? 'page' : 'widgets'}
            onChange={place => filters.onChange(place === 'page')}
          />
          {filters.shared && filters.common.length === 0 && (
            <p className="text-[13px] text-muted-foreground">
              No two widgets have the same filter. Give their filters the same name and kind.
            </p>
          )}
          {filters.shared && filters.common.length > 0 && (
            <fieldset aria-label="Labels shown" className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-muted-foreground">Labels shown</span>
              {filters.common.map(({ name, label, hideLabel }) => (
                <label key={name} htmlFor={`${labelId}-${name}`} className="flex items-center gap-2">
                  <Checkbox
                    id={`${labelId}-${name}`}
                    checked={!hideLabel}
                    onCheckedChange={shown => filters.onShowLabel(name, shown)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {status}
      </p>
      {cells.length === 0 && (
        <p className="rounded-xl border border-dashed border-input p-8 text-center text-muted-foreground">
          This page is empty. Add a widget to start.
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              'Press Space or Enter to pick up a widget. Use the arrow keys to choose a place, Space or Enter to drop it there, and Escape to cancel.',
          },
        }}
        onDragStart={({ active }) => setDragged(String(active.id))}
        onDragCancel={() => setDragged(null)}
        onDragEnd={({ active, over }) => {
          setDragged(null);
          if (!over || over.id === active.id) return;
          onItemsChange(
            moveItem(
              items,
              String(active.id),
              items.findIndex(({ id }) => id === over.id),
            ),
          );
        }}
      >
        <SortableContext items={items} strategy={stayInPlace}>
          <ul ref={grid} className="grid gap-4 @4xl:grid-cols-2">
            {cells.map((cell, index) => (
              <EditedWidget
                key={cell.id}
                cell={cell}
                first={index === 0}
                last={index === cells.length - 1}
                onMove={by => step(cell.id, by)}
                onResize={width => onItemsChange(resizeItem(items, cell.id, width))}
                onEdit={
                  cell.heading
                    ? () => setWriting({ item: items[index] })
                    : Object.hasOwn(widgets, cell.id)
                      ? () => setMaking({ id: cell.id })
                      : Object.hasOwn(sql.widgets, cell.id)
                        ? () => setQuerying({ id: cell.id, isNew: false })
                        : undefined
                }
                onRemove={() => onItemsChange(items.filter(({ id }) => id !== cell.id))}
              />
            ))}
          </ul>
        </SortableContext>
        <DragOverlay>{dragged !== null && <DragChip title={titleOf(dragged)} />}</DragOverlay>
      </DndContext>
      {adding && (
        <AddWidget
          placed={items.map(({ id }) => id)}
          preview={id => cellOf({ id, width: 'full' }).content}
          custom={[
            ...Object.entries(widgets).map(([id, rule]) => ({
              id,
              title: widgetTitle(rule, form.source.categoryNames),
            })),
            ...Object.entries(sql.widgets).map(([id, { name }]) => ({ id, title: name })),
          ]}
          onNew={
            widgetCount < maxWidgets
              ? () => {
                  setAdding(false);
                  setMaking({ id: null });
                }
              : undefined
          }
          onNewSql={() => {
            setAdding(false);
            setQuerying({ id: crypto.randomUUID(), isNew: true });
          }}
          onAssistant={() => {
            setAdding(false);
            setAsking(true);
          }}
          onDelete={onDeleteWidget}
          onAdd={id => {
            onItemsChange([...items, { id, width: findBuiltIn(id)?.width ?? 'half' }]);
            setAdding(false);
            setAdded(id);
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {asking && (
        <Suspense>
          <AssistantWidget
            categories={form.categoryOptions}
            schema={widgetSchema}
            onRead={widget => {
              setAsking(false);
              if (widget.kind === 'form') setMaking({ id: null, start: widget.rule });
              else setQuerying({ id: crypto.randomUUID(), isNew: true, start: widget.rule });
            }}
            onClose={() => setAsking(false)}
          />
        </Suspense>
      )}
      {making && (
        <WidgetForm
          {...form}
          rule={making.id === null ? (making.start ?? null) : widgets[making.id]}
          isNew={making.id === null}
          onSave={rule => {
            const id = making.id ?? crypto.randomUUID();
            onSaveWidget(id, rule);
            if (making.id === null) setAdded(id);
          }}
          onClose={() => setMaking(null)}
        />
      )}
      {querying && (
        <Suspense>
          <SqlWidgetForm
            {...sql.form}
            rule={querying.isNew ? (querying.start ?? null) : sql.widgets[querying.id]}
            isNew={querying.isNew}
            fits={rule => sql.fits(querying.id, rule)}
            onSave={rule => {
              sql.onSave(querying.id, rule);
              if (querying.isNew) setAdded(querying.id);
            }}
            onClose={() => setQuerying(null)}
          />
        </Suspense>
      )}
      {writing && (
        <NameDialog
          title={writing.item ? 'Edit subheading' : 'Add subheading'}
          detail="It separates the widgets after it from those before."
          label="Subheading"
          name={writing.item?.heading}
          description={writing.item?.description ?? ''}
          action={writing.item ? 'Save' : 'Add subheading'}
          onSave={(heading, description) => {
            const id = writing.item?.id ?? crypto.randomUUID();
            const next: PageItem = { id, width: 'full', heading, ...(description && { description }) };
            onItemsChange(writing.item ? items.map(item => (item.id === id ? next : item)) : [...items, next]);
            if (!writing.item) setAdded(id);
          }}
          onClose={() => setWriting(null)}
        />
      )}
      {own && renaming && (
        <PageDialog
          title="Name and icon"
          detail="They appear in the menu on every device."
          name={own.name}
          icon={own.icon}
          action="Save"
          onSave={own.onEdit}
          onClose={() => setRenaming(false)}
        />
      )}
      {own && deleting && (
        <ConfirmDialog
          title={`Delete ${own.name}?`}
          detail="Its layout is lost. Widgets that you made stay under Add widget on other pages."
          action="Delete page"
          onConfirm={own.onDelete}
          onClose={() => setDeleting(false)}
        />
      )}
      {resetting && onReset && (
        <ConfirmDialog
          title="Reset layout?"
          detail="The Overview goes back to its original widgets, order and sizes. Widgets that you made stay under Add widget."
          action="Reset layout"
          onConfirm={onReset}
          onClose={() => setResetting(false)}
        />
      )}
    </>
  );
}

function EditedWidget({
  cell: { id, title, width, content, heading, description },
  first,
  last,
  onMove,
  onResize,
  onEdit,
  onRemove,
}: {
  cell: PageCell;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  onResize: (width: WidgetWidth) => void;
  /** Left out for a built-in widget. */
  onEdit?: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging, isOver, activeIndex, overIndex } =
    useSortable({ id });
  // Dropping puts the widget where this one is, and moves this one towards the gap.
  const edge = !isOver || isDragging ? '' : activeIndex > overIndex ? 'before:-top-2.5' : 'before:-bottom-2.5';
  return (
    <li
      ref={setNodeRef}
      data-item={id}
      className={`relative flex min-w-0 flex-col rounded-xl border border-dashed border-input p-2 ${width === 'full' ? '@4xl:col-span-2' : ''} ${isDragging ? 'opacity-40' : ''} ${edge && `before:absolute before:inset-x-0 before:h-1 before:rounded-full before:bg-link ${edge}`}`}
    >
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 pb-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          data-control="drag"
          aria-label={`Move ${title}`}
          className="flex min-h-9 min-w-32 flex-1 cursor-grab touch-manipulation items-center gap-2 rounded-md px-1.5 text-left font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GripVertical aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{title}</span>
        </button>
        <span className="flex items-center gap-1">
          {onEdit && (
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${title}`} onClick={onEdit}>
              <Pencil aria-hidden="true" />
            </Button>
          )}
          <MoveButtons title={title} first={first} last={last} onMove={onMove} />
          {/* Every widget fills the width of a narrow screen, and a subheading that of any. */}
          {!heading && (
            <span className="hidden @4xl:block">
              <ToggleGroup label={`Width of ${title}`} options={widths} value={width} onChange={onResize} />
            </span>
          )}
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${title}`} onClick={onRemove}>
            <X aria-hidden="true" />
          </Button>
        </span>
      </div>
      {heading ? (
        description && (
          <p className="px-1.5 pb-1 wrap-break-word whitespace-pre-line text-muted-foreground">{description}</p>
        )
      ) : (
        // Shortened, so that there is less to drag past.
        <WidgetPreview className="max-h-56">{content}</WidgetPreview>
      )}
    </li>
  );
}
