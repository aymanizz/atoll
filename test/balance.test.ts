import assert from 'node:assert/strict';
import test from 'node:test';
import type { Account } from '../shared/snapshot.ts';
import { balanceTotals } from '../src/balance.ts';

const account = (id: Account['id'], availablePence: number, totalPence = availablePence): Account => ({
  id,
  label: id,
  balance: { availablePence, totalPence, pots: [], asOf: '2026-12-24T06:00:00Z' },
});

test('deducts what is owed on Flex from the total and keeps the parts adding up', () => {
  const personal = account('personal', 50000, 80000);
  const joint = account('joint', 20000);
  const flex = account('flex', -15000);
  const all = balanceTotals([personal, joint, flex]);
  assert.deepEqual(all, { totalPence: 85000, availablePence: 70000, potsPence: 30000, flexPence: -15000 });
  assert.equal(all.availablePence + all.potsPence + all.flexPence!, all.totalPence);

  assert.equal(balanceTotals([personal]).totalPence, 80000);
  assert.equal(balanceTotals([account('personal', 1000), flex]).totalPence, -14000);
  assert.deepEqual(balanceTotals([joint, { ...flex, balance: null }]), {
    totalPence: 20000,
    availablePence: 20000,
    potsPence: 0,
    flexPence: null,
  });
});
