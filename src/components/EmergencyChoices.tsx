import DashboardSelect from '@/components/DashboardSelect';
import type { EmergencySettings } from '../../shared/settings.ts';
import type { Account } from '../../shared/snapshot.ts';
import { categorySet, describeCategories } from '../budgets.ts';
import { choosablePots, describeMonths, startingEssentials, type EmergencyCover } from '../emergency.ts';
import { categoryName, type CategoryNames } from '../readable-transactions.ts';

/** Chooses the pots kept for emergencies and the categories they would have to pay for. */
export default function EmergencyChoices({
  accounts,
  settings,
  cover,
  options,
  categoryNames,
  onChange,
}: {
  accounts: Account[];
  settings: EmergencySettings;
  /** Null until it can be worked out. */
  cover: EmergencyCover | null;
  /** Categories with spending, as imported. */
  options: { key: string; name: string }[];
  categoryNames: CategoryNames;
  onChange: (settings: EmergencySettings) => void;
}) {
  const pots = choosablePots(accounts);
  const several = new Set(pots.map(({ accountLabel }) => accountLabel)).size > 1;
  // A pot that was deleted in Monzo can no longer be chosen.
  const chosen = pots.filter(({ id }) => settings.pots?.includes(id));
  const essentials = settings.categories ?? startingEssentials;
  // A category without recent payments may be missing from the options.
  const missing = essentials.filter(key => !options.some(option => option.key === key));
  const items = [...options, ...missing.map(key => ({ key, name: categoryName(key, categoryNames) }))];

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3">
      <div className="min-w-40 flex-1">
        <p>
          <span className="font-medium">Emergency savings</span>
          {accounts.length > 1 && <span className="text-muted-foreground"> · All accounts</span>}
        </p>
        <p className="text-muted-foreground">
          {pots.length === 0
            ? 'Make a pot in Monzo to see how long it would pay for essentials.'
            : cover
              ? `Covers ${describeMonths(cover.months)} of essentials${accounts.length > 1 ? ', whichever account pays for them' : ''}.`
              : chosen.length > 0 && essentials.length > 0
                ? 'This appears on the Overview once there are three full months of history.'
                : 'Choose the pots you keep for emergencies and what counts as essential, to see how long they would last.'}
        </p>
      </div>
      {pots.length > 0 && (
        <div className="flex max-w-full flex-wrap gap-2">
          <DashboardSelect
            multiple
            aria-label="Pots kept for emergencies"
            size="sm"
            items={pots.map(({ id, pot, accountLabel }) => ({
              value: id,
              label: several ? `${pot.name} · ${accountLabel}` : pot.name,
            }))}
            value={chosen.map(({ id }) => id)}
            onValueChange={next => {
              const { pots: _, ...others } = settings;
              onChange(next.length > 0 ? { ...others, pots: next } : others);
            }}
            className="max-w-full min-w-0"
            renderValue={() =>
              chosen.length === 0
                ? 'Choose pots'
                : describeCategories({ covers: 'only', names: chosen.map(({ pot }) => pot.name) })
            }
          />
          {chosen.length > 0 && (
            <DashboardSelect
              multiple
              aria-label="Essential categories"
              size="sm"
              items={items.map(({ key, name }) => ({ value: key, label: name }))}
              value={essentials}
              onValueChange={categories => onChange({ ...settings, categories })}
              className="max-w-full min-w-0"
              renderValue={() =>
                essentials.length === 0
                  ? 'Choose essentials'
                  : describeCategories(categorySet({ covers: 'only', categories: essentials }, categoryNames))
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
