import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import Panel from './Panel.tsx';

/** Stands out from everything around it. Only for what someone must not miss. */
export default function Caution({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <Panel
      title={
        <span className="flex items-center gap-2.5 text-lg text-warning">
          <Icon aria-hidden="true" className="size-6 shrink-0" />
          {title}
        </span>
      }
      className="border-2 border-warning bg-warning/10"
    >
      {children}
    </Panel>
  );
}
