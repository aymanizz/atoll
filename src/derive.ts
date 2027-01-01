// What the dashboard works out from the imported transactions and the user's choices, before any page is drawn. The
// Worker uses the same steps to answer AI assistants, so that both give the same figures. Nothing here needs a browser.
import type { Settings } from '../shared/settings.ts';
import type { Account, AccountId, Transaction } from '../shared/snapshot.ts';
import { budgetProgress } from './budgets.ts';
import { accountTransactions, parseDateParts } from './dashboard-data.ts';
import type { ForecastSource } from './forecast.ts';
import { hiddenAccountIds, withoutHidden } from './hidden-accounts.ts';
import { markMoved, movedPayeeKeys, transferPayees } from './moved-payees.ts';
import { countPay, paySources as findPaySources } from './pay.ts';
import { calendarYear } from './period.ts';
import { potImages } from './pot-goals.ts';
import { readableTransactions, type CategoryNames } from './readable-transactions.ts';
import { recurringCategoryNames, recurringSeries } from './subscriptions.ts';

// Swedish dates are written as YYYY-MM-DD.
const ukDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/London' });

/** Today in the UK as YYYY-MM-DD, wherever this runs. */
export const ukToday = () => ukDate.format(Date.now());

/** The imported accounts, and which of them the user hides. */
export function chooseAccounts(accounts: (Account & { available?: boolean })[], choices: Settings['hiddenAccounts']) {
  const imported = accounts.filter(account => account.available !== false);
  const hidden = hiddenAccountIds(imported, choices);
  return { imported, hidden, shown: imported.filter(({ id }) => !hidden.has(id)) };
}

/** The transactions of the accounts in use, as imported and with names a person can read. */
export function nameTransactions(
  transactions: Transaction[],
  imported: Account[],
  hidden: Set<AccountId>,
  names: CategoryNames,
) {
  const visible = withoutHidden(transactions, hidden);
  const named = readableTransactions(visible, names, potImages(imported));
  // Card checks and cancelled payments leave entries that move no money.
  return { visible, named, money: named.filter(row => row.amountPence !== 0) };
}

/** Applies what the user counts as moved, and the month that pay is for. */
export function countTransactions(
  money: Transaction[],
  payeeRules: Settings['movedPayees'],
  payRules: Settings['pay'],
) {
  const payees = transferPayees(money);
  const movedPayees = movedPayeeKeys(payees, payeeRules);
  const moved = markMoved(money, movedPayees);
  const paySources = findPaySources(moved, payRules);
  return { payees, movedPayees, moved, paySources, counted: countPay(moved, paySources) };
}

/** Everything that assistants are told about, for all the accounts in use together. */
export function deriveAll(accounts: Account[], transactions: Transaction[], settings: Settings, todayKey = ukToday()) {
  const today = parseDateParts(todayKey);
  const names = settings.categoryNames;
  const { imported, hidden, shown } = chooseAccounts(accounts, settings.hiddenAccounts);
  const { visible, money } = nameTransactions(transactions, imported, hidden, names);
  const { payees, movedPayees, paySources, counted } = countTransactions(money, settings.movedPayees, settings.pay);
  const rows = accountTransactions(counted, 'all');
  const combined = shown.length > 1;
  const series = recurringSeries(
    rows,
    settings.recurring,
    recurringCategoryNames(settings.recurringCategories, names),
    settings.holds,
  );
  const source: ForecastSource = { rows, subscriptions: series, paySources, combined, today };
  const yearStart = settings.year.start ?? calendarYear;
  return {
    today,
    yearStart,
    accounts: shown,
    combined,
    /** As imported, which the choices in Settings are kept by. */
    visible,
    rows,
    payees,
    movedPayees,
    paySources,
    series,
    source,
    budgets: () => budgetProgress(settings.budgets, names, source, yearStart, shown),
  };
}

export type Derived = ReturnType<typeof deriveAll>;
