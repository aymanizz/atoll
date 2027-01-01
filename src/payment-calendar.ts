import { addDays } from './schedule.ts';

/** Whole weeks from Monday that cover today and the given number of days after it. */
export function calendarWeeks(today: Date, days: number): Date[][] {
  const sinceMonday = (today.getDay() + 6) % 7;
  const count = Math.ceil((sinceMonday + days + 1) / 7);
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(today, week * 7 + day - sinceMonday)),
  );
}
