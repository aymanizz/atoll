import { productName } from '../shared/brand.ts';

/** Says that the figures are made up. It stays at the top of every page. */
export default function DemoBar({ siteUrl }: { siteUrl: string }) {
  return (
    <aside
      aria-label="Demo"
      className="flex h-[calc(2.5rem+var(--safe-top))] items-center gap-2 bg-foreground pt-(--safe-top) pr-[calc(0.5rem+var(--safe-right))] pl-[calc(1rem+var(--safe-left))] text-xs text-background sm:text-sm lg:pr-[calc(0.75rem+var(--safe-right))] lg:pl-[calc(1.25rem+var(--safe-left))]"
    >
      <p className="min-w-0 truncate">
        <strong className="font-semibold">Demo mode:</strong> changes stay in your browser
      </p>
      {siteUrl && (
        <a href={siteUrl} className="ml-auto shrink-0 px-2 py-1 font-medium underline underline-offset-4">
          Get <span className="hidden sm:inline">your own </span>
          {productName}
        </a>
      )}
    </aside>
  );
}
