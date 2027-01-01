/** Separates the widgets after it from those before. */
export default function Subheading({ title, description }: { title: string; description?: string }) {
  return (
    // Without a line at the top of the page, where there is nothing to separate.
    <div className="mt-2 border-t border-border pt-5 group-first/cell:mt-0 group-first/cell:border-t-0 group-first/cell:pt-0">
      <h2 className="font-heading text-lg font-semibold tracking-tight wrap-break-word">{title}</h2>
      {description && (
        <p className="mt-0.5 max-w-[62ch] wrap-break-word whitespace-pre-line text-muted-foreground">{description}</p>
      )}
    </div>
  );
}
