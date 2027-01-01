import { frequencies, type Frequency } from '../shared/settings.ts';
import { median } from './month-history.ts';

const steps: Record<Frequency, { days: number } | { months: number }> = {
  Weekly: { days: 7 },
  'Every 2 weeks': { days: 14 },
  'Every 4 weeks': { days: 28 },
  Monthly: { months: 1 },
  'Every 3 months': { months: 3 },
  Yearly: { months: 12 },
};

export const timesPerYear: Record<Frequency, number> = {
  Weekly: 52,
  'Every 2 weeks': 26,
  'Every 4 weeks': 13,
  Monthly: 12,
  'Every 3 months': 4,
  Yearly: 1,
};

/** For choosing how often something happens. */
export const frequencyItems = frequencies.map(value => ({ value, label: value as string }));

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** The given day, or the month's last day when it is shorter. */
export function dayInMonth(year: number, month: number, day: number) {
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

/** The date a number of steps after another. */
export function stepDate(date: Date, frequency: Frequency, count = 1) {
  const step = steps[frequency];
  if ('days' in step) return addDays(date, step.days * count);
  return dayInMonth(date.getFullYear(), date.getMonth() + step.months * count, date.getDate());
}

/** The usual day nearest to a month after the last payment, which may have been a few days early or late. */
export function nextOnDay(last: Date, day: number) {
  const target = addDays(last, 30).getTime();
  return [0, 1, 2]
    .map(offset => dayInMonth(last.getFullYear(), last.getMonth() + offset, day))
    .reduce((best, date) => (Math.abs(date.getTime() - target) < Math.abs(best.getTime() - target) ? date : best));
}

/** How often something happens, judged by the latest gaps in days. Null when they fit nothing. */
export function detectFrequency(gaps: number[]): Frequency | null {
  const recent = gaps.slice(-6);
  if (recent.length === 0) return null;
  const typical = median(recent);
  if (typical >= 5 && typical <= 9) return 'Weekly';
  if (typical >= 12 && typical <= 16) return 'Every 2 weeks';
  // Three calendar months are longer than three gaps of four weeks.
  if (recent.length >= 3 && recent.every(days => days >= 27 && days <= 29)) return 'Every 4 weeks';
  if (typical >= 26 && typical <= 35) return 'Monthly';
  if (typical >= 80 && typical <= 100) return 'Every 3 months';
  if (typical >= 350 && typical <= 380) return 'Yearly';
  return null;
}
