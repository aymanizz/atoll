import type { ReactNode } from 'react';

/** A choice in a form, beside its name. */
export default function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-28 shrink-0 text-muted-foreground max-sm:w-full">{label}</span>
      {children}
    </div>
  );
}
