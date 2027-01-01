import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../shared/snapshot.ts';
import {
  customCategories,
  readableTransactions,
  renameCategories,
  unnamedPayment,
} from '../src/readable-transactions.ts';

let nextId = 0;
const row = (fields: Partial<Transaction>): Transaction => ({
  id: `personal:${nextId++}`,
  accountId: 'personal',
  kind: 'movement',
  dateStr: '2026-01-10',
  timeStr: '',
  name: 'Shop',
  desc: '',
  category: 'Shopping',
  type: 'Account movement',
  emoji: '',
  notes: '',
  amountPence: -100,
  ...fields,
});

test('replaces references, long numbers and pot IDs with readable names', () => {
  const rows = readableTransactions(
    [
      row({ name: 'PP1234567890', desc: 'PP1234567890' }),
      row({ name: '1111222233334444', desc: '1111222233334444' }),
      row({ name: 'Landlord', desc: '1111222233334444', notes: 'Rent' }),
      row({ name: 'pot_0000Example', desc: 'pot_0000Example' }),
      row({ name: 'PP Shop 12' }),
    ],
    {},
  );
  assert.deepEqual(
    rows.map(({ name, desc, notes }) => [name, desc, notes]),
    [
      [unnamedPayment, 'PP1234567890', 'Reference PP1234567890'],
      [unnamedPayment, 'Ending 4444', 'Reference Ending 4444'],
      ['Landlord', 'Ending 4444', 'Rent'],
      ['Pot transfer', 'pot_0000Example', ''],
      ['PP Shop 12', '', ''],
    ],
  );
  assert.doesNotMatch(JSON.stringify(rows), /1111222233334444/);
});

test("gives transfers the pot's image and leaves other rows alone", () => {
  const image = 'https://images.example.com/pot.webp';
  const shop = 'https://images.example.com/shop.png';
  const rows = readableTransactions(
    [row({ desc: 'pot_1' }), row({ desc: 'pot_2' }), row({ logo: shop })],
    {},
    {
      pot_1: image,
    },
  );
  assert.deepEqual(
    rows.map(({ logo }) => logo),
    [image, undefined, shop],
  );
});

test('shows the names given to custom categories and lists the ones to name', () => {
  const key = 'Category 0000Example00001234';
  const rows = [row({ category: key }), row({ category: key }), row({ category: key, name: 'Cafe' }), row({})];
  const categories = (names: Record<string, string>) =>
    readableTransactions(rows, names).map(({ category }) => category);
  assert.equal(categories({})[0], 'Unnamed category 1234');
  assert.deepEqual(categories({ [key]: 'Hobbies' }), ['Hobbies', 'Hobbies', 'Hobbies', 'Shopping']);
  assert.deepEqual(customCategories(rows), [{ key, count: 3, examples: ['Shop', 'Cafe'] }]);
});

test('saves only the category names that were edited, and removes the ones left empty', () => {
  const names = { one: 'Hobbies', two: 'Pets', three: 'Garden' };
  assert.deepEqual(renameCategories(names, { two: '  ', three: ' Plants ', four: 'Gifts', five: '' }), {
    one: 'Hobbies',
    three: 'Plants',
    four: 'Gifts',
  });
  assert.deepEqual(renameCategories(names, {}), names);
});

test("names the parts of a split payment and Monzo's own plan", () => {
  const custom = 'Category 0000AbCdEfGh1234';
  const split = { Groceries: -60, [custom]: -40 };
  const [named, plan] = readableTransactions([row({ split }), row({ name: 'Extra', type: 'Monzo plan' })], {
    [custom]: 'Groceries',
  });
  assert.deepEqual(named.split, { Groceries: -100 });
  assert.equal(plan.name, 'Monzo Extra');
  assert.deepEqual(
    customCategories([row({ split })]).map(({ key }) => key),
    [custom],
  );
});
