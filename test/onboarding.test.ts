import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChanges, isSettingsChange, noSettings, sectionChanges, type Settings } from '../shared/settings.ts';
import type { MonzoSnapshot } from '../shared/snapshot.ts';
import { clientProblems } from '../src/onboarding/client.ts';
import { availableSteps, currentStep, isFirstVisit, needsApproval } from '../src/onboarding/steps.ts';

const visit = (changes: object = {}) =>
  isFirstVisit({
    source: 'monzo',
    sync: { status: 'disconnected', issue: null },
    settings: noSettings,
    transactions: [],
    ...changes,
  } as unknown as MonzoSnapshot);

const state = {
  connected: false,
  needsApproval: false,
  canConnect: true,
  needsClient: true,
  personal: ['pay', 'recurring', 'theme'],
} as Parameters<typeof currentStep>[1];

test('opens by itself only for someone with no data, connection or settings', () => {
  assert.equal(visit(), true);
  for (const changes of [
    { transactions: [{}] },
    { sync: { status: 'ready', issue: null } },
    { sync: { status: 'reconnect', issue: 'consent' } },
    { settings: { ...noSettings, revision: 1 } },
    { source: 'demo' },
  ])
    assert.equal(visit(changes), false);
});

test('leaves out steps with nothing to do', () => {
  assert.deepEqual(availableSteps(state), ['welcome', 'client', 'connect', 'import', 'pay', 'recurring', 'theme']);
  assert.ok(!availableSteps({ ...state, needsClient: false }).includes('client'));
});

test('resumes at the step that the connection allows', () => {
  assert.equal(currentStep(undefined, state), 'welcome');
  assert.equal(currentStep('client', state), 'client');
  assert.equal(currentStep('connect', { ...state, canConnect: false }), 'client');
  // Monzo was disconnected on another device.
  assert.equal(currentStep('recurring', state), 'connect');
  // Back from Monzo, before the new step was saved.
  assert.equal(currentStep('connect', { ...state, connected: true }), 'import');
  assert.equal(currentStep('pay', { ...state, connected: true, needsApproval: true }), 'import');
  assert.equal(currentStep('pay', { ...state, connected: true }), 'pay');
  assert.equal(currentStep('moved', { ...state, connected: true }), 'recurring');
  // Accounts are chosen only when there are several, before anything that is worked out from them.
  assert.equal(currentStep('accounts', { ...state, connected: true }), 'pay');
  const several = { ...state, connected: true, personal: ['accounts', ...state.personal] } as typeof state;
  assert.equal(currentStep('accounts', several), 'accounts');
  assert.deepEqual(availableSteps(several).slice(3, 6), ['import', 'accounts', 'pay']);
});

test('waits for the approval but not for the import', () => {
  const waiting = { status: 'awaiting_approval', issue: null } as const;
  const importing = { status: 'syncing', issue: null } as const;
  assert.equal(needsApproval({ sync: waiting, transactions: [] }), true);
  assert.equal(needsApproval({ sync: importing, transactions: [] }), false);
  // Approving again does not interrupt someone who already has transactions.
  assert.equal(needsApproval({ sync: waiting, transactions: [{}] }), false);
});

test('saves progress with the other settings, including over older ones', () => {
  const { onboarding: _, ...earlier } = noSettings.settings;
  const started = applyChanges(earlier as Settings, sectionChanges('onboarding', {}, { step: 'client' }));
  assert.deepEqual(started.onboarding, { step: 'client' });
  const closed = applyChanges(started, sectionChanges('onboarding', started.onboarding, { closed: true }));
  assert.deepEqual(closed.onboarding, { closed: true });
  const change = { section: 'onboarding', key: 'step', value: 'pay' };
  assert.ok(isSettingsChange(change));
  assert.ok(!isSettingsChange({ ...change, value: 'elsewhere' }));
  assert.ok(!isSettingsChange({ ...change, key: 'closed', value: false }));
  assert.ok(!isSettingsChange({ ...change, key: 'secret', value: 'x' }));
});

test('notices a client copied into the wrong fields', () => {
  assert.deepEqual(clientProblems({ id: 'oauth2client_1', secret: 'mnzconf.x' }), {});
  assert.deepEqual(Object.keys(clientProblems({ id: '', secret: '' })), ['id', 'secret']);
  assert.deepEqual(Object.keys(clientProblems({ id: 'mnzconf.x', secret: 'oauth2client_1' })), ['id', 'secret']);
  assert.deepEqual(Object.keys(clientProblems({ id: 'oauth2client_1', secret: 'mnz conf' })), ['secret']);
});
