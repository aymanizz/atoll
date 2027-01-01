import assert from 'node:assert/strict';
import test from 'node:test';
import { noSettings } from '../shared/settings.ts';
import type { MonzoSnapshot, SyncPhase } from '../shared/snapshot.ts';
import { shouldSync } from '../src/auto-sync.ts';
import { demoTransactions } from '../worker/demo.ts';

const now = Date.parse('2026-12-25T12:00:00Z');
const minutesAgo = (minutes: number) => now - minutes * 60_000;

const monzo = (status: SyncPhase, updated: number | null): MonzoSnapshot => ({
  source: 'monzo',
  accounts: [],
  transactions: [],
  accountsLeftOut: null,
  liveUpdates: { on: false, last: null },
  fetchedAt: updated === null ? null : new Date(updated).toISOString(),
  sync: { status, issue: null },
  setup: { client: 'saved', tokenKey: true, mcp: false },
  settings: noSettings,
});

test('syncs old data on opening, but not fresh data', () => {
  assert.equal(shouldSync(monzo('ready', minutesAgo(6)), 0, now), true);
  assert.equal(shouldSync(monzo('stale', minutesAgo(6)), 0, now), true);
  assert.equal(shouldSync(monzo('ready', null), 0, now), true);
  assert.equal(shouldSync(monzo('ready', minutesAgo(4)), 0, now), false);
});

test('does not repeat an attempt that left the data old', () => {
  assert.equal(shouldSync(monzo('stale', minutesAgo(600)), minutesAgo(4), now), false);
  assert.equal(shouldSync(monzo('stale', minutesAgo(600)), minutesAgo(6), now), true);
});

test('leaves a connection that is busy, unfinished or made up alone', () => {
  for (const status of ['disconnected', 'awaiting_approval', 'syncing', 'reconnect'] as const) {
    assert.equal(shouldSync(monzo(status, minutesAgo(600)), 0, now), false);
  }
  assert.equal(shouldSync(null, 0, now), false);
  const demo = { ...demoTransactions(new Date(minutesAgo(600))), settings: noSettings };
  assert.equal(shouldSync(demo, 0, now), false);
});
