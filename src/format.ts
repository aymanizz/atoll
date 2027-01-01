export type FormatMoney = (amount: number, showPositiveSign?: boolean) => string;

export function formatDay(date: Date, withYear = false) {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: withYear ? 'numeric' : undefined,
  });
}

/** Short amounts for chart axes, such as £2.5k. */
export function formatAxisGBP(value: number) {
  const abs = Math.abs(value);
  const thousands = abs >= 1000;
  const amount = (thousands ? abs / 1000 : abs).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return `${value < 0 ? '−' : ''}£${amount}${thousands ? 'k' : ''}`;
}

export function formatGBP(val: number | null | undefined, { hidden = false, showPositiveSign = false } = {}) {
  if (hidden) return '••••';
  if (val === null || val === undefined || Number.isNaN(val)) return '£0.00';
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = val < 0 ? '−' : showPositiveSign && val > 0 ? '+' : '';
  return `${sign}£${formatted}`;
}

/** An amount that was rounded to whole pounds, such as "about £35". */
export const aboutPounds = (pounds: number, money: FormatMoney) => `about ${money(pounds).replace(/\.00$/, '')}`;

/** The UK date and time that data was read. */
export function formatTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });
}

/** An amount in another currency's smallest unit, which is not always a hundredth. */
export function formatForeign(amount: number, currency: string) {
  const format = new Intl.NumberFormat('en-GB', { style: 'currency', currency });
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

/** Pence from an amount typed in pounds, or null when it is not above zero. */
export function readAmount(text: string) {
  const pence = Math.round(Number(text.replace(/[£,\s]/g, '')) * 100);
  return Number.isSafeInteger(pence) && pence > 0 ? pence : null;
}

/** Pence as pounds for a field to type in. */
export const amountText = (pence: number) => (pence % 100 === 0 ? String(pence / 100) : (pence / 100).toFixed(2));
