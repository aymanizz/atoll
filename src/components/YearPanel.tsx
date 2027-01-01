import DashboardSelect from '@/components/DashboardSelect';
import Panel from '@/components/Panel';
import { daysInMonth } from '../../shared/settings.ts';
import { formatDates, parseDateParts } from '../dashboard-data.ts';
import { yearRange } from '../period.ts';

const twoDigits = (value: number) => String(value).padStart(2, '0');

const months = Array.from({ length: 12 }, (_, index) => ({
  value: twoDigits(index + 1),
  label: parseDateParts(`2023-${twoDigits(index + 1)}-01`).toLocaleDateString('en-GB', { month: 'long' }),
}));

/** Chooses the day and month that a year starts on, such as a financial year. */
export default function YearPanel({
  today,
  yearStart,
  onChange,
}: {
  today: Date;
  /** MM-DD. */
  yearStart: string;
  onChange: (yearStart: string) => void;
}) {
  const [month, day] = yearStart.split('-');
  const days = Array.from({ length: daysInMonth(Number(month)) }, (_, index) => ({
    value: twoDigits(index + 1),
    label: String(index + 1),
  }));

  return (
    <Panel title="Year">
      <p className="text-muted-foreground">
        Yearly budgets, This year and Last year start on this date. The UK tax year starts on 6 April.
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2.5">
        <span className="min-w-40 flex-1">
          <span className="block font-medium">Year starts</span>
          <span role="status" className="block text-muted-foreground">
            This year is {formatDates(yearRange(today, yearStart))}
          </span>
        </span>
        <span className="flex gap-2">
          <DashboardSelect
            aria-label="Day the year starts"
            size="sm"
            items={days}
            value={day}
            onValueChange={next => onChange(`${month}-${next}`)}
          />
          <DashboardSelect
            aria-label="Month the year starts"
            size="sm"
            items={months}
            value={month}
            // A shorter month starts on its last day at the latest.
            onValueChange={next => onChange(`${next}-${twoDigits(Math.min(Number(day), daysInMonth(Number(next))))}`)}
          />
        </span>
      </div>
    </Panel>
  );
}
