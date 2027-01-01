import type { CategoryComparison } from '../month-details.ts';
import type { FormatMoney } from '../format.ts';

const columns =
  'grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-3 @md:grid-cols-[6.5rem_minmax(0,1fr)_5.5rem_5.5rem]';

/** Categories by net spending beside what is usual. Choosing one opens its transactions. */
export default function CategoryComparisonList({
  categories,
  money,
  onOpenCategory,
}: {
  categories: CategoryComparison[];
  money: FormatMoney;
  onOpenCategory: (category: string) => void;
}) {
  if (categories.length === 0) return <p className="text-muted-foreground">No spending this month.</p>;
  const largest = Math.max(1, ...categories.map(({ amount, usual }) => Math.max(amount, usual ?? 0)));
  const toWidth = (amount: number) => `${(Math.max(0, amount) / largest) * 100}%`;
  const compared = categories.some(({ usual }) => usual !== null);

  return (
    <div className="@container">
      <div aria-hidden="true" className={`${columns} pb-1 text-xs text-muted-foreground`}>
        <span>Category</span>
        <span className="hidden @md:block" />
        <span className="text-right">Spent</span>
        <span className="text-right">{compared && 'Against usual'}</span>
      </div>
      <ul>
        {categories.map(({ name, amount, usual }) => {
          return (
            <li key={name}>
              <button
                type="button"
                title={`Show ${name} transactions`}
                onClick={() => onOpenCategory(name)}
                className={`${columns} group min-h-10 w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8.5`}
              >
                <span className="truncate underline-offset-4 group-hover:underline">{name}</span>
                <span aria-hidden="true" className="relative hidden h-4 items-center @md:flex">
                  <span
                    data-slot="progress-indicator"
                    className="h-2 rounded-sm bg-cash-spending"
                    style={{ width: toWidth(amount) }}
                  />
                  {usual !== null && usual > 0 && (
                    <span
                      className="absolute inset-y-0 w-0.5 -translate-x-full bg-foreground"
                      style={{ left: toWidth(usual) }}
                    />
                  )}
                </span>
                <span className="text-right">{money(amount)}</span>
                <span className="text-right text-muted-foreground">
                  {usual !== null && money(amount - usual, true)}
                  {usual !== null && <span className="sr-only"> against usual</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {compared && (
        <p aria-hidden="true" className="hidden items-center gap-1.5 pt-2 text-xs text-muted-foreground @md:flex">
          <span className="h-3 w-0.5 bg-foreground" />
          Usual
        </p>
      )}
    </div>
  );
}
