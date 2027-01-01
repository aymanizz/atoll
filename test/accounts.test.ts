import assert from 'node:assert/strict';
import test from 'node:test';
import { accountLabels, accountMark } from '../shared/accounts.ts';

const describe = (accounts: { id: string; owners?: string[] }[]) => {
  const labels = accountLabels(accounts);
  return accounts.map(account => [labels.get(account.id), accountMark(account, accounts)]);
};

test('names accounts after their owners only when that tells them apart', () => {
  const alex = { id: 'personal', owners: ['Alex'] };
  assert.deepEqual(describe([alex, { id: 'joint', owners: ['Alex', 'Sam'] }]), [
    ['Personal', null],
    ['Joint', null],
  ]);
  assert.deepEqual(describe([alex, { id: 'personal-2', owners: ['Sam'] }]), [
    ['Personal (Alex)', 'A'],
    ['Personal (Sam)', 'S'],
  ]);
  // The names differ but the initials do not.
  assert.deepEqual(describe([alex, { id: 'personal-2', owners: ['Ali'] }]), [
    ['Personal (Alex)', '1'],
    ['Personal (Ali)', '2'],
  ]);
  for (const owners of [['Alex'], [], undefined]) {
    assert.deepEqual(describe([alex, { id: 'personal-2', owners }]), [
      ['Personal', '1'],
      ['Personal 2', '2'],
    ]);
  }
});
