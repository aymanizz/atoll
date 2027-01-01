import { Fragment, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import {
  CalendarDays,
  Check,
  Database,
  Ellipsis,
  Eye,
  EyeOff,
  House,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Settings,
  SlidersHorizontal,
  Store,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { pageIconDetails } from '@/components/page-icons';
import ThemeControl, { useAppearance } from '@/components/ThemeControl';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { markPaths, productName } from '../../shared/brand.ts';
import type { View } from '../../shared/views.ts';
import type { MenuGroup, PageIcon } from '../../shared/settings.ts';
import { formatTime } from '../format.ts';
import { barPages } from '../menu.ts';

export const viewTitles: Record<View, string> = {
  overview: 'Overview',
  month: 'Month',
  trends: 'Trends',
  recurring: 'Recurring',
  merchants: 'Merchants',
  transactions: 'Transactions',
  page: 'Page',
  sql: 'SQL',
  settings: 'Settings',
};

const viewIcons: Record<View, LucideIcon> = {
  overview: House,
  month: CalendarDays,
  trends: TrendingUp,
  recurring: Repeat,
  merchants: Store,
  transactions: List,
  page: LayoutGrid,
  sql: Database,
  settings: Settings,
};

/** A page that the user made. */
export interface NavigationPage {
  id: string;
  name: string;
  icon?: PageIcon;
  /** The address that opening it leads to. */
  href: string;
  active: boolean;
}

interface NavigationProps {
  view: View;
  /** The address that opening a page leads to. */
  viewUrl: (view: View) => string;
  onOpenView: (view: View) => void;
  /** The pages to list, in order. Settings is always there. */
  menu: MenuGroup[];
  /** Those that the user made. */
  pages: NavigationPage[];
  onOpenPage: (id: string) => void;
  /** Marks Settings, where the update is. */
  updateAvailable?: boolean;
}

/** One page in the menu. */
interface NavigationLink {
  id: string;
  label: string;
  icon: LucideIcon;
  href: string;
  active: boolean;
  onOpen: () => void;
}

type LinkSource = Pick<NavigationProps, 'view' | 'viewUrl' | 'onOpenView' | 'menu' | 'pages' | 'onOpenPage'>;

/** The groups of the menu with something in them. */
function menuLinks({ view, viewUrl, onOpenView, menu, pages, onOpenPage }: LinkSource) {
  const linkTo = (id: string): NavigationLink => {
    const page = pages.find(own => own.id === id);
    if (page) {
      const { name, icon, href, active } = page;
      return {
        id,
        label: name,
        icon: icon ? pageIconDetails[icon].icon : viewIcons.page,
        href,
        active,
        onOpen: () => onOpenPage(id),
      };
    }
    const own = id as View;
    return {
      id,
      label: viewTitles[own],
      icon: viewIcons[own],
      href: viewUrl(own),
      active: view === own,
      onOpen: () => onOpenView(own),
    };
  };
  return menu
    .map(({ id, name, items }) => ({ id, name, links: items.map(linkTo) }))
    .filter(({ links }) => links.length > 0);
}

/** Settings, which is always last. */
const settingsLink = ({ view, viewUrl, onOpenView, updateAvailable }: NavigationProps) => ({
  icon: viewIcons.settings,
  label: viewTitles.settings,
  marked: updateAvailable,
  active: view === 'settings',
  href: viewUrl('settings'),
  onOpen: () => onOpenView('settings'),
});

/** Opens a link in place, unless it was asked to open in a new tab or window. */
function openInPlace(event: MouseEvent, open: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  open();
}

export interface AmountsProps {
  amountsHidden: boolean;
  onToggleAmounts: () => void;
}

interface RefreshProps {
  /** Left out while there is nothing to refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** When the data was last updated. */
  fetchedAt?: string | null;
}

export interface EditingProps {
  /** Whether pages and the menu can be changed. */
  editing?: boolean;
  /** Left out until the settings arrive. */
  onToggleEditing?: () => void;
  /** Left out while there can be no more pages. */
  onAddPage?: () => void;
  onEditMenu?: () => void;
}

interface AccountFilterProps {
  /** Chooses the account that every page covers. */
  accountFilter: ReactNode;
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5 font-heading text-base font-semibold">
      <span className="flex size-7 items-center justify-center rounded-icon-md bg-brand text-brand-foreground">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-5 fill-none stroke-current stroke-3"
          strokeLinecap="round"
        >
          {markPaths.map(path => (
            <path key={path} d={path} />
          ))}
        </svg>
      </span>
      {productName}
    </div>
  );
}

/** Names an icon when it is pointed at or focused. */
function IconTooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function AmountsToggle({ amountsHidden, onToggleAmounts }: AmountsProps) {
  return (
    <IconTooltip label={amountsHidden ? 'Show monetary values' : 'Hide monetary values'}>
      <Button
        type="button"
        variant={amountsHidden ? 'secondary' : 'ghost'}
        size="icon"
        aria-label="Hide monetary values"
        aria-pressed={amountsHidden}
        onClick={onToggleAmounts}
      >
        {amountsHidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </IconTooltip>
  );
}

function RefreshButton({ onRefresh, refreshing = false, fetchedAt }: RefreshProps) {
  if (!onRefresh) return null;
  return (
    <IconTooltip label={fetchedAt ? `Refresh. Updated ${formatTime(fetchedAt)}` : 'Refresh'}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={refreshing ? 'Refreshing' : 'Refresh'}
        disabled={refreshing}
        onClick={onRefresh}
      >
        <RefreshCw aria-hidden="true" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
      </Button>
    </IconTooltip>
  );
}

function EditToggle({ editing = false, onToggleEditing }: EditingProps) {
  if (!onToggleEditing) return null;
  return (
    <IconTooltip label={editing ? 'Finish editing' : 'Edit pages and menu'}>
      <Button
        type="button"
        variant={editing ? 'default' : 'ghost'}
        size="icon"
        aria-label="Edit pages and menu"
        aria-pressed={editing}
        onClick={onToggleEditing}
      >
        {editing ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
      </Button>
    </IconTooltip>
  );
}

function UpdateDot({ className }: { className: string }) {
  return (
    <span className={cn('size-2 rounded-full bg-link', className)}>
      <span className="sr-only">Update available</span>
    </span>
  );
}

function NavItem({
  icon: Icon,
  label,
  marked = false,
  active,
  href,
  onOpen,
}: {
  icon: LucideIcon;
  label: string;
  /** Shows that an update is available. */
  marked?: boolean;
  active: boolean;
  href: string;
  onOpen: () => void;
}) {
  return (
    <a
      href={href}
      data-slot="sidebar-menu-button"
      aria-current={active ? 'page' : undefined}
      onClick={event => openInPlace(event, onOpen)}
      className="group flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-sidebar-accent aria-[current]:font-medium aria-[current]:text-foreground lg:h-9"
    >
      <Icon aria-hidden="true" className="size-4 group-aria-[current]:text-link" />
      <span className="min-w-0 truncate">{label}</span>
      {marked && <UpdateDot className="relative ml-auto" />}
    </a>
  );
}

function GroupName({ className, children }: { className: string; children: ReactNode }) {
  return <p className={cn('truncate px-2.5 text-xs text-muted-foreground', className)}>{children}</p>;
}

/** Something to do with the menu itself, listed after its pages. */
function MenuAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-slot="sidebar-menu-button"
      onClick={onClick}
      className="flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:h-9"
    >
      <Icon aria-hidden="true" className="size-4" />
      {label}
    </button>
  );
}

/** Desktop navigation. */
export function Sidebar({
  accountFilter,
  amountsHidden,
  onToggleAmounts,
  onRefresh,
  refreshing,
  fetchedAt,
  editing,
  onToggleEditing,
  onAddPage,
  onEditMenu,
  ...navigation
}: NavigationProps & AccountFilterProps & AmountsProps & RefreshProps & EditingProps) {
  const appearance = useAppearance();
  return (
    <aside
      data-slot="sidebar"
      className="sticky top-0 hidden h-screen flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar pt-[calc(1.25rem+var(--safe-top))] pr-3 pb-[calc(1rem+var(--safe-bottom))] pl-[calc(0.75rem+var(--safe-left))] text-sidebar-foreground lg:flex"
    >
      <div className="px-2 pb-5">
        <Brand />
      </div>
      {accountFilter && <div className="pb-4">{accountFilter}</div>}
      <nav aria-label="Main" className="flex shrink-0 grow flex-col pb-3">
        <div className="space-y-0.5 pb-4">
          {menuLinks(navigation).map(({ id, name, links }) => (
            <Fragment key={id}>
              {name && <GroupName className="pt-6 pb-1.5">{name}</GroupName>}
              {links.map(link => (
                <NavItem key={link.id} {...link} />
              ))}
            </Fragment>
          ))}
          {editing && (
            <div className="pt-4">
              {onAddPage && <MenuAction icon={Plus} label="Add a page" onClick={onAddPage} />}
              {onEditMenu && <MenuAction icon={SlidersHorizontal} label="Edit menu" onClick={onEditMenu} />}
            </div>
          )}
        </div>
        <div className="mt-auto">
          <NavItem {...settingsLink(navigation)} />
        </div>
      </nav>
      <div className="border-t border-sidebar-border px-2.5 pt-3.5">
        <div className="-mx-2 flex items-center gap-1">
          <RefreshButton onRefresh={onRefresh} refreshing={refreshing} fetchedAt={fetchedAt} />
          <AmountsToggle amountsHidden={amountsHidden} onToggleAmounts={onToggleAmounts} />
          <IconTooltip label={appearance.label}>
            <ThemeControl />
          </IconTooltip>
          <EditToggle editing={editing} onToggleEditing={onToggleEditing} />
        </div>
      </div>
    </aside>
  );
}

/** Phone and tablet header. */
export function TopBar({
  accountFilter,
  amountsHidden,
  onToggleAmounts,
  ...refresh
}: AccountFilterProps & AmountsProps & RefreshProps) {
  return (
    <header
      data-slot="top-bar"
      className="sticky top-0 z-20 flex h-[calc(3.25rem+var(--safe-top))] items-center justify-between gap-2 border-b border-sidebar-border bg-sidebar pt-(--safe-top) pr-[calc(0.5rem+var(--safe-right))] pl-[calc(1rem+var(--safe-left))] lg:hidden"
    >
      <Brand />
      <div className="flex min-w-0 items-center gap-1">
        {accountFilter && <div className="w-34 min-w-0">{accountFilter}</div>}
        <RefreshButton {...refresh} />
        <AmountsToggle amountsHidden={amountsHidden} onToggleAmounts={onToggleAmounts} />
      </div>
    </header>
  );
}

/** What the sidebar offers while editing, above the tab bar of a phone or tablet. */
export function EditBar({ editing, onToggleEditing, onAddPage, onEditMenu }: EditingProps) {
  return (
    <div
      data-slot="edit-bar"
      className="fixed right-[calc(1rem+var(--safe-right))] bottom-[calc(5rem+var(--safe-bottom))] left-[calc(1rem+var(--safe-left))] z-20 mx-auto flex max-w-sm gap-2 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-lg lg:hidden"
    >
      {onAddPage && (
        <Button type="button" variant="outline" className="flex-1" onClick={onAddPage}>
          <Plus aria-hidden="true" className="max-[22rem]:hidden" />
          Add a page
        </Button>
      )}
      <Button type="button" variant="outline" className="flex-1" onClick={onEditMenu}>
        <SlidersHorizontal aria-hidden="true" className="max-[22rem]:hidden" />
        Edit menu
      </Button>
      <EditToggle editing={editing} onToggleEditing={onToggleEditing} />
    </div>
  );
}

const tabClass =
  'flex flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current]:font-medium aria-[current]:text-foreground [&_svg]:size-5 aria-[current]:[&_svg]:text-link';

/** Phone and tablet navigation. Pages that are not in the bar are under More. */
export function TabBar({
  editing,
  onToggleEditing,
  ...navigation
}: NavigationProps & Pick<EditingProps, 'editing' | 'onToggleEditing'>) {
  const { updateAvailable } = navigation;
  const appearance = useAppearance();
  const [moreOpen, setMoreOpen] = useState(false);
  const groups = menuLinks(navigation);
  const tabs = barPages(navigation.menu);
  const tabLinks = groups.flatMap(({ links }) => links).filter(({ id }) => tabs.includes(id));
  const more = groups
    .map(group => ({ ...group, links: group.links.filter(({ id }) => !tabs.includes(id)) }))
    .filter(({ links }) => links.length > 0);
  const settings = settingsLink(navigation);
  /** Closes the list before opening something from it. */
  const from = (open: () => void) => () => {
    setMoreOpen(false);
    open();
  };
  return (
    <nav
      data-slot="tab-bar"
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(4rem+var(--safe-bottom))] auto-cols-[minmax(0,1fr)] grid-flow-col border-t border-border bg-card pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left) lg:hidden"
    >
      {tabLinks.map(({ id, icon: Icon, label, href, active, onOpen }) => (
        <a
          key={id}
          href={href}
          aria-current={active ? 'page' : undefined}
          onClick={event => openInPlace(event, onOpen)}
          className={tabClass}
        >
          <Icon aria-hidden="true" />
          <span className="max-w-full truncate">{label}</span>
        </a>
      ))}
      <Popover open={moreOpen} onOpenChange={setMoreOpen}>
        <PopoverTrigger
          className={tabClass}
          aria-current={
            settings.active || more.some(({ links }) => links.some(({ active }) => active)) ? 'true' : undefined
          }
        >
          <span className="relative">
            <Ellipsis aria-hidden="true" />
            {updateAvailable && <UpdateDot className="absolute -top-0.5 -right-1.5" />}
          </span>
          More
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          aria-label="More"
          className="max-h-(--available-height) gap-3 overflow-y-auto p-3"
        >
          {more.length > 0 && (
            <div className="border-b border-border pb-3">
              {more.map(({ id, name, links }) => (
                <Fragment key={id}>
                  {name && <GroupName className="pt-3 pb-1">{name}</GroupName>}
                  {links.map(link => (
                    <NavItem key={link.id} {...link} onOpen={from(link.onOpen)} />
                  ))}
                </Fragment>
              ))}
            </div>
          )}
          <div>
            {onToggleEditing && (
              <MenuAction
                icon={editing ? Check : Pencil}
                label={editing ? 'Finish editing' : 'Edit pages and menu'}
                onClick={from(onToggleEditing)}
              />
            )}
            <NavItem {...settings} onOpen={from(settings.onOpen)} />
          </div>
          <div className="border-t border-border pt-3">
            <MenuAction {...appearance} />
          </div>
        </PopoverContent>
      </Popover>
    </nav>
  );
}
