import assert from 'node:assert/strict';
import test from 'node:test';
import * as accountFlows from '../src/account-flows.ts';
import type { MonzoTransaction } from '../worker/monzo/api.ts';
import { discoverAccounts, normalizeMonzo, reconcileMonzo, type MonzoAccount } from '../worker/monzo/transactions.ts';

const personal = { id: 'acc_personal', type: 'uk_retail', created: '2025-01-01T00:00:00Z' };
const joint = { id: 'acc_joint', type: 'uk_retail_joint', created: '2025-01-01T00:00:00Z' };
const flex = { id: 'acc_flex', is_flex: true, type: 'uk_monzo_flex', created: '2025-01-01T00:00:00Z' };
const created = '2026-06-01T23:15:00Z';

function raw(
  id: string,
  account: { id: string },
  amount: number,
  fields: Partial<MonzoTransaction> = {},
): MonzoTransaction {
  return { id, account_id: account.id, amount, created, currency: 'GBP', ...fields };
}

function normalized(row: MonzoTransaction, account: MonzoAccount) {
  const result = normalizeMonzo(row, account);
  if (result.skipped) assert.fail(`Unexpectedly skipped as ${result.skipped}`);
  return result;
}

test('detects accounts, pairs repayment legs and preserves ordinary credits in cash flow', () => {
  const [standard, credit, ...others] = discoverAccounts({
    accounts: [personal, flex, { id: 'loan', type: 'uk_monzo_flex_backing_loan', is_flex: true, created }],
  });
  assert.equal(standard.kind, 'personal');
  assert.equal(credit.kind, 'flex');
  assert.deepEqual(others, []);

  const moved = { merchant: { name: 'Example' }, category: 'shopping' };
  const rows = reconcileMonzo([
    normalized(raw('a', personal, -12000, moved), standard),
    normalized(raw('b', flex, -12000, { ...moved, original_transaction_id: 'a' }), credit),
    normalized(raw('debit', personal, -4000, { description: 'Monzo Flex payment' }), standard),
    normalized(raw('credit', flex, 4000, { scheme: 'flex_repayment' }), credit),
    normalized(raw('credit-without-type', flex, 500, { merchant: { name: 'Example' } }), credit),
    normalized(raw('refund', flex, 2000, { is_refund: true, original_transaction_id: 'b' }), credit),
  ]);
  assert.deepEqual(
    rows.map(row => row.kind),
    ['moved', 'purchase', 'repayment', 'repayment', 'movement', 'refund'],
  );
  assert.equal(rows[0].dateStr, '2026-06-02');
  assert.equal(rows[0].timeStr, '00:15:00');
  assert.equal(rows[5].category, 'Shopping');
  assert.ok(rows.every(row => !('originalId' in row)));
  assert.deepEqual(
    rows.map(row => accountFlows.transactionFlow(row, true)),
    [
      { income: 0, spending: 12000 },
      { income: 0, spending: 12000 },
      null,
      null,
      { income: 0, spending: -500 },
      { income: 0, spending: -2000 },
    ],
  );
  assert.deepEqual(
    rows.slice(2, 4).map(row => accountFlows.transactionFlow(row, false)),
    [
      { income: 0, spending: 4000 },
      { income: 4000, spending: 0 },
    ],
  );
});

test('only unique opposite Flex-labelled entries on the same UK date count as repayments', () => {
  const [standard, credit] = discoverAccounts({ accounts: [personal, flex] });
  const exact = { description: 'Flex' };
  const rows = reconcileMonzo([
    normalized(raw('matched-debit', personal, -4000, exact), standard),
    normalized(raw('matched-credit', flex, 4000, exact), credit),
    normalized(raw('duplicate-debit-1', personal, -4500, exact), standard),
    normalized(raw('duplicate-debit-2', personal, -4500, exact), standard),
    normalized(raw('ambiguous-credit', flex, 4500, exact), credit),
    normalized(raw('separate-day', flex, 4500, { ...exact, created: '2026-06-03T00:00:00Z' }), credit),
    normalized(raw('unrelated', personal, -4500, { merchant: { name: 'Flex Cafe' } }), standard),
    normalized(raw('wrong-direction', personal, 4500, exact), standard),
  ]);
  assert.deepEqual(
    rows.map(row => row.kind),
    [
      'repayment',
      'repayment',
      'flex_movement',
      'flex_movement',
      'flex_movement',
      'flex_movement',
      'purchase',
      'flex_movement',
    ],
  );
  assert.deepEqual(
    rows.slice(0, 2).map(row => row.amountPence),
    [-4000, 4000],
  );
  assert.equal(rows.filter(row => row.internalTransfer).length, 2);
  assert.equal(accountFlows.transactionFlow(rows[5], true), null);
  assert.deepEqual(accountFlows.transactionFlow(rows[6], true), { income: 0, spending: 4500 });
});

test('pairs transfers between Personal and Joint by amount and time', () => {
  const [standard, shared] = discoverAccounts({ accounts: [joint, personal, flex] });
  assert.deepEqual([standard.kind, shared.kind], ['personal', 'joint']);
  const at = (time: string, fields: Partial<MonzoTransaction> = {}) => ({ created: `2026-06-01T${time}Z`, ...fields });
  const rows = reconcileMonzo([
    normalized(raw('out', personal, -30000, at('09:00:00')), standard),
    normalized(raw('in', joint, 30000, at('09:00:02')), shared),
    // Someone else pays in the same amount later that day.
    normalized(raw('partner', joint, 30000, at('12:00:00')), shared),
    normalized(raw('back', joint, -5000, at('10:00:00')), shared),
    normalized(raw('returned', personal, 5000, at('10:00:01')), standard),
    // A shop and a pot are not transfers between accounts.
    normalized(raw('shop', personal, -700, at('11:00:00', { merchant: { name: 'Shop' } })), standard),
    normalized(raw('credit', joint, 700, at('11:00:00')), shared),
    normalized(raw('pot', personal, -900, at('11:30:00', { description: 'pot_1' })), standard),
    normalized(raw('other', joint, 900, at('11:30:00')), shared),
    // Two possible matches are left alone.
    normalized(raw('unclear', personal, -1000, at('13:00:00')), standard),
    normalized(raw('first', joint, 1000, at('13:00:01')), shared),
    normalized(raw('second', joint, 1000, at('13:00:02')), shared),
  ]);
  assert.deepEqual(
    rows.filter(row => row.internalTransfer).map(row => row.id),
    ['personal:out', 'joint:in', 'joint:back', 'personal:returned'],
  );
  // The transfer disappears when the accounts are combined and counts when one is viewed alone.
  assert.equal(accountFlows.transactionFlow(rows[0], true), null);
  assert.deepEqual(accountFlows.transactionFlow(rows[0], false), { income: 0, spending: 30000 });
});

test('names bank payments after the payee and keeps the reference as the description', () => {
  const [standard] = discoverAccounts({ accounts: [personal] });
  const row = normalized(
    raw('rent', personal, -60000, { description: 'ref 10', counterparty: { name: ' Landlord ' } }),
    standard,
  );
  assert.deepEqual([row.name, row.desc], ['Landlord', 'ref 10']);
  assert.equal(
    normalized(raw('other', personal, -1, { description: 'ref 10', counterparty: {} }), standard).name,
    'ref 10',
  );
});

test('imports every open account and keeps the names given before', () => {
  const later = (id: string, type: string) => ({ id, type, created: '2025-06-01T00:00:00Z' });
  const second = later('acc_joint_2', 'uk_retail_joint');
  const business = later('acc_business', 'uk_business');
  const loan = { id: 'loan', type: 'uk_monzo_flex_backing_loan', is_flex: true, created };
  const accounts = [business, second, flex, loan, joint, { ...business, id: 'old', closed: true }, personal];
  const found = discoverAccounts({ accounts });
  assert.deepEqual(
    found.map(({ kind, id }) => [kind, id]),
    [
      ['personal', 'acc_personal'],
      ['joint', 'acc_joint'],
      ['joint-2', 'acc_joint_2'],
      ['flex', 'acc_flex'],
      ['business', 'acc_business'],
    ],
  );
  // The second joint account keeps its name when the first one closes.
  assert.deepEqual(
    discoverAccounts({ accounts: [second, personal] }, found).map(({ kind }) => kind),
    ['personal', 'joint-2'],
  );
  // An account found later does not take a name in use, even when it is older.
  assert.deepEqual(
    discoverAccounts({ accounts: [joint, second] }, [{ kind: 'joint', id: second.id }]).map(({ id }) => id),
    ['acc_joint_2', 'acc_joint'],
  );
});

test('pairs transfers between any two accounts and names the other side', () => {
  const second = { ...joint, id: 'acc_joint_2', created: '2025-06-01T00:00:00Z' };
  const [standard, first, other] = discoverAccounts({ accounts: [personal, joint, second] });
  const at = (time: string) => ({ created: `2026-06-01T${time}Z` });
  const rows = reconcileMonzo([
    normalized(raw('out', joint, -5000, at('09:00:00')), first),
    normalized(raw('in', second, 5000, at('09:00:01')), other),
    // Money in and out of the same account is not a transfer.
    normalized(raw('paid', personal, -700, at('10:00:00')), standard),
    normalized(raw('returned', personal, 700, at('10:00:01')), standard),
    // Either of two accounts could be the other side.
    normalized(raw('unclear', personal, -900, at('11:00:00')), standard),
    normalized(raw('one', joint, 900, at('11:00:01')), first),
    normalized(raw('two', second, 900, at('11:00:02')), other),
  ]);
  assert.deepEqual(
    rows.filter(row => row.internalTransfer).map(row => [row.id, row.transferAccountId]),
    [
      ['joint:out', 'joint-2'],
      ['joint-2:in', 'joint'],
    ],
  );
});

test("keeps the merchant's emoji and secure logo", () => {
  const [account] = discoverAccounts({ accounts: [personal] });
  const icons = (merchant: object | null) => {
    const { emoji, logo } = normalized(raw('icon', personal, -500, { merchant } as Partial<MonzoTransaction>), account);
    return { emoji, logo };
  };
  const logo = 'https://logos.example.com/shop.png';
  assert.deepEqual(icons({ name: 'Shop', emoji: '🍞', logo }), { emoji: '🍞', logo });
  assert.deepEqual(icons({ name: 'Shop', emoji: '', logo: '' }), { emoji: '', logo: undefined });
  assert.equal(icons({ name: 'Shop', logo: 'http://logos.example.com/shop.png' }).logo, undefined);
  assert.deepEqual(icons(null), { emoji: '', logo: undefined });
});

test("keeps each account's image and its owners' first names", () => {
  const image = 'https://images.example.com/personal.png';
  const [standard, shared, credit] = discoverAccounts({
    accounts: [
      {
        ...personal,
        owners: [{ preferred_first_name: 'ALEX', preferred_name: 'ALEX MORGAN' }],
        assets: { image_url: image },
      },
      { ...joint, owners: [{ preferred_first_name: 'MARY-JANE' }, { preferred_first_name: 'McKenzie' }, {}] },
      { ...flex, assets: { image_url: 'http://images.example.com/flex.png' } },
    ],
  });
  assert.deepEqual([standard.owners, standard.image], [['Alex'], image]);
  assert.deepEqual([shared.owners, shared.image], [['Mary-Jane', 'McKenzie'], undefined]);
  assert.deepEqual([credit.owners, credit.image], [[], undefined]);
});

test("describes payments by Monzo's schemes and counts card credits as refunds", () => {
  const [standard, credit] = discoverAccounts({ accounts: [personal, flex] });
  const shop = { merchant: { name: 'Shop' } };
  const describe = (scheme: string, amount: number, fields: Partial<MonzoTransaction> = {}, account = standard) => {
    const { kind, type } = normalized(raw(scheme, account, amount, { scheme, ...fields }), account);
    return [kind, type];
  };
  assert.deepEqual(describe('payport_faster_payments', -500), ['movement', 'Bank transfer']);
  assert.deepEqual(describe('p2p_payment', 500), ['movement', 'Monzo payment']);
  assert.deepEqual(describe('bacs', -500, shop), ['purchase', 'Direct Debit']);
  assert.deepEqual(describe('bacs', 500), ['movement', 'Bank transfer']);
  assert.deepEqual(describe('monzo_paid', -500), ['movement', 'Monzo plan']);
  assert.deepEqual(describe('rewards', 5), ['movement', 'Cashback']);
  assert.deepEqual(describe('uk_retail_pot', -500, { description: 'pot_1' }), ['movement', 'Pot transfer']);
  assert.deepEqual(describe('mastercard', -500, shop, credit), ['purchase', 'Card payment']);
  assert.deepEqual(describe('mastercard', 350, shop, credit), ['refund', 'Refund']);
  // A share of a bill that someone pays back names the shop too, but is not a refund from it.
  assert.deepEqual(describe('p2p_payment', 350, shop), ['movement', 'Monzo payment']);
  assert.deepEqual(describe('something_new', -500), ['movement', 'Account movement']);
});

test("matches repayments sent with Monzo's Flex scheme", () => {
  const [standard, credit] = discoverAccounts({ accounts: [personal, flex] });
  const fields = { scheme: 'monzo_flex', description: 'Flex' };
  const rows = reconcileMonzo([
    normalized(raw('out', personal, -4000, fields), standard),
    normalized(raw('in', flex, 4000, fields), credit),
    normalized(raw('unmatched', personal, -900, fields), standard),
  ]);
  assert.deepEqual(
    rows.map(({ type }) => type),
    ['Flex repayment', 'Flex repayment', 'Flex movement'],
  );
});

test('keeps split categories only when they account for the whole payment', () => {
  const [standard] = discoverAccounts({ accounts: [personal] });
  const split = (categories: Record<string, number>) =>
    normalized(raw('split', personal, -1000, { categories }), standard).split;
  assert.deepEqual(split({ eating_out: -400, groceries: -600 }), { 'Eating out': -400, Groceries: -600 });
  assert.equal(split({ eating_out: -400, groceries: -500 }), undefined);
  assert.equal(split({ groceries: -1000 }), undefined);
  assert.equal(split({ eating_out: 0, groceries: -1000 }), undefined);
  assert.equal(normalized(raw('none', personal, -1000), standard).split, undefined);
});

test('keeps hints about repeating payments, card checks, branches and foreign amounts', () => {
  const [standard] = discoverAccounts({ accounts: [personal] });
  const read = (amount: number, fields: Partial<MonzoTransaction>) => {
    const { recurringId, cardCheck, merchantGroup, localAmount, localCurrency } = normalized(
      raw('extra', personal, amount, fields),
      standard,
    );
    return { recurringId, cardCheck, merchantGroup, localAmount, localCurrency };
  };
  const nothing = {
    recurringId: undefined,
    cardCheck: undefined,
    merchantGroup: undefined,
    localAmount: undefined,
    localCurrency: undefined,
  };
  assert.deepEqual(read(-1000, { local_amount: -1000, local_currency: 'GBP', merchant: { group_id: '' } }), nothing);
  assert.deepEqual(read(-1000, { local_amount: -1200, local_currency: 'EUR', merchant: { group_id: 'grp_1' } }), {
    ...nothing,
    merchantGroup: 'grp_1',
    localAmount: -1200,
    localCurrency: 'EUR',
  });
  assert.equal(read(-1000, { metadata: { subscription_id: 'sub_1' } }).recurringId, 'sub_1');
  assert.equal(read(-1000, { metadata: { bacs_direct_debit_instruction_id: 'ddi_1' } }).recurringId, 'ddi_1');
  assert.equal(read(0, { metadata: { is_active_card_check: 'true' } }).cardCheck, true);
  assert.equal(read(-100, { metadata: { is_active_card_check: 'true' } }).cardCheck, undefined);
});
