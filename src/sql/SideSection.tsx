import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A section beside the query. Where it is under the query instead, it starts closed. */
export default function SideSection({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 py-2 text-left focus-visible:outline-2 lg:hidden"
        >
          {title}
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        <span className="hidden lg:inline">{title}</span>
      </h2>
      <div id={id} className={`mt-2 lg:block ${open ? '' : 'hidden'}`}>
        {children}
      </div>
    </section>
  );
}
