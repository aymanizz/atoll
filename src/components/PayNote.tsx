import type { FormatMoney } from '../format.ts';
import type { MonthDetails } from '../month-details.ts';

/** Explains pay that counts in a different month from the one it arrived in. */
export default function PayNote({ month: { earlyPay, laterPay }, money }: { month: MonthDetails; money: FormatMoney }) {
  return (
    <>
      {earlyPay > 0 && <p>Includes {money(earlyPay)} of pay that arrived the month before.</p>}
      {laterPay > 0 && <p>Pay of {money(laterPay)} that arrived this month counts in the next.</p>}
    </>
  );
}
