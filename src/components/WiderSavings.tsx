import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A card that counts every account, behind a button while only one is in view. */
export default function WiderSavings({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        data-slot="card"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left text-card-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div id={id} hidden={!open} className="mt-4">
        {children}
      </div>
    </div>
  );
}
