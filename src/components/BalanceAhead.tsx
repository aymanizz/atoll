import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { enGB } from 'react-day-picker/locale';
import Panel from '@/components/Panel';
import RunningTotalChart from '@/components/RunningTotalChart';
import ToggleGroup from '@/components/ToggleGroup';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Account } from '../../shared/snapshot.ts';
import { parseDateParts } from '../dashboard-data.ts';
import { canForecastBalance, forecastBalance, type ForecastSource } from '../forecast.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { chartTicks, dateKey } from '../period.ts';
import { addDays, dayInMonth, stepDate } from '../schedule.ts';

const horizons = [
  { value: '30 days', label: '30 days' },
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '12 months' },
];

function horizonEnd(horizon: string, today: Date) {
  if (horizon === '30 days') return dateKey(addDays(today, 30));
  return dateKey(dayInMonth(today.getFullYear(), today.getMonth() + Number(horizon), today.getDate()));
}

/** The total balance expected on each day until a chosen date. */
export default function BalanceAhead({
  source,
  accounts,
  money,
  amountsHidden,
}: {
  source: ForecastSource;
  /** The accounts in view. */
  accounts: Account[];
  money: FormatMoney;
  amountsHidden: boolean;
}) {
  const [horizon, setHorizon] = useState('3');
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const { today } = source;
  const earliest = addDays(today, 1);
  const latest = stepDate(today, 'Yearly');
  // A chosen date passes if the page stays open.
  const date = chosenDate && chosenDate >= dateKey(earliest) ? chosenDate : null;
  const to = date ?? horizonEnd(horizon, today);
  const forecast = useMemo(() => forecastBalance(source, accounts, to), [source, accounts, to]);
  if (!canForecastBalance(accounts)) return null;

  const day = (date: string) => formatDay(parseDateParts(date), date.slice(0, 4) !== String(today.getFullYear()));
  const other = forecast?.otherPerMonth ?? 0;

  return (
    <Panel
      title="Balance ahead"
      action={
        forecast && (
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              label="How far ahead"
              options={horizons}
              value={date ? '' : horizon}
              onChange={value => {
                setHorizon(value);
                setChosenDate(null);
              }}
            />
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger
                render={
                  <Button variant="outline" className="h-8.5 min-w-36 justify-between px-2.5 text-[13px] font-normal" />
                }
                aria-label={date ? `Until ${day(date)}` : undefined}
              >
                {date ? day(date) : 'Until a date'}
                <CalendarDays aria-hidden="true" className="text-muted-foreground" />
              </PopoverTrigger>
              <PopoverContent align="end" aria-label="Choose a date" className="w-auto p-0">
                <Calendar
                  mode="single"
                  required
                  autoFocus
                  locale={enGB}
                  selected={parseDateParts(to)}
                  defaultMonth={parseDateParts(to)}
                  startMonth={earliest}
                  endMonth={latest}
                  disabled={{ before: earliest, after: latest }}
                  onSelect={chosen => {
                    setChosenDate(dateKey(chosen));
                    setCalendarOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
        )
      }
    >
      {!forecast ? (
        <p className="text-muted-foreground">An estimate appears once there are three full months of history.</p>
      ) : (
        <>
          <p className="font-heading text-2xl font-semibold tracking-tight">
            About {money(forecast.values.at(-1)!)} on {day(to)}
          </p>
          <p className="mt-1 mb-4 text-muted-foreground">
            Likely between {money(forecast.low.at(-1)!)} and {money(forecast.high.at(-1)!)}.{' '}
            {forecast.lowest.date === forecast.dates[0]
              ? 'It is not expected to fall below today’s balance.'
              : `The lowest point is about ${money(forecast.lowest.value)} on ${day(forecast.lowest.date)}.`}
          </p>
          <RunningTotalChart
            label={`Estimated balance by day until ${day(to)}`}
            current={forecast.values.slice(0, 1)}
            currentLabel="Balance today"
            previous={null}
            previousLabel=""
            estimated={{
              values: forecast.values.slice(1),
              low: forecast.low.slice(1),
              high: forecast.high.slice(1),
            }}
            ticks={chartTicks(forecast.dates)}
            describeDay={index => day(forecast.dates[index])}
            money={money}
            amountsHidden={amountsHidden}
          />
          <p className="pt-2 text-xs text-muted-foreground">
            Estimated from your total balance, expected pay, recurring payments and everything else, which is usually{' '}
            {money(Math.abs(other))} {other > 0 ? 'in' : 'out'} a month. The likely range covers half of past months.
          </p>
        </>
      )}
    </Panel>
  );
}
