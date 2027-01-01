import { useState } from 'react';
import TransactionIcon from '@/components/TransactionIcon';
import type { DashboardTransaction } from '../dashboard-data.ts';
import { formatDay, type FormatMoney } from '../format.ts';
import { calendarWeeks } from '../payment-calendar.ts';
import { dateKey } from '../period.ts';
import { addDays } from '../schedule.ts';
import type { UpcomingPayment } from '../subscriptions.ts';

type Payment = UpcomingPayment<DashboardTransaction>;

/** Payments on the days they are expected. Narrow layouts show only icons, and list the payments of the chosen day. */
export default function PaymentCalendar({
  payments,
  today,
  days,
  money,
}: {
  payments: Payment[];
  today: Date;
  days: number;
  money: FormatMoney;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const byDay = Map.groupBy(payments, ({ date }) => dateKey(date));
  // Starts on the next payment, and returns to it if the chosen day has none left.
  const selected = chosen && byDay.has(chosen) ? chosen : payments.length > 0 ? dateKey(payments[0].date) : null;
  const weeks = calendarWeeks(today, days);
  const first = dateKey(today);
  const last = dateKey(addDays(today, days));

  return (
    <>
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {weeks[0].map(date => (
              <th key={date.getDay()} scope="col" className="pb-1.5 text-xs font-normal text-muted-foreground">
                {date.toLocaleDateString('en-GB', { weekday: 'short' })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map(week => (
            <tr key={dateKey(week[0])}>
              {week.map(date => {
                const key = dateKey(date);
                const due = byDay.get(key) ?? [];
                const outside = key < first || key > last;
                const isToday = key === first;
                const label = (
                  <span
                    className={`block text-xs whitespace-nowrap max-sm:tracking-tighter ${isToday ? 'font-semibold text-link' : 'text-muted-foreground'} ${outside ? 'opacity-50' : ''}`}
                  >
                    {date.getDate() === 1 || date === weeks[0][0] ? formatDay(date) : date.getDate()}
                    {isToday && <span className="sr-only @3xl:not-sr-only"> Today</span>}
                  </span>
                );
                return (
                  <td
                    key={key}
                    aria-current={isToday ? 'date' : undefined}
                    className={`h-15 border border-border p-0 align-top @3xl:h-20 ${outside ? 'bg-background/40' : ''}`}
                  >
                    {due.length > 0 ? (
                      <button
                        type="button"
                        aria-pressed={key === selected}
                        aria-label={`${formatDay(date)}, ${due.map(({ name }) => name).join(', ')}`}
                        onClick={() => setChosen(key)}
                        className="block h-15 w-full cursor-pointer p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted @3xl:hidden"
                      >
                        <span className="flex justify-between gap-1 text-xs">
                          {label}
                          {due.length > 1 && <span>+{due.length - 1}</span>}
                        </span>
                        <span className="mt-0.5 flex justify-center">
                          <TransactionIcon row={due[0].latest} />
                        </span>
                      </button>
                    ) : (
                      <div className="p-1 @3xl:hidden">{label}</div>
                    )}
                    <div className="hidden p-1.5 @3xl:block">
                      {label}
                      <ul className="mt-1 space-y-1.5">
                        {due.map(payment => (
                          <li key={payment.latest.id} className="text-[13px] leading-5">
                            <span title={payment.name} className="flex items-center gap-1.5">
                              <TransactionIcon row={payment.latest} small />
                              <span className="truncate">{payment.name}</span>
                            </span>
                            <strong className="block font-medium">{money(payment.amount)}</strong>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {selected && (
        <ul aria-live="polite" className="mt-3 divide-y divide-border @3xl:hidden">
          {byDay.get(selected)!.map(payment => (
            <li key={payment.latest.id} className="flex h-11 items-center gap-3">
              <span className="w-13 shrink-0 text-muted-foreground">{formatDay(payment.date)}</span>
              <TransactionIcon row={payment.latest} />
              <span className="min-w-0 flex-1 truncate">{payment.name}</span>
              <span>{money(payment.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
