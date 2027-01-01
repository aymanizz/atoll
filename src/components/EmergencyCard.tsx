import Panel from '@/components/Panel';
import PanelLink from '@/components/PanelLink';
import { describeCategories } from '../budgets.ts';
import { coverGoals, describeMonths, type EmergencyCover } from '../emergency.ts';
import type { FormatMoney } from '../format.ts';

const [start, enough] = coverGoals;

/** How long emergency savings would pay for essentials. */
export default function EmergencyCard({
  cover: { pots, saved, perMonth, categories, months, next },
  onOpenSettings,
  money,
}: {
  cover: EmergencyCover;
  onOpenSettings: () => void;
  money: FormatMoney;
}) {
  return (
    <Panel title="Emergency savings" action={<PanelLink onClick={onOpenSettings}>Change</PanelLink>}>
      <p className="font-heading text-2xl font-semibold tracking-tight">Covers {describeMonths(months)}</p>
      <p className="mt-1 text-muted-foreground">
        {money(saved)} in {pots.length === 1 ? pots[0].name : `${pots.length} pots`}, and essentials cost about{' '}
        {money(perMonth)} a month: {describeCategories({ covers: 'only', names: categories })}.
      </p>
      <div aria-hidden="true" data-slot="progress" className="relative mt-3 mb-1.5 h-2 rounded-sm bg-muted">
        <div
          data-slot="progress-indicator"
          className="h-full rounded-sm bg-cash-income"
          style={{ width: `${Math.min(1, months / enough) * 100}%` }}
        />
        <div className="absolute -inset-y-1 w-0.5 bg-foreground" style={{ left: `${(start / enough) * 100}%` }} />
      </div>
      <p className="text-[13px] text-muted-foreground">
        {next ? `${money(next.needed)} more would cover ${next.months} months. ` : `That is ${enough} months or more. `}
        Guides often suggest {start} to {enough} months, and the line marks {start}.
      </p>
    </Panel>
  );
}
