import { accountKind, compareAccounts } from '../../shared/accounts.ts';
import { isPotTransfer } from '../../shared/pots.ts';
import type { AccountBalance, AccountId, Pot, Transaction, TransactionKind } from '../../shared/snapshot.ts';
import type { AccountsResponse, BalanceResponse, MonzoTransaction, PotsResponse } from './api.ts';

export interface MonzoAccount {
  /** The account's ID in the dashboard. Its Monzo ID stays in the Worker. */
  kind: AccountId;
  id: string;
  created: number | null;
  owners?: string[];
  image?: string;
}

export interface NormalizedTransaction extends Transaction {
  originalId: string | null;
  created: number;
  skipped?: undefined;
}

interface SkippedTransaction {
  skipped: 'invalid' | 'nonGbp' | 'declined';
}

const ukClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/London',
  dateStyle: 'short',
  timeStyle: 'medium',
});

function kindOf({ type = '', is_flex: isFlex }: AccountsResponse['accounts'][number]) {
  if (isFlex || type === 'uk_retail_flex' || type === 'uk_monzo_flex') return 'flex';
  if (type === 'uk_retail') return 'personal';
  if (type === 'uk_retail_joint') return 'joint';
  return type.replace(/^uk_/, '').replace(/[^a-z0-9]+/gi, '_') || 'other';
}

function secureAddress(value: unknown) {
  return typeof value === 'string' && value.startsWith('https://') ? value : undefined;
}

/** Monzo sends some names in capitals. */
function ownerNames({ owners }: AccountsResponse['accounts'][number]) {
  if (!Array.isArray(owners)) return [];
  return owners
    .map(owner => owner?.preferred_first_name || owner?.preferred_name)
    .filter(name => typeof name === 'string')
    .map(name => name.trim())
    .filter(Boolean)
    .map(name =>
      name === name.toUpperCase()
        ? name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, start => start.toUpperCase())
        : name,
    );
}

/** Every open account. Those imported before keep their kind, and the others take the first one that is free. */
export function discoverAccounts(
  payload: AccountsResponse,
  previous: Pick<MonzoAccount, 'id' | 'kind'>[] = [],
): MonzoAccount[] {
  if (!Array.isArray(payload.accounts)) throw new Error('Invalid account response');
  const open = payload.accounts
    // Flex loans only back the Flex account.
    .filter(({ id, closed, type }) => typeof id === 'string' && !closed && !type?.includes('backing_loan'))
    .map(account => ({
      account,
      created: Number.isFinite(Date.parse(account.created)) ? Date.parse(account.created) : null,
    }))
    // Oldest first, so that numbers do not depend on the order Monzo returns.
    .sort((a, b) => (a.created ?? 0) - (b.created ?? 0) || a.account.id.localeCompare(b.account.id));
  const kinds = new Map(
    previous.filter(({ id }) => open.some(({ account }) => account.id === id)).map(({ id, kind }) => [id, kind]),
  );
  for (const { account } of open) {
    if (kinds.has(account.id)) continue;
    const base = kindOf(account);
    const taken = new Set(kinds.values());
    let kind = base;
    for (let number = 2; taken.has(kind); number++) kind = `${base}-${number}`;
    kinds.set(account.id, kind);
  }
  return open
    .map(({ account, created }) => ({
      kind: kinds.get(account.id)!,
      id: account.id,
      created,
      owners: ownerNames(account),
      image: secureAddress(account.assets?.image_url),
    }))
    .sort((a, b) => compareAccounts(a.kind, b.kind));
}

/** Null when the response is not a usable GBP balance. */
export function normalizeBalance(payload: BalanceResponse, pots: Pot[], asOf: string): AccountBalance | null {
  const { balance, total_balance: total, currency } = payload;
  if (currency !== 'GBP' || !Number.isSafeInteger(balance) || !Number.isSafeInteger(total)) return null;
  return { availablePence: balance, totalPence: total, pots, asOf };
}

export function normalizePots(payload: PotsResponse): Pot[] {
  if (!Array.isArray(payload.pots)) return [];
  return payload.pots
    .filter(pot => !pot.deleted && pot.currency === 'GBP' && Number.isSafeInteger(pot.balance))
    .map(({ id, name, balance, goal_amount: goal, cover_image_url: cover }) => {
      const image = secureAddress(cover);
      return {
        ...(typeof id === 'string' && { id }),
        name: typeof name === 'string' ? name : 'Pot',
        balancePence: balance,
        ...(Number.isSafeInteger(goal) && goal! > 0 && { goalPence: goal }),
        ...(image && { image }),
      };
    })
    .sort((a, b) => b.balancePence - a.balancePence);
}

/** The image of every pot by its ID, including deleted ones. */
export function readPotImages(payload: PotsResponse): Record<string, string> {
  if (!Array.isArray(payload.pots)) return {};
  return Object.fromEntries(
    payload.pots.flatMap(({ id, cover_image_url: cover }) => {
      const image = secureAddress(cover);
      return typeof id === 'string' && image ? [[id, image]] : [];
    }),
  );
}

export function normalizeMonzo(
  row: MonzoTransaction,
  account: Pick<MonzoAccount, 'kind' | 'id'>,
): NormalizedTransaction | SkippedTransaction {
  if (
    typeof row.id !== 'string' ||
    !row.id ||
    (row.account_id && row.account_id !== account.id) ||
    !Number.isSafeInteger(row.amount) ||
    !Number.isFinite(Date.parse(row.created))
  )
    return { skipped: 'invalid' };
  if (row.currency !== 'GBP') return { skipped: 'nonGbp' };
  if (row.decline_reason) return { skipped: 'declined' };

  const [dateStr, timeStr] = ukClock.format(new Date(row.created)).split(' ');
  const description = typeof row.description === 'string' ? row.description.trim() : '';
  const merchant = typeof row.merchant?.name === 'string' ? row.merchant.name.trim() : '';
  const logo = secureAddress(row.merchant?.logo);
  // The description of a bank payment is often only a reference.
  const payeeName = row.counterparty?.name || row.counterparty?.preferred_name;
  const payee = typeof payeeName === 'string' ? payeeName.trim() : '';
  const exactRepayment = /^(?:monzo )?flex (?:payment|repayment)$/i.test(description);
  const isFlex = accountKind(account.kind) === 'flex';
  let kind: TransactionKind = 'movement';
  if (
    (isFlex ? row.amount > 0 : row.amount < 0) &&
    (row.scheme === 'flex_repayment' || (!row.merchant && exactRepayment))
  ) {
    kind = 'repayment';
  } else if (
    row.amount > 0 &&
    // A shop can only pay a card back. Not every refund is marked as one.
    (row.is_refund === true || row.scheme === 'refund' || (row.scheme === 'mastercard' && row.merchant))
  ) {
    kind = 'refund';
  } else if (row.amount < 0 && (isFlex || row.merchant || row.scheme === 'mastercard')) {
    kind = 'purchase';
  }

  return {
    id: `${account.kind}:${row.id}`,
    accountId: account.kind,
    kind,
    dateStr,
    timeStr,
    name: merchant || payee || description || 'Monzo transaction',
    desc: description,
    category: categoryName(row.category),
    type: typeOf(row, kind),
    emoji: typeof row.merchant?.emoji === 'string' ? row.merchant.emoji.trim() : '',
    ...(logo && { logo }),
    notes: typeof row.notes === 'string' ? row.notes : '',
    amountPence: row.amount,
    ...extraDetails(row),
    // Keep only typed linkage fields for reconciliation. Never use the metadata, which can be edited.
    originalId: typeof row.original_transaction_id === 'string' ? row.original_transaction_id : null,
    created: Date.parse(row.created),
  };
}

/** How each of Monzo's payment schemes is described. The later ones were sent in the past. */
const schemeTypes: Record<string, string | undefined> = {
  bacs: 'Direct Debit',
  mastercard: 'Card payment',
  monzo_flex: 'Flex movement',
  monzo_paid: 'Monzo plan',
  p2p_payment: 'Monzo payment',
  payport_faster_payments: 'Bank transfer',
  rewards: 'Cashback',
  uk_retail_pot: 'Pot transfer',
  direct_debit: 'Direct Debit',
  faster_payments: 'Bank transfer',
};

function typeOf({ scheme = '', amount }: MonzoTransaction, kind: TransactionKind) {
  if (kind === 'repayment') return 'Flex repayment';
  if (kind === 'refund') return 'Refund';
  // Pay and other credits also arrive through Bacs.
  if (scheme === 'bacs' && amount > 0) return 'Bank transfer';
  return schemeTypes[scheme] ?? (kind === 'purchase' ? 'Card payment' : 'Account movement');
}

function categoryName(category: unknown) {
  return typeof category === 'string' && category
    ? category.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
    : 'General';
}

/** The amount in each category, when there are several that account for the whole payment. */
function splitOf({ categories, amount }: MonzoTransaction) {
  const parts = Object.entries(categories ?? {}).filter(([, pence]) => pence !== 0);
  if (parts.length < 2 || !parts.every(([, pence]) => Number.isSafeInteger(pence))) return undefined;
  if (parts.reduce((sum, [, pence]) => sum + pence, 0) !== amount) return undefined;
  return Object.fromEntries(parts.map(([category, pence]) => [categoryName(category), pence]));
}

/** Details that only some payments have. Metadata can be edited, so it adds hints and never decides the kind. */
function extraDetails(row: MonzoTransaction): Partial<Transaction> {
  const { metadata, merchant, local_amount: localAmount, local_currency: localCurrency } = row;
  const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
  const split = splitOf(row);
  const recurringId =
    text(metadata?.subscription_id) ?? text(metadata?.series_id) ?? text(metadata?.bacs_direct_debit_instruction_id);
  const merchantGroup = text(merchant?.group_id);
  const foreign =
    /^[A-Z]{3}$/.test(localCurrency ?? '') && localCurrency !== 'GBP' && Number.isSafeInteger(localAmount);
  return {
    ...(split && { split }),
    ...(recurringId && { recurringId }),
    ...(row.amount === 0 && metadata?.is_active_card_check === 'true' && { cardCheck: true }),
    ...(merchantGroup && { merchantGroup }),
    ...(foreign && { localAmount, localCurrency }),
  };
}

function bareFlexLabel(row: Pick<Transaction, 'name' | 'desc'>) {
  return [row.name, row.desc].some(label => label?.trim().toLowerCase() === 'flex');
}

type Transfer = [debit: NormalizedTransaction, credit: NormalizedTransaction];

function matchFlexRepayments(rows: NormalizedTransaction[]): Transfer[] {
  const byDateAndAmount = new Map<string, { debits: NormalizedTransaction[]; credits: NormalizedTransaction[] }>();
  for (const row of rows) {
    if (row.kind === 'refund' || (!bareFlexLabel(row) && row.kind !== 'repayment')) continue;
    const account = accountKind(row.accountId);
    const side =
      account === 'personal' && row.amountPence < 0
        ? 'debits'
        : account === 'flex' && row.amountPence > 0
          ? 'credits'
          : null;
    if (!side) continue;
    const key = `${row.dateStr}:${Math.abs(row.amountPence)}`;
    const pair = byDateAndAmount.get(key) ?? { debits: [], credits: [] };
    pair[side].push(row);
    byDateAndAmount.set(key, pair);
  }
  return [...byDateAndAmount.values()]
    .filter(({ debits, credits }) => debits.length === 1 && credits.length === 1)
    .map(({ debits, credits }) => [debits[0], credits[0]]);
}

/** Transfers between Monzo accounts arrive at once, so both sides are created within this time. */
const transferGap = 60_000;

const notTransfers = new Set(['Card payment', 'Direct Debit', 'Monzo plan', 'Cashback', 'Pot transfer']);

/**
 * Finds both sides of transfers between accounts other than Flex. The time is what separates them from
 * another payment of the same amount, so each side must have only one possible match.
 */
function matchAccountTransfers(rows: NormalizedTransaction[]): Transfer[] {
  const byAmount = new Map<number, { debits: NormalizedTransaction[]; credits: NormalizedTransaction[] }>();
  for (const row of rows) {
    if (accountKind(row.accountId) === 'flex' || row.kind !== 'movement' || row.amountPence === 0) continue;
    if (notTransfers.has(row.type) || isPotTransfer(row) || bareFlexLabel(row)) continue;
    const key = Math.abs(row.amountPence);
    const group = byAmount.get(key) ?? { debits: [], credits: [] };
    group[row.amountPence < 0 ? 'debits' : 'credits'].push(row);
    byAmount.set(key, group);
  }
  const near = (row: NormalizedTransaction, others: NormalizedTransaction[]) =>
    others.filter(other => other.accountId !== row.accountId && Math.abs(other.created - row.created) <= transferGap);
  return [...byAmount.values()].flatMap(({ debits, credits }) =>
    debits.flatMap((debit): Transfer[] => {
      const [credit, ...rest] = near(debit, credits);
      return credit && rest.length === 0 && near(credit, debits).length === 1 ? [[debit, credit]] : [];
    }),
  );
}

/** The account on the other side, by transaction ID. */
function otherSides(transfers: Transfer[]) {
  return new Map(
    transfers.flatMap(([debit, credit]) => [
      [debit.id, credit.accountId],
      [credit.id, debit.accountId],
    ]),
  );
}

export function reconcileMonzo(rows: NormalizedTransaction[]): Transaction[] {
  const repayments = otherSides(matchFlexRepayments(rows));
  const transfers = otherSides(matchAccountTransfers(rows));
  const byId = new Map(rows.map(row => [row.id, row]));
  const personalAccounts = [...new Set(rows.map(row => row.accountId))].filter(id => accountKind(id) === 'personal');
  const moved = new Set<string>();
  for (const row of rows) {
    if (accountKind(row.accountId) !== 'flex' || row.kind !== 'purchase' || !row.originalId) continue;
    for (const account of personalAccounts) {
      const original = byId.get(`${account}:${row.originalId}`);
      if (original?.kind === 'purchase' && original.amountPence === row.amountPence) moved.add(original.id);
    }
  }
  return rows.map(({ originalId, created, ...row }) => {
    const flexLabel = bareFlexLabel(row);
    if (flexLabel) row.flexLabel = true;
    const repaid = repayments.get(row.id);
    if (repaid) {
      return {
        ...row,
        kind: 'repayment',
        type: 'Flex repayment',
        internalTransfer: true,
        transferAccountId: repaid,
      };
    }
    const transferred = transfers.get(row.id);
    if (transferred) {
      return {
        ...row,
        kind: row.kind,
        type: 'Account transfer',
        internalTransfer: true,
        transferAccountId: transferred,
      };
    }
    if (moved.has(row.id)) return { ...row, kind: 'moved', type: 'Moved to Flex' };
    if (flexLabel && row.kind !== 'repayment' && row.kind !== 'refund') {
      return { ...row, kind: 'flex_movement', type: 'Flex movement' };
    }
    if (row.kind === 'refund' && originalId) {
      const original = byId.get(`${row.accountId}:${originalId}`);
      if (original?.kind === 'purchase' && !row.split) return { ...row, kind: row.kind, category: original.category };
    }
    return row as Transaction;
  });
}
