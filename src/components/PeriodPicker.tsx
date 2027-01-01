import { useState, type FormEvent } from 'react';
import { CalendarDays, Check } from 'lucide-react';
import { enGB } from 'react-day-picker/locale';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDates, parseDateParts } from '../dashboard-data.ts';
import {
  calendarYear,
  customPeriod,
  dateKey,
  futurePresets,
  monthRange,
  parsePeriod,
  periodLabel,
  periodRange,
  presets,
  yearName,
  type DateRange,
} from '../period.ts';
import { formatDay } from '../format.ts';

/** Picks the dates to show: a preset, typed text, or days and months from a calendar. */
export default function PeriodPicker({
  value,
  today,
  yearStart,
  latest,
  onChange,
}: {
  value: string;
  today: Date;
  /** When the user's year starts, as MM-DD. */
  yearStart: string;
  /** The last date that can be chosen, where dates after today have something to show. */
  latest?: Date;
  onChange: (period: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = periodLabel(value, today, yearStart);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" className="max-w-full px-3 font-normal" />}
        aria-label={`Period, ${label}`}
      >
        <CalendarDays aria-hidden="true" className="text-muted-foreground" />
        {label}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Choose a period"
        className="block max-h-(--available-height) w-[min(31rem,calc(100vw-1rem))] overflow-y-auto p-0"
      >
        <PeriodForm
          value={value}
          today={today}
          yearStart={yearStart}
          latest={latest}
          onChoose={period => {
            onChange(period);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function PeriodForm({
  value,
  today,
  yearStart,
  latest,
  onChoose,
}: {
  value: string;
  today: Date;
  yearStart: string;
  latest?: Date;
  onChoose: (period: string) => void;
}) {
  const [text, setText] = useState('');
  const [unclear, setUnclear] = useState(false);
  const [dates, setDates] = useState<DateRange>(() => periodRange(value, today, yearStart) ?? { from: '', to: '' });
  const [month, setMonth] = useState(() => {
    if (!dates.to) return today;
    const [first, last] = [parseDateParts(dates.from), parseDateParts(dates.to)];
    return last <= today ? last : first > today ? first : today;
  });

  function submitText(event: FormEvent) {
    event.preventDefault();
    const period = parsePeriod(text, today, yearStart, latest !== undefined);
    const end = period && periodRange(period, today, yearStart)?.to;
    if (period && !(latest && end && end > dateKey(latest))) onChoose(period);
    else setUnclear(true);
  }

  return (
    <>
      <form onSubmit={submitText} className="border-b border-border">
        <Input
          aria-label="Type a period"
          aria-invalid={unclear}
          placeholder="Type a period: 3 months, Mar 2025, 2024"
          value={text}
          onChange={event => {
            setText(event.target.value);
            setUnclear(false);
          }}
          className="h-11 border-0 px-4"
        />
        {unclear && (
          <p role="alert" className="px-4 pb-2 text-destructive">
            Try {latest ? 'next 6 months' : '90 days'}, Mar 2025, 2024 or 1 Mar to 15 Apr.
            {latest && ` The latest date is ${formatDay(latest, true)}.`}
          </p>
        )}
      </form>

      <div className="flex max-sm:flex-col-reverse">
        <RangeCalendar
          month={month}
          onMonthChange={setMonth}
          dates={dates}
          onChange={setDates}
          today={today}
          latest={latest ?? today}
        />
        <ul className="border-border p-2 max-sm:grid max-sm:grid-cols-2 max-sm:border-b sm:w-44 sm:border-l">
          {[...presets, ...(latest ? futurePresets : [])].map(preset => (
            <li key={preset.value}>
              <button
                type="button"
                aria-pressed={preset.value === value}
                onClick={() => onChoose(preset.value)}
                className="flex h-9 w-full items-center justify-between px-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:font-medium"
              >
                <span className="whitespace-nowrap">
                  {preset.label}
                  {yearStart !== calendarYear && (preset.value === 'this-year' || preset.value === 'last-year') && (
                    <span className="pl-1.5 text-xs font-normal text-muted-foreground">
                      {yearName(periodRange(preset.value, today, yearStart)!, yearStart)}
                    </span>
                  )}
                </span>
                {preset.value === value && <Check aria-hidden="true" className="size-4 text-link" />}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <form
        onSubmit={event => {
          event.preventDefault();
          onChoose(customPeriod(dates.from, dates.to));
        }}
        className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4"
      >
        <p aria-live="polite" className={dates.from ? 'font-medium' : 'text-muted-foreground'}>
          {dates.from ? formatDates(dates) : 'No dates chosen'}
        </p>
        <Button type="submit" disabled={!dates.from}>
          Apply
        </Button>
      </form>
    </>
  );
}

function RangeCalendar({
  month,
  onMonthChange,
  dates,
  onChange,
  today,
  latest,
}: {
  /** Any day in the month shown. */
  month: Date;
  onMonthChange: (day: Date) => void;
  dates: DateRange;
  onChange: (dates: DateRange) => void;
  today: Date;
  latest: Date;
}) {
  const [start, setStart] = useState<string | null>(null);

  /** The first day chosen starts a range and the second ends it. */
  function choose(day: string) {
    if (start === null) {
      setStart(day);
      onChange({ from: day, to: day });
    } else {
      setStart(null);
      onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    }
  }

  return (
    <div className="flex-1 p-3">
      <Calendar
        mode="range"
        locale={enGB}
        month={month}
        onMonthChange={onMonthChange}
        endMonth={latest}
        today={today}
        disabled={{ after: latest }}
        selected={
          dates.from && dates.to ? { from: parseDateParts(dates.from), to: parseDateParts(dates.to) } : undefined
        }
        onSelect={(_range, day) => choose(dateKey(day))}
        className="w-full p-0 [--cell-size:--spacing(9)] [&_td]:aspect-auto [&_tr]:mt-0.5"
        classNames={{
          day_button: 'aspect-auto h-9',
          // The button fades itself.
          disabled: 'text-muted-foreground',
          // The range has the background that today has elsewhere.
          today: '[&_button]:underline [&_button]:underline-offset-4',
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 pt-2 text-xs text-muted-foreground">
        <p>{start === null ? 'Choose a start and end day.' : 'Now choose the end day.'}</p>
        <Button
          type="button"
          variant="link"
          size="xs"
          className="px-0 text-xs"
          onClick={() => {
            setStart(null);
            onChange(monthRange(month.getFullYear(), month.getMonth()));
          }}
        >
          All of {month.toLocaleDateString('en-GB', { month: 'long' })}
        </Button>
      </div>
    </div>
  );
}
