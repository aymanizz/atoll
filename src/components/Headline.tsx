import type { ReactNode } from 'react';

/** The page's main figure, a sentence of context and the figures behind it. */
export default function Headline({
  label,
  value,
  negative = false,
  compact = false,
  details,
  children,
}: {
  label: string;
  value: string;
  negative?: boolean;
  /** For a page that already has a more important figure. */
  compact?: boolean;
  details: { label: string; value: string; note: string }[];
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 pb-1 @3xl:flex-row @3xl:items-end @3xl:justify-between @3xl:gap-8">
      <div>
        <h2 className="text-muted-foreground">{label}</h2>
        <p
          className={`font-heading font-semibold tracking-tight ${compact ? 'text-2xl' : 'text-3xl sm:text-4xl'} ${negative ? 'text-destructive' : 'text-foreground'}`}
        >
          {value}
        </p>
        <div className="mt-1 max-w-[62ch] text-muted-foreground">{children}</div>
      </div>
      {details.length > 0 && (
        <dl className="flex @3xl:shrink-0">
          {details.map(detail => (
            <div
              key={detail.label}
              className="min-w-0 flex-auto border-l border-border px-3 first:border-l-0 first:pl-0 last:pr-0 sm:px-4 @3xl:px-7 @3xl:whitespace-nowrap @3xl:first:border-l @3xl:first:pl-7"
            >
              <dt className="text-[13px] text-muted-foreground">{detail.label}</dt>
              <dd
                className={`font-medium whitespace-nowrap ${details.length > 2 || compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'}`}
              >
                {detail.value}
              </dd>
              <dd className="text-[13px] text-muted-foreground">{detail.note}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
