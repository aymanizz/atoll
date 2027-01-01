import { useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { parseDateParts } from '../dashboard-data.ts';

const monthName = (monthKey: string, options: Intl.DateTimeFormatOptions) =>
  parseDateParts(`${monthKey}-01`).toLocaleDateString('en-GB', options);

const arrowSteps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };

/** Steps through months, or picks one from a calendar of the year. */
export default function MonthPicker({
  months,
  value,
  currentMonth,
  onChange,
}: {
  /** Months that can be picked as YYYY-MM, newest first and without gaps. */
  months: string[];
  value: string;
  currentMonth: string;
  onChange: (monthKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(value.slice(0, 4)));
  const selectedButton = useRef<HTMLButtonElement>(null);
  const position = months.indexOf(value);
  const newestYear = Number(months[0].slice(0, 4));
  const oldestYear = Number(months.at(-1)!.slice(0, 4));

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const step = arrowSteps[event.key];
    if (!step) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const target = buttons[buttons.indexOf(event.target as HTMLButtonElement) + step];
    if (target && !target.disabled) target.focus();
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous month"
        disabled={position === months.length - 1}
        onClick={() => onChange(months[position + 1])}
      >
        <ChevronLeft />
      </Button>
      <Popover
        open={open}
        onOpenChange={next => {
          if (next) setYear(Number(value.slice(0, 4)));
          setOpen(next);
        }}
      >
        <PopoverTrigger
          render={<Button variant="outline" className="min-w-42 justify-between px-3 font-normal" />}
          aria-label={`Month, ${monthName(value, { month: 'long', year: 'numeric' })}`}
        >
          {monthName(value, { month: 'long', year: 'numeric' })}
          <CalendarDays aria-hidden="true" className="text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent aria-label="Choose a month" initialFocus={selectedButton} className="block p-3">
          <div className="mb-2 flex items-center justify-between">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous year"
              disabled={year <= oldestYear}
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeft />
            </Button>
            <p aria-live="polite" className="font-medium">
              {year}
            </p>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next year"
              disabled={year >= newestYear}
              onClick={() => setYear(year + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: Arrow keys only move focus between the buttons inside. */}
          <div className="grid grid-cols-3 gap-1" onKeyDown={moveFocus}>
            {Array.from({ length: 12 }, (_, index) => {
              const key = `${year}-${String(index + 1).padStart(2, '0')}`;
              const selected = key === value;
              return (
                <Button
                  key={key}
                  ref={selected ? selectedButton : undefined}
                  variant={selected ? 'default' : 'ghost'}
                  aria-label={monthName(key, { month: 'long', year: 'numeric' })}
                  aria-pressed={selected}
                  aria-current={key === currentMonth ? 'date' : undefined}
                  disabled={!months.includes(key)}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                  className={`px-0 font-normal ${key === currentMonth && !selected ? 'border-input' : ''}`}
                >
                  {monthName(key, { month: 'long' }).slice(0, 3)}
                </Button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
      <Button
        variant="outline"
        size="icon"
        aria-label="Next month"
        disabled={position === 0}
        onClick={() => onChange(months[position - 1])}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
