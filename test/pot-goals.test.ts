import assert from 'node:assert/strict';
import test from 'node:test';
import type { Account, Pot } from '../shared/snapshot.ts';
import { potGoals, potImages } from '../src/pot-goals.ts';

const account = (id: string, pots: Pot[], images?: Record<string, string>): Account => ({
  id,
  label: id,
  balance: { availablePence: 0, totalPence: 0, pots, asOf: '2026-05-31T06:00:00Z' },
  potImages: images,
});

test('measures progress towards each goal and leaves out pots without one', () => {
  const pot = (balancePence: number, goalPence?: number): Pot => ({ name: 'Pot', balancePence, goalPence });
  const accounts = [
    account('personal', [pot(100000, 300000), pot(9999, 10000), pot(500), pot(0, 100)]),
    account('joint', [pot(100, 100), pot(150, 100)]),
    { ...account('joint-2', []), balance: null },
  ];
  assert.deepEqual(
    potGoals(accounts).map(({ accountLabel, percent, leftPence }) => [accountLabel, percent, leftPence]),
    [
      ['personal', 33, 200000],
      ['personal', 99, 1],
      ['personal', 0, 100],
      ['joint', 100, 0],
      ['joint', 100, 0],
    ],
  );
  assert.equal(new Set(potGoals(accounts).map(({ key }) => key)).size, 5);
});

test('collects pot images from every account', () => {
  assert.deepEqual(
    potImages([account('personal', [], { a: '1' }), account('flex', []), account('joint', [], { b: '2' })]),
    {
      a: '1',
      b: '2',
    },
  );
});
