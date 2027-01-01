import Panel from '@/components/Panel';
import RunningTotalChart from '@/components/RunningTotalChart';
import ToggleGroup from '@/components/ToggleGroup';
import type { FormatMoney } from '../format.ts';
import type { MonthPace } from '../month-pace.ts';

/** This month's running spending against a usual month. */
export default function MonthPacePanel({
  shows,
  onShowsChange,
  pace,
  estimated,
  today,
  money,
  amountsHidden,
}: {
  shows: 'all' | 'flexible';
  /** Missing when there are no recurring payments to leave out. */
  onShowsChange?: (shows: 'all' | 'flexible') => void;
  pace: MonthPace;
  /** Pounds expected by the end of each day after today, or null without enough history. */
  estimated: number[] | null;
  today: Date;
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const { spent, usual, monthsUsed } = pace;
  const withoutBills = shows === 'flexible' && onShowsChange !== undefined;
  const month = today.toLocaleDateString('en-GB', { month: 'long' });
  const soFar = spent.at(-1)!;
  const usualByNow = usual?.[spent.length - 1];
  const difference = usualByNow === undefined ? 0 : soFar - usualByNow;

  return (
    <Panel
      title={`${month} spending so far`}
      action={
        onShowsChange && (
          <ToggleGroup
            label="Spending shown"
            options={[
              { value: 'all', label: 'All' },
              { value: 'flexible', label: 'Without bills' },
            ]}
            value={shows}
            onChange={onShowsChange}
          />
        )
      }
    >
      <p className="font-heading text-2xl font-semibold tracking-tight">
        {usualByNow === undefined
          ? money(soFar)
          : Math.abs(difference) < 0.005
            ? 'Same as usual'
            : `${money(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than usual`}
      </p>
      <p className="mt-1 mb-4 text-muted-foreground">
        {usual && usualByNow !== undefined
          ? `${money(soFar)} spent by ${today.getDate()} ${month}, usually ${money(usualByNow)}.`
          : 'A comparison appears once there are three full months of history.'}
      </p>
      <RunningTotalChart
        label={`Running spending by day in ${month}`}
        current={spent}
        currentLabel="This month"
        estimated={estimated && { values: estimated }}
        previous={usual}
        previousLabel="Usual month"
        ticks={[1, 8, 15, 22, 29]
          .filter(day => day <= (usual ?? spent).length)
          .map(day => ({ index: day - 1, label: String(day) }))}
        describeDay={index => `${index + 1} ${month}`}
        money={money}
        amountsHidden={amountsHidden}
      />
      {usual && (
        <p className="pt-2 text-xs text-muted-foreground">
          Usual is the median of the last {monthsUsed} full months.
          {estimated && withoutBills && ' The estimate adds your usual spending for the days left.'}
          {estimated &&
            !withoutBills &&
            ' The estimate adds recurring payments still due and your usual spending on everything else.'}
          {withoutBills && ' Every payment on the Recurring page is left out.'}
        </p>
      )}
    </Panel>
  );
}
