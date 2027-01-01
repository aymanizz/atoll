import type { ReactNode } from 'react';
import Panel from '@/components/Panel';

/** What every widget that the user made has around it, in a card or straight on the page. */
export default function WidgetFrame({
  title,
  action,
  scope = [],
  description,
  controls,
  plain,
  leads,
  children,
}: {
  title: string;
  action?: ReactNode;
  /** What it covers, such as its period. Empty parts are left out. */
  scope?: (string | null)[];
  description?: string;
  /** Changes what it shows. In the top right corner when there is room, or else under the title. */
  controls?: ReactNode;
  plain?: boolean;
  /** Puts the contents straight under the title when it is on the page. */
  leads: boolean;
  children: ReactNode;
}) {
  const covers = scope.filter(Boolean).join(' · ');
  const details = (covers || description) && (
    <>
      {covers && <p className="text-[13px] text-muted-foreground">{covers}</p>}
      {description && (
        <p className="mt-1 max-w-[62ch] wrap-break-word whitespace-pre-line text-muted-foreground">{description}</p>
      )}
    </>
  );
  const corner = controls ? (
    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      {controls}
      {action}
    </div>
  ) : (
    action
  );
  if (!plain) {
    return (
      <Panel title={title} action={corner}>
        {details && <div className="-mt-2.5 mb-2.5">{details}</div>}
        {children}
      </Panel>
    );
  }
  return (
    <section className="pb-1">
      <div
        className={`flex flex-wrap justify-between gap-x-4 gap-y-2 ${controls ? 'mb-2 items-center' : 'items-baseline'}`}
      >
        <h2 className={leads ? 'text-muted-foreground' : 'text-base font-semibold'}>{title}</h2>
        {corner}
      </div>
      {leads && children}
      {details ? (
        <div className={leads ? 'mt-1' : 'mb-3'}>{details}</div>
      ) : (
        !leads && <div aria-hidden="true" className="h-3" />
      )}
      {!leads && children}
    </section>
  );
}
