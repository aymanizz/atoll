import { useMemo } from 'react';
import MonthPacePanel from '@/components/MonthPacePanel';
import { recurringIds } from '../commitments.ts';
import type { DashboardTransaction } from '../dashboard-data.ts';
import { forecastTotals, type ForecastSource } from '../forecast.ts';
import type { FormatMoney } from '../format.ts';
import { monthPace } from '../month-pace.ts';
import { monthRange } from '../period.ts';
import { useStoredPreference } from '../stored-preference.ts';
import type { Subscription } from '../subscriptions.ts';

const paceViews = ['all', 'flexible'] as const;

/** This month's spending day by day, with or without bills. */
export default function PaceWidget({
  source,
  series,
  money,
  amountsHidden,
}: {
  source: ForecastSource;
  series: Subscription<DashboardTransaction>[];
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const { today, combined } = source;
  const [shows, setShows] = useStoredPreference('atoll-pace', paceViews, 'all');
  const withoutBills = shows === 'flexible' && series.length > 0;
  const paceSource = useMemo(() => {
    if (!withoutBills) return source;
    const recurring = recurringIds(series);
    return { ...source, rows: source.rows.filter(({ id }) => !recurring.has(id)), subscriptions: [] };
  }, [withoutBills, source, series]);
  const pace = useMemo(() => monthPace(paceSource.rows, today, combined), [paceSource, today, combined]);
  const estimated = useMemo(
    () => forecastTotals(paceSource, monthRange(today.getFullYear(), today.getMonth()), pace.spent.at(-1)!, 'spending'),
    [paceSource, today, pace],
  );
  return (
    <MonthPacePanel
      shows={shows}
      onShowsChange={series.length > 0 ? setShows : undefined}
      pace={pace}
      estimated={estimated}
      today={today}
      money={money}
      amountsHidden={amountsHidden}
    />
  );
}
