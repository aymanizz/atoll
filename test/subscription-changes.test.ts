import assert from 'node:assert/strict';
import test from 'node:test';
import { subscriptionChanges, unpaidCardChecks } from '../src/subscription-changes.ts';
import { recurringSeries } from '../src/subscriptions.ts';

const day = (dateStr: string) => new Date(`${dateStr}T00:00:00`);
const row = (
  name: string,
  dateStr: string,
  amountPence: number,
  fields: { cardCheck?: true; merchantGroup?: string } = {},
) => ({
  id: `${name} ${dateStr}`,
  name,
  dateStr,
  date: day(dateStr),
  amountPence,
  category: 'Entertainment',
  ...fields,
});
const monthly = (name: string, from: number, prices: number[]) =>
  prices.map((pence, index) => row(name, `2026-${String(from + index).padStart(2, '0')}-05`, -pence));

test('lists what started, stopped and changed price since a date', () => {
  const rows = [
    ...monthly('Old', 1, [500, 500, 500, 500]),
    ...monthly('Music', 1, [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1200]),
    ...monthly('New', 9, [700, 700, 700, 700]),
  ];
  const changes = (since: string) =>
    subscriptionChanges(recurringSeries(rows), day(since), day('2026-01-05')).map(change => [
      change.kind,
      change.name,
      change.yearly,
    ]);
  assert.deepEqual(changes('2026-01-01'), [
    ['price', 'Music', 24],
    ['started', 'New', 84],
    ['stopped', 'Old', -60],
  ]);
  assert.deepEqual(changes('2026-12-01'), [['price', 'Music', 24]]);
});

test('lists what resumed and what the user cancelled', () => {
  const rows = [...monthly('Films', 1, [500, 500, 500, 500]), ...monthly('Films', 6, [500, 500])];
  const kinds = (holds = {}) =>
    subscriptionChanges(recurringSeries(rows, {}, undefined, holds), day('2026-01-01'), day('2026-01-05')).map(
      change => [change.kind, change.row.dateStr, change.yearly, change.kind === 'stopped' && change.cancelled],
    );
  assert.deepEqual(kinds(), [['resumed', '2026-06-05', 0, false]]);
  assert.deepEqual(kinds({ 'Films 2026-07-05': { kind: 'cancelled' } }), [['stopped', '2026-07-05', -60, true]]);
});

test('lists card checks only at merchants that were never paid', () => {
  const rows = [
    row('Trial', '2026-12-01', 0, { cardCheck: true }),
    row('Trial', '2026-12-03', 0, { cardCheck: true }),
    row('Shop', '2026-12-02', 0, { cardCheck: true }),
    row('Shop', '2025-02-02', -500),
    row('Branch A', '2026-12-02', 0, { cardCheck: true, merchantGroup: 'group' }),
    row('Branch B', '2026-05-02', -500, { merchantGroup: 'group' }),
    row('Long ago', '2026-08-02', 0, { cardCheck: true }),
    row('Cancelled', '2026-12-02', 0),
  ];
  assert.deepEqual(
    unpaidCardChecks(rows, day('2026-11-20')).map(({ id }) => id),
    ['Trial 2026-12-03'],
  );
});
