import TransactionIcon from '@/components/TransactionIcon';
import type { DashboardTransaction } from '../dashboard-data.ts';
import type { UpcomingPayment } from '../subscriptions.ts';
import { formatDay, type FormatMoney } from '../format.ts';

const rowHeight = 22;
/** Pixels for each day without a payment when the line runs down. */
const gapPerDay = 6;
const dayLength = 86_400_000;

type Payment = UpcomingPayment<DashboardTransaction>;

/** Lowers each label below the earlier ones it would overlap. Positions and widths are percentages. */
function placeLabels(payments: Payment[], today: Date, days: number) {
  const placed: { payment: Payment; left: number; right: number; row: number }[] = [];
  for (const payment of payments) {
    const left = (daysBetween(today, payment.date) / days) * 100;
    // Assumes the narrowest layout the timeline appears in.
    const right = left + Math.min(38, 22 + payment.name.length * 1.2);
    const overlapping = placed.filter(label => label.right > left).map(label => label.row);
    placed.push({ payment, left, right, row: overlapping.length ? Math.max(...overlapping) + 1 : 0 });
  }
  return placed;
}

const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / dayLength);

interface Props {
  payments: Payment[];
  today: Date;
  days: number;
  money: FormatMoney;
}

/** Payments along a line, spaced by date. The line runs across, or down when there is no room for that. */
export default function PaymentTimeline(props: Props) {
  return (
    <>
      <div className="@3xl:hidden">
        <Down {...props} />
      </div>
      <div className="hidden @3xl:block">
        <Across {...props} />
      </div>
    </>
  );
}

function Down({ payments, today, money }: Props) {
  return (
    <ol className="ml-1 border-l border-input">
      <li aria-hidden="true" className="flex items-center gap-3 text-xs text-link">
        <span className="-ml-px h-4 w-0.5 bg-link" />
        Today
      </li>
      {payments.map((payment, index) => {
        const gap = daysBetween(payments[index - 1]?.date ?? today, payment.date);
        return (
          <li
            key={`${payment.name} ${payment.date.getTime()} ${payment.amount}`}
            className="flex h-10 items-center gap-3"
            // Payments a day apart are already a row apart.
            style={{ marginTop: Math.max(0, gap - 1) * gapPerDay }}
          >
            <span aria-hidden="true" className="-ml-1 size-[7px] shrink-0 rounded-full bg-muted-foreground" />
            <span className="w-12 shrink-0 text-muted-foreground">{formatDay(payment.date)}</span>
            <TransactionIcon row={payment.latest} />
            <span className="min-w-0 flex-1 truncate">{payment.name}</span>
            <strong className="font-medium">{money(payment.amount)}</strong>
          </li>
        );
      })}
    </ol>
  );
}

function Across({ payments, today, days, money }: Props) {
  const labels = placeLabels(payments, today, days);
  const axis = (Math.max(0, ...labels.map(label => label.row)) + 1) * rowHeight + 14;

  return (
    // The right margin leaves room for labels near the last day.
    <ol className="relative mr-64" style={{ height: axis + 24 }}>
      <li aria-hidden="true" className="absolute -right-64 left-0 h-px bg-input" style={{ top: axis }} />
      <li aria-hidden="true" className="absolute left-0 text-xs text-link" style={{ top: axis - 8 }}>
        <span className="block h-4 w-0.5 bg-link" />
        Today
      </li>
      {labels.map(({ payment, left, row }) => (
        <li
          key={`${payment.name} ${payment.date.getTime()} ${payment.amount}`}
          className="absolute border-l border-muted-foreground"
          style={{ left: `${left}%`, top: row * rowHeight, height: axis - row * rowHeight }}
        >
          <span className="flex max-w-64 items-center gap-1.5 pl-1.5 text-[13px] leading-5 whitespace-nowrap">
            <span className="text-muted-foreground">{formatDay(payment.date)}</span>
            <TransactionIcon row={payment.latest} small />
            <span className="truncate">{payment.name}</span>
            <strong className="font-medium">{money(payment.amount)}</strong>
          </span>
        </li>
      ))}
    </ol>
  );
}
