import { isPotTransfer } from '../shared/pots.ts';
import type { DemoSnapshot, Pot, Transaction } from '../shared/snapshot.ts';

const monthCount = 24;
/** Held in each current account, pots included, before the first demo transaction. */
export const openingPence = { personal: 150000, joint: 80000 };
const pots: Record<'personal' | 'joint', Pot[]> = {
  personal: [
    { id: 'pot_demoEmergency', name: 'Emergency fund', balancePence: 480000, goalPence: 600000 },
    { id: 'pot_demoHoliday', name: 'Holiday', balancePence: 150000, goalPence: 200000 },
    { id: 'pot_demoGifts', name: 'Gifts', balancePence: 6000 },
  ],
  joint: [{ id: 'pot_demoRepairs', name: 'House repairs', balancePence: 120000, goalPence: 120000 }],
};

/** Merchants without one show their first letter. */
const emojis: Record<string, string> = {
  'Riverside Gym': '🏋️',
  'Maple Street Lettings': '🏠',
  'Maple Street Homes': '🏠',
  'Corner Market': '🛒',
  'Lantern TV': '📺',
  'City Rail': '🚆',
  'Supper Round': '🍕',
  'Corner Kitchen': '🍝',
  'Tempo Music': '🎵',
  'Hearth & Home': '🛋️',
  'Rowan Home Repairs': '🔧',
  'Marquee Films': '🎬',
  'Thimble & Thread': '🧵',
  'Kettle Coffee': '☕',
  'Pocket Deli': '🥪',
  'Harbour Cinema': '🍿',
  'Lamplight Books': '📚',
  'Brightside Energy': '💡',
  'Greenway Supermarket': '🥦',
  'Fernway Broadband': '🌐',
  'Olive & Thyme': '🫒',
  'Volt Electronics': '🔌',
  'Parcel Plus': '📦',
  Cloudnook: '☁️',
  'Clear Water': '💧',
  'Shield Home Insurance': '🛡️',
  'Stitch Box': '🧶',
  'Fern Fitness': '🌿',
  'Café Soleil': '🥐',
};

// Covers the 24 months ending with the current one, so the default period always has data.
export function demoTransactions(now = new Date()): Omit<DemoSnapshot, 'settings'> {
  const today = now.toISOString().slice(0, 10);
  const transactions: Transaction[] = [];
  const monthKey = (index: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthCount + 1 + index, 1)).toISOString().slice(0, 7);
  const push = (
    row: Pick<Transaction, 'id' | 'accountId' | 'kind' | 'dateStr' | 'name' | 'category' | 'type' | 'amountPence'> &
      Partial<Transaction>,
  ) => {
    if (row.dateStr <= today)
      transactions.push({ timeStr: '', emoji: emojis[row.name] ?? '', notes: '', desc: '', ...row });
  };

  for (let i = 0; i < monthCount; i++) {
    const month = monthKey(i);
    const addTo = (
      accountId: 'personal' | 'joint',
      id: string,
      name: string,
      category: string,
      amount: number,
      type = 'Card payment',
      fields: Partial<Transaction> = {},
    ) => {
      const day = id.slice(0, 2);
      push({
        id: `${accountId}:demo-${month}-${id}`,
        accountId,
        kind: 'movement',
        dateStr: `${month}-${day}`,
        name,
        category,
        type,
        amountPence: Math.round(amount * 100),
        ...fields,
      });
    };
    const add = (
      id: string,
      name: string,
      category: string,
      amount: number,
      type?: string,
      fields?: Partial<Transaction>,
    ) => addTo('personal', id, name, category, amount, type, fields);
    const addJoint = (id: string, name: string, category: string, amount: number, type?: string) =>
      addTo('joint', id, name, category, amount, type);
    add('01', 'Riverside Gym', 'Personal care', -24, 'Direct Debit');
    add('26', 'Alder & Finch', 'Income', 3225 + (i % 4) * 155, 'Bank transfer');
    // The payee's name changes, one payment is refunded and some rows arrive without a name.
    add('02', i < monthCount - 3 ? 'Maple Street Lettings' : 'Maple Street Homes', 'Bills', -1050, 'Direct Debit');
    add('04', 'Corner Market', 'Groceries', -(116 + i * 6));
    add('07', 'Lantern TV', 'Entertainment', -12.99);
    add('08', 'City Rail', 'Transport', -(82 + i * 2));
    add('09', 'Supper Round', 'Eating out', -(18.5 + i * 1.25));
    add('13', 'Corner Kitchen', 'Eating out', -(36 + (i % 3) * 8));
    // The price goes up last month.
    add('16', 'Tempo Music', 'Entertainment', i < monthCount - 2 ? -11.99 : -12.99, 'Card payment', {
      recurringId: 'sub_demoTempo',
    });
    add('12-plan', 'Extra', 'Bills', -3, 'Monzo plan', { recurringId: 'sub_demoPlan' });
    // Repeats without an ID, in a category that seldom does.
    add('13-parcel', 'Parcel Plus', 'Shopping', -7.99);
    if (i >= monthCount - 3) {
      add('20-cloud', 'Cloudnook', 'General', -8.49, 'Card payment', { recurringId: 'sub_demoCloud' });
    }
    if (i < monthCount - 5) add('25', 'Stitch Box', 'Shopping', -15, 'Card payment', { recurringId: 'sub_demoStitch' });
    // One month was free.
    if (i !== monthCount - 4) {
      add('17-pages', 'Pageturner', 'Entertainment', -8.99, 'Card payment', { recurringId: 'sub_demoPages' });
    }
    if (i % 3 === 1) add('15-water', 'Clear Water', 'Bills', -42, 'Direct Debit', { recurringId: 'ddi_demoWater' });
    if (i % 12 === 5) {
      add('14-cover', 'Shield Home Insurance', 'Bills', i < 12 ? -168 : -186, 'Direct Debit', {
        recurringId: 'ddi_demoCover',
      });
    }
    if (i === monthCount - 2) {
      add('28-check', 'Fern Fitness', 'Personal care', 0, 'Card payment', { cardCheck: true });
      add('21-trip', 'Café Soleil', 'Holidays', -12.85, 'Card payment', { localAmount: -1490, localCurrency: 'EUR' });
      // The same payment twice, a minute apart.
      add('28-again', 'Harbour Cinema', 'Entertainment', -23, 'Card payment', { timeStr: '19:04:10' });
      add('28-twice', 'Harbour Cinema', 'Entertainment', -23, 'Card payment', { timeStr: '19:05:02' });
    }
    add('18', 'Hearth & Home', 'Shopping', -(168 + (i % 5) * 56));
    if (i % 9 === 4) add('20', 'Rowan Home Repairs', 'Bills', -1850);
    add('21', 'Corner Market', 'Groceries', -(92 + i * 3));
    add('22', 'Rainy Day Savings', 'Savings', -250, 'Bank transfer');
    addTo('personal', '27-pot', 'pot_demoEmergency', 'Savings', -100, 'Pot transfer', {
      desc: 'pot_demoEmergency',
    });
    add('05', 'Marquee Films', 'Entertainment', 0);
    if (i % 2 === 0) add('10', `PP${200000000 + i * 7919}`, 'Family', -120, 'Account movement');
    if (i % 3 === 0) add('11', 'Thimble & Thread', 'Category 0000DemoHobbies01', -24);
    if (i === monthCount - 2) add('19', 'Hearth & Home', 'Shopping', 56);
    for (const [index, day] of ['03', '06', '12', '14', '17', '20', '24', '28'].entries()) {
      add(`${day}-coffee`, 'Kettle Coffee', 'Eating out', -(3.2 + ((i + index) % 4) * 0.65));
    }
    for (const [index, day] of ['05', '11', '19', '23'].entries()) {
      add(`${day}-lunch`, 'Pocket Deli', 'Eating out', -(6.75 + ((i * 2 + index) % 5) * 0.9));
    }
    if (i % 3 !== 1)
      add(i % 3 === 0 ? '08-film' : '23-film', 'Harbour Cinema', 'Entertainment', -(i % 2 === 0 ? 23 : 11.5));
    add('24-books', 'Lamplight Books', 'Shopping', -(14.99 + (i % 3) * 5));
    add('27', 'Brightside Energy', 'Bills', -(97 + (i % 5) * 16), 'Direct Debit');

    addTo('personal', '03', 'Joint account', 'Transfers', -300, 'Account transfer', {
      internalTransfer: true,
      transferAccountId: 'joint',
    });
    addTo('joint', '03', 'Alex Morgan', 'Transfers', 300, 'Account transfer', {
      internalTransfer: true,
      transferAccountId: 'personal',
    });
    addJoint('03-partner', 'Sam Morgan', 'Transfers', 300, 'Bank transfer');
    addTo('joint', '06', 'Greenway Supermarket', 'Groceries', -(120 + i * 3), 'Card payment', {
      merchantGroup: 'grp_demoGreenway',
      // Some of these shops include things for the house.
      ...(i % 4 === 2 && { split: { Groceries: -(90 + i * 3) * 100, Shopping: -3000 } }),
    });
    addJoint('10', 'Fernway Broadband', 'Bills', -38, 'Direct Debit');
    addJoint('15', 'Council Tax', 'Bills', -165, 'Direct Debit');
    addJoint('19', 'Olive & Thyme', 'Eating out', -(48 + (i % 4) * 12));
  }

  const purchaseMonth = monthKey(monthCount - 4);
  const repaymentMonth = monthKey(monthCount - 3);
  const repayment = {
    kind: 'repayment',
    internalTransfer: true,
    dateStr: `${repaymentMonth}-01`,
    name: 'Flex repayment',
    category: 'Transfers',
    type: 'Flex repayment',
  } as const;
  push({
    id: 'flex:purchase',
    accountId: 'flex',
    kind: 'purchase',
    dateStr: `${purchaseMonth}-18`,
    name: 'Volt Electronics',
    category: 'Shopping',
    type: 'Card payment',
    amountPence: -12000,
  });
  push({ ...repayment, id: 'flex:repayment', accountId: 'flex', transferAccountId: 'personal', amountPence: 4000 });
  push({
    ...repayment,
    id: 'personal:flex-repayment',
    accountId: 'personal',
    transferAccountId: 'flex',
    amountPence: -4000,
  });
  push({
    id: 'flex:refund',
    accountId: 'flex',
    kind: 'refund',
    dateStr: `${repaymentMonth}-04`,
    name: 'Volt Electronics',
    category: 'Shopping',
    type: 'Refund',
    amountPence: 2000,
  });

  const asOf = now.toISOString();
  // Money moved into a pot stays in the total.
  const sumOf = (accountId: Transaction['accountId']) =>
    transactions
      .filter(row => row.accountId === accountId && !isPotTransfer(row))
      .reduce((sum, row) => sum + row.amountPence, 0);
  const flexPence = sumOf('flex');
  // Follows from the transactions, so the balance agrees with the other demo figures.
  const balanceOf = (accountId: 'personal' | 'joint') => {
    const totalPence = openingPence[accountId] + sumOf(accountId);
    const potsPence = pots[accountId].reduce((sum, pot) => sum + pot.balancePence, 0);
    return { availablePence: totalPence - potsPence, totalPence, pots: pots[accountId], asOf };
  };
  return {
    source: 'demo',
    accounts: [
      { id: 'personal', label: 'Personal', balance: balanceOf('personal') },
      { id: 'joint', label: 'Joint', balance: balanceOf('joint') },
      {
        id: 'flex',
        label: 'Flex',
        balance: { availablePence: flexPence, totalPence: flexPence, pots: [], asOf },
      },
    ],
    transactions,
    fetchedAt: asOf,
  };
}
