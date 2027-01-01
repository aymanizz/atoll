import type { ComponentProps, ReactNode } from 'react';
import { EditBar, Sidebar, TabBar, TopBar } from '@/components/Navigation';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** The navigation around every page. */
export default function Shell({ children, ...navigation }: ComponentProps<typeof Sidebar> & { children: ReactNode }) {
  const { accountFilter, amountsHidden, onToggleAmounts, onRefresh, refreshing, fetchedAt, ...others } = navigation;
  const { editing, onToggleEditing, onAddPage, onEditMenu, ...pages } = others;
  return (
    <TooltipProvider delay={300}>
      <div
        data-slot="sidebar-wrapper"
        className="min-h-screen antialiased lg:grid lg:grid-cols-[calc(14rem+var(--safe-left))_minmax(0,1fr)]"
      >
        <TopBar
          accountFilter={accountFilter}
          amountsHidden={amountsHidden}
          onToggleAmounts={onToggleAmounts}
          onRefresh={onRefresh}
          refreshing={refreshing}
          fetchedAt={fetchedAt}
        />
        <Sidebar {...navigation} />
        <main
          data-slot="sidebar-inset"
          className={cn(
            'w-full max-w-7xl pt-4 pr-[calc(1rem+var(--safe-right))] pb-[calc(6rem+var(--safe-bottom))] pl-[calc(1rem+var(--safe-left))] lg:pt-[calc(1.75rem+var(--safe-top))] lg:pr-[calc(2.5rem+var(--safe-right))] lg:pb-[calc(3rem+var(--safe-bottom))] lg:pl-10',
            // Leaves room for the buttons above the tab bar.
            editing && 'max-lg:pb-[calc(10rem+var(--safe-bottom))]',
          )}
        >
          {children}
        </main>
        {editing && (
          <EditBar editing={editing} onToggleEditing={onToggleEditing} onAddPage={onAddPage} onEditMenu={onEditMenu} />
        )}
        <TabBar editing={editing} onToggleEditing={onToggleEditing} {...pages} />
      </div>
    </TooltipProvider>
  );
}
