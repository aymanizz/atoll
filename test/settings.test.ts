import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyChanges,
  isSettingsChange,
  noSettings,
  sectionChanges,
  type SavedSettings,
  type Settings,
  type SettingsChange,
} from '../shared/settings.ts';
import type { DemoSnapshot } from '../shared/snapshot.ts';
import type { Env } from '../worker/env.ts';
import local from '../worker/local.ts';
import { serveSettings } from '../worker/settings.ts';

const monthly = { name: 'Gym', frequency: 'Monthly', amountPence: null } as const;
const colors = { accent: '#ff4f40', tint: '#1d4f7c', strength: 2.5, income: '#00965c' };
const origin = 'https://dashboard.example.com';

const food = { name: 'Food', amountPence: 40000, covers: 'only' as const, categories: ['Groceries', 'Eating out'] };

const widget = {
  name: '',
  measure: 'spending',
  covers: 'only',
  categories: ['Groceries'],
  period: 'this-month',
  show: 'figure',
};
const everything = { ...widget, covers: 'except', categories: [] };

test('merges choices from several devices', () => {
  const start = applyChanges(noSettings.settings, [
    { section: 'categoryNames', key: 'a', value: 'Hobbies' },
    { section: 'recurring', key: 'gym', value: monthly },
  ]);
  const phone = sectionChanges('categoryNames', start.categoryNames, { a: 'Hobbies', b: 'Travel' });
  const laptop = sectionChanges('categoryNames', start.categoryNames, { a: 'Crafts' });
  assert.deepEqual(phone, [{ section: 'categoryNames', key: 'b', value: 'Travel' }]);
  assert.deepEqual(applyChanges(start, [...phone, ...laptop]).categoryNames, { a: 'Crafts', b: 'Travel' });
  assert.deepEqual(applyChanges(start, sectionChanges('recurring', start.recurring, {})).recurring, {});
  assert.deepEqual(sectionChanges('recurring', start.recurring, { gym: { ...monthly } }), []);
});

test('accepts only complete changes to known settings', () => {
  const change = { section: 'recurring', key: 'gym', value: monthly };
  assert.ok(isSettingsChange(change));
  assert.ok(isSettingsChange({ ...change, value: null }));
  for (const wrong of [
    null,
    { ...change, section: 'constructor' },
    { ...change, section: 'pay' },
    { ...change, key: 'x'.repeat(501) },
    { ...change, value: { ...monthly, amountPence: 1.5 } },
    { ...change, value: undefined },
    { section: 'movedPayees', key: 'a', value: 'yes' },
    { section: 'hiddenAccounts', key: 'joint', value: false },
    { section: 'recurringCategories', key: 'Bills', value: false },
    { section: 'theme', key: 'name', value: 'plaid' },
    { section: 'theme', key: 'look', value: 'plaid' },
    { section: 'theme', key: 'pebble', value: 'sunshine' },
    { section: 'theme', key: 'glassHue', value: 400 },
    { section: 'theme', key: 'toString', value: 'mint' },
    { section: 'theme', key: 'custom', value: { ...colors, accent: 'red' } },
    { section: 'theme', key: 'other', value: 'green' },
    { section: 'budgets', key: 'food', value: 40000 },
    { section: 'budgets', key: 'food', value: { ...food, amountPence: 12.5 } },
    { section: 'budgets', key: 'food', value: { ...food, categories: [] } },
    { section: 'budgets', key: 'food', value: { ...food, accounts: [] } },
    { section: 'budgets', key: 'food', value: { ...food, amountPence: 0 } },
    { section: 'budgets', key: 'food', value: { ...food, covers: 'some' } },
    { section: 'budgets', key: 'food', value: { ...food, carry: { from: '2026-02-30', pence: 0 } } },
    { section: 'budgets', key: 'food', value: { ...food, carry: { from: '2026-02-01', pence: -1 } } },
    { section: 'budgets', key: 'food', value: { ...food, categories: [1] } },
    { section: 'dismissed', key: 'a', value: 'yesterday' },
    { section: 'plan', key: 'savePence', value: 0 },
    { section: 'plan', key: 'savePence', value: 12.5 },
    { section: 'plan', key: 'other', value: 30000 },
    { section: 'emergency', key: 'pots', value: 'pot_1' },
    { section: 'emergency', key: 'pots', value: [1] },
    { section: 'emergency', key: 'other', value: ['pot_1'] },
    { section: 'widgets', key: 'a', value: { ...widget, categories: [] } },
    { section: 'widgets', key: 'a', value: { ...widget, measure: 'toString' } },
    { section: 'widgets', key: 'a', value: { ...widget, measure: 'income' } },
    { section: 'widgets', key: 'a', value: { ...widget, period: '2026-01-01..2026-02-01' } },
    { section: 'widgets', key: 'a', value: { ...widget, show: 'chart', compareWith: 'before' } },
    { section: 'widgets', key: 'a', value: { ...widget, period: 'all', compareWith: 'before' } },
    { section: 'widgets', key: 'a', value: { ...everything, measure: 'kept', show: 'categories' } },
    { section: 'widgets', key: 'a', value: { ...widget, name: 'x'.repeat(61) } },
    { section: 'widgets', key: 'a', value: { ...widget, description: 'x'.repeat(301) } },
    { section: 'widgets', key: 'a', value: { ...widget, plain: false } },
    { section: 'pages', key: 'a', value: { name: '', items: [] } },
    { section: 'pages', key: 'a', value: { name: 'Mine', items: [{ id: 'x', width: 'full', heading: '' }] } },
    { section: 'pages', key: 'a', value: { name: 'Mine', items: [{ id: 'x', width: 'half', heading: 'Bills' }] } },
    { section: 'pages', key: 'a', value: { name: 'Mine', items: [{ id: 'due', width: 'full', description: 'x' }] } },
    { section: 'menu', key: 'other', value: [] },
    { section: 'menu', key: 'hidden', value: [1] },
    { section: 'pages', key: 'a', value: { name: 'Mine', icon: 'toString', items: [] } },
    { section: 'pages', key: 'overview', value: { name: '', icon: 'star', items: [] } },
    { section: 'menu', key: 'groups', value: [{ id: 'main', name: 'Mine', items: [] }] },
    { section: 'menu', key: 'groups', value: [{ id: 'a', name: '', items: [] }] },
    { section: 'menu', key: 'groups', value: [{ id: 'a', name: 'Mine', items: [1] }] },
    { section: 'menu', key: 'groups', value: Array(21).fill({ id: 'a', name: 'Mine', items: [] }) },
    { section: 'pages', key: 'overview', value: { name: 'Mine', items: [] } },
    { section: 'pages', key: 'a', value: { name: 'Mine', items: [{ id: 'due', width: 'third' }] } },
    { section: 'pages', key: 'a', value: { name: 'Mine', items: Array(61).fill({ id: 'due', width: 'half' }) } },
  ]) {
    assert.equal(isSettingsChange(wrong), false);
  }
});

test('saves widgets and pages, including over settings from before there were any', () => {
  const { widgets: _, pages: __, menu: ___, ...earlier } = noSettings.settings;
  const start = applyChanges(earlier as Settings, []);
  assert.deepEqual([start.widgets, start.pages, start.menu], [{}, {}, {}]);
  const changes: SettingsChange[] = [
    { section: 'widgets', key: 'food', value: { ...widget, merchants: ['Corner Shop'], compareWith: 'last-year' } },
    { section: 'widgets', key: 'pay', value: { ...everything, measure: 'income', show: 'merchants' } },
    { section: 'pages', key: 'overview', value: { name: '', items: [{ id: 'food', width: 'half' }], hidden: ['due'] } },
    { section: 'widgets', key: 'note', value: { ...widget, description: 'For the week.', plain: true } },
    {
      section: 'pages',
      key: 'mine',
      value: {
        name: 'Mine',
        icon: 'star',
        items: [{ id: 'x', width: 'full', heading: 'Bills', description: 'Each month.' }],
      },
    },
    { section: 'menu', key: 'hidden', value: ['month', 'mine'] },
    {
      section: 'menu',
      key: 'groups',
      value: [
        { id: 'main', name: '', items: ['overview'] },
        { id: 'home', name: 'Home', items: ['mine'] },
      ],
    },
  ];
  assert.ok(changes.every(isSettingsChange));
  const saved = applyChanges(earlier as Settings, changes);
  assert.deepEqual(Object.keys(saved.widgets), ['food', 'pay', 'note']);
  assert.deepEqual([saved.pages.mine.name, saved.pages.mine.icon], ['Mine', 'star']);
  assert.deepEqual(saved.menu.hidden, ['month', 'mine']);
  assert.equal(saved.menu.groups?.[1].name, 'Home');
});

test('saves a theme, including over settings from before there were any', () => {
  const changes = sectionChanges('theme', {}, { name: 'custom', custom: colors });
  assert.ok(changes.every(isSettingsChange));
  const { theme: _, ...earlier } = noSettings.settings;
  assert.deepEqual(applyChanges(earlier as Settings, []).theme, {});
  const saved = applyChanges(earlier as Settings, changes);
  assert.deepEqual(saved.theme, { name: 'custom', custom: colors });
  // Another theme keeps the custom colours.
  assert.deepEqual(applyChanges(saved, sectionChanges('theme', saved.theme, { ...saved.theme, name: 'green' })).theme, {
    name: 'green',
    custom: colors,
  });
});

test('saves a look and its options beside the colours of the first look', () => {
  const before = { name: 'custom', custom: colors } as const;
  const after = { ...before, look: 'glass', glass: 'clear', glassHue: 30, pebble: 'mint' } as const;
  const changes = sectionChanges('theme', before, after);
  assert.ok(changes.every(isSettingsChange));
  assert.deepEqual(applyChanges({ ...noSettings.settings, theme: before }, changes).theme, after);
});

test('settings that still have the earlier choice for SQL can be read and changed', () => {
  const earlier = { ...noSettings.settings, advanced: { sql: true } } as Settings;
  const change = { section: 'categoryNames', key: 'a', value: 'Hobbies' } as const;
  assert.deepEqual(applyChanges(earlier, [change]), { ...noSettings.settings, categoryNames: { a: 'Hobbies' } });
  assert.ok(!isSettingsChange({ section: 'advanced', key: 'sql', value: true }));
});

test('starts with some recurring categories, and keeps them removed once the user does so', () => {
  const { recurringCategories: _, ...earlier } = noSettings.settings;
  const start = applyChanges(earlier as Settings, []);
  assert.deepEqual(start.recurringCategories, { Bills: true, Entertainment: true });
  const swap = sectionChanges('recurringCategories', start.recurringCategories, { Bills: true, Fitness: true });
  assert.ok(swap.every(isSettingsChange));
  // The first save over earlier settings changes the starting categories.
  assert.deepEqual(applyChanges(earlier as Settings, swap).recurringCategories, { Bills: true, Fitness: true });
  const none = applyChanges(start, sectionChanges('recurringCategories', start.recurringCategories, {}));
  assert.deepEqual(applyChanges(none, []).recurringCategories, {});
});

test('adds budgets and dismissed suggestions to settings from before there were any', () => {
  const { budgets: _, dismissed: __, ...earlier } = noSettings.settings;
  const start = applyChanges(earlier as Settings, []);
  assert.deepEqual([start.budgets, start.dismissed], [{}, {}]);
  const changes = [
    ...sectionChanges('budgets', start.budgets, { food }),
    ...sectionChanges('dismissed', start.dismissed, { 'large:1': '2026-12-01' }),
  ];
  assert.ok(changes.every(isSettingsChange));
  assert.deepEqual(applyChanges(earlier as Settings, changes).budgets, { food });
  const carrying = { ...food, carry: { from: '2026-02-01', pence: 0 } };
  assert.ok(isSettingsChange({ section: 'budgets', key: 'food', value: carrying }));
});

test('saves and removes a plan, including over settings from before there were any', () => {
  const { plan: _, ...earlier } = noSettings.settings;
  assert.deepEqual(applyChanges(earlier as Settings, []).plan, {});
  const on = sectionChanges('plan', {}, { savePence: 30000 });
  assert.ok(on.every(isSettingsChange));
  const saved = applyChanges(earlier as Settings, on);
  assert.deepEqual(saved.plan, { savePence: 30000 });
  assert.deepEqual(applyChanges(saved, sectionChanges('plan', saved.plan, {})).plan, {});
});

test('saves emergency pots and essentials, including over settings from before there were any', () => {
  const { emergency: _, ...earlier } = noSettings.settings;
  assert.deepEqual(applyChanges(earlier as Settings, []).emergency, {});
  // Choosing no categories is not the same as keeping the ones it starts with.
  const changes = sectionChanges('emergency', {}, { pots: ['pot_1'], categories: [] });
  assert.ok(changes.every(isSettingsChange));
  assert.deepEqual(applyChanges(earlier as Settings, changes).emergency, { pots: ['pot_1'], categories: [] });
});

test('checks paused and cancelled payments, and adds them to earlier settings', () => {
  const accepts = (value: unknown) => isSettingsChange({ section: 'holds', key: 'personal:tx_1', value });
  assert.ok(accepts({ kind: 'cancelled' }));
  assert.ok(accepts({ kind: 'paused' }));
  assert.ok(accepts({ kind: 'paused', until: '2028-02-29' }));
  for (const until of ['2027-02-29', '2027-13-01', 'soon', '', 5])
    assert.equal(accepts({ kind: 'paused', until }), false);
  assert.equal(accepts({ kind: 'cancelled', until: '2027-01-01' }), false);
  assert.equal(accepts({ kind: 'free' }), false);
  assert.equal(accepts('cancelled'), false);
  const { holds: _, ...earlier } = noSettings.settings;
  assert.deepEqual(applyChanges(earlier as Settings, []).holds, {});
});

test('saves settings only from the dashboard itself and keeps failures private', async () => {
  const saved: SettingsChange[][] = [];
  const send = (body: string, headers: Record<string, string> = { Origin: origin }, save?: () => Response) =>
    serveSettings(
      new Request(`${origin}/api/settings`, { method: 'POST', headers, body }),
      save ??
        (changes => {
          saved.push(changes);
          return Response.json(noSettings);
        }),
    );
  const changes = [{ section: 'movedPayees', key: 'a', value: true }];
  const body = JSON.stringify(changes);
  assert.equal((await send(body, {})).status, 403);
  assert.equal((await send(body, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await send('{')).status, 400);
  assert.equal((await send(JSON.stringify([{ ...changes[0], value: 1 }]))).status, 400);
  assert.equal((await send(`"${'x'.repeat(500_000)}"`)).status, 413);
  assert.deepEqual(saved, []);

  const response = await send(body);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(saved, [changes]);
  const failed = await send(body, { Origin: origin }, () => {
    throw new Error('internal detail');
  });
  assert.equal(failed.status, 502);
  assert.equal(await failed.text(), '');
  assert.equal((await serveSettings(new Request(`${origin}/api/settings`), () => assert.fail())).status, 405);
});

test('returns saved settings with the transactions, numbered by revision', async () => {
  const url = 'http://127.0.0.1:8787';
  const send = (path: string, options?: RequestInit) => local.fetch(new Request(url + path, options), {} as Env);
  const save = async (value: string) => {
    const response = await send('/api/settings', {
      method: 'POST',
      headers: { Origin: url },
      body: JSON.stringify([{ section: 'categoryNames', key: value, value }]),
    });
    return response.json<SavedSettings>();
  };
  const first = await save('One');
  const second = await save('Two');
  assert.equal(second.revision, first.revision + 1);
  const { settings } = await (await send('/api/transactions')).json<DemoSnapshot>();
  assert.deepEqual(settings, second);
  assert.deepEqual(settings.settings.categoryNames, { One: 'One', Two: 'Two' });
});

test('accepts budgets for several categories, and for everything', () => {
  for (const value of [food, { ...food, covers: 'except' }, { ...food, covers: 'except', categories: [] }]) {
    assert.ok(isSettingsChange({ section: 'budgets', key: 'food', value }));
  }
});

test('accepts a yearly budget and transactions left out of one', () => {
  const accepts = (changes: object) =>
    isSettingsChange({ section: 'budgets', key: 'food', value: { ...food, ...changes } });
  assert.ok(accepts({ period: 'year', leftOut: ['personal:tx_1'] }));
  assert.equal(accepts({ period: 'week' }), false);
  assert.equal(accepts({ leftOut: 'personal:tx_1' }), false);
  assert.equal(accepts({ leftOut: [1] }), false);
  assert.equal(accepts({ leftOut: Array(501).fill('a') }), false);
});

test('accepts a year start that every year has', () => {
  const accepts = (value: unknown, key = 'start') => isSettingsChange({ section: 'year', key, value });
  for (const start of ['01-01', '04-06', '02-28', '12-31']) assert.ok(accepts(start), start);
  for (const start of ['02-29', '04-31', '13-01', '00-10', '4-6', 406]) assert.equal(accepts(start), false);
  assert.equal(accepts('04-06', 'end'), false);
  const { year: _, ...earlier } = noSettings.settings;
  assert.deepEqual(applyChanges(earlier as Settings, []).year, {});
});
