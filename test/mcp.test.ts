import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { applyChanges, noSettings, type Settings, type SettingsChange } from '../shared/settings.ts';
import type { MonzoSnapshot, Transaction } from '../shared/snapshot.ts';
import { demoTransactions } from '../worker/demo.ts';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';
import { saveChanges } from '../worker/mcp/edit-tools.ts';
import { answerAssistant } from '../worker/mcp/server.ts';
import { MonzoStore } from '../worker/monzo/store.ts';
import { memoryStorage } from './memory-storage.ts';

const now = new Date('2026-12-24T12:00:00Z');
const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
const message = (method: string, params: object = {}) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });

/** The result of a message, which older clients are sent as a stream with one event. */
async function resultOf(response: Response) {
  const text = await response.text();
  return JSON.parse(/^data: (.+)$/m.exec(text)?.[1] ?? text).result;
}

interface Tool {
  name: string;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean };
}
const changesSomething = ({ annotations }: Tool) => !annotations.readOnlyHint;

/** The assistant's view of the demo data, or of other transactions, with settings that it can change. */
function demo(t: TestContext, changes: SettingsChange[] = [], write = true, transactions?: Transaction[]) {
  t.mock.timers.enable({ apis: ['Date'], now });
  const access: SettingsChange[] = write ? [{ section: 'assistant', key: 'access', value: 'write' }] : [];
  let settings: Settings = applyChanges(noSettings.settings, [...access, ...changes]);
  const saved: SettingsChange[] = [];
  const data = demoTransactions(now);
  const store = {
    snapshot: (): MonzoSnapshot => ({
      transactions: transactions ?? data.transactions,
      accounts: data.accounts.map(account => ({
        ...account,
        status: 'connected',
        lastSync: now.toISOString(),
        complete: true,
        available: true,
        cutShort: false,
        coverage: [],
      })),
      source: 'monzo',
      accountsLeftOut: null,
      liveUpdates: { on: false, last: null },
      fetchedAt: now.toISOString(),
      sync: { status: 'ready', issue: null },
      setup: { client: 'saved', tokenKey: true, mcp: true },
      settings: { revision: 1, settings },
    }),
    settings: () => settings,
    save: (next: SettingsChange[]) => {
      saved.push(...next);
      settings = applyChanges(settings, next);
      return true;
    },
  };
  const send = async (method: string, params?: object) =>
    resultOf(
      await answerAssistant(
        new Request('https://store/mcp', { method: 'POST', headers, body: message(method, params) }),
        store,
      ),
    );
  const attempt = async (name: string, args: object = {}) => {
    const { content, isError } = await send('tools/call', { name, arguments: args });
    return { failed: isError === true, text: content[0].text as string };
  };
  const call = async (name: string, args?: object) => {
    const { failed, text } = await attempt(name, args);
    assert.ok(!failed, text);
    return JSON.parse(text);
  };
  const refused = async (name: string, args: object, reason: RegExp) => {
    const before = saved.length;
    const { failed, text } = await attempt(name, args);
    assert.ok(failed, text);
    assert.match(text, reason);
    assert.equal(saved.length, before);
  };
  const tools = async () => (await send('tools/list')).tools as Tool[];
  return { store, data, send, attempt, call, refused, tools, saved, settings: () => settings };
}

test('reads only until the owner allows changes', async t => {
  const { tools, attempt, settings, saved } = demo(t, [], false);
  const before = settings();
  assert.ok(!(await tools()).some(changesSomething));
  for (const [name, args] of [
    ['set_budget', { amount: 300, categories: ['Groceries'] }],
    ['set_moved_payee', { payee: 'Rainy Day Savings', saved_or_moved: false }],
  ] as const) {
    await assert.rejects(attempt(name, args), name);
  }
  assert.deepEqual(saved, []);
  assert.deepEqual(settings(), before);
});

test('says which tools change something, so that an assistant can ask first', async t => {
  const { tools, call, saved } = demo(t);
  const listed = await tools();
  assert.ok(listed.some(changesSomething));
  // What it calls reading saves nothing.
  const needed: Record<string, object> = { summarize_spending: { group_by: 'month' } };
  for (const { name } of listed.filter(entry => !changesSomething(entry))) await call(name, needed[name]);
  assert.deepEqual(saved, []);
  assert.ok(listed.find(({ name }) => name === 'delete_budget')?.annotations.destructiveHint);
});

test('an assistant cannot raise its access, show hidden accounts or save anything invalid', t => {
  const { store, saved } = demo(t);
  for (const change of [
    { section: 'assistant', key: 'access', value: 'write' },
    { section: 'assistant', key: 'access', value: null },
    { section: 'hiddenAccounts', key: 'flex', value: null },
    { section: 'onboarding', key: 'finished', value: true },
    { section: 'budgets', key: 'a', value: { name: '', amountPence: -1, covers: 'only', categories: ['x'] } },
    { section: 'nothing', key: 'a', value: true },
  ]) {
    const allowed: SettingsChange = { section: 'categoryNames', key: 'a', value: 'b' };
    assert.throws(() => saveChanges(store, [allowed, change as SettingsChange]), /not allowed/);
  }
  assert.deepEqual(saved, []);
});

const payment = (
  dateStr: string,
  name: string,
  category: string,
  pounds: number,
  changes: Partial<Transaction> = {},
) => ({
  id: `${dateStr} ${name} ${pounds}`,
  accountId: 'personal',
  kind: 'purchase' as const,
  dateStr,
  timeStr: '',
  name,
  desc: '',
  category,
  type: 'Card payment',
  emoji: '',
  notes: '',
  amountPence: Math.round(pounds * 100),
  ...changes,
});

test('takes refunds off spending, and leaves out transfers between the owner’s accounts', async t => {
  const own = { internalTransfer: true, kind: 'moved' as const };
  const { call } = demo(t, [], false, [
    payment('2026-12-10', 'Corner Market', 'Groceries', -45.5),
    payment('2026-12-08', 'Corner Market', 'Groceries', -20.25),
    payment('2026-12-07', 'Corner Market', 'Groceries', 5, { kind: 'refund' }),
    payment('2026-12-05', 'Joint', 'Transfers', -500, { ...own, transferAccountId: 'joint' }),
    payment('2026-12-05', 'Personal', 'Transfers', 500, { ...own, accountId: 'joint', transferAccountId: 'personal' }),
    payment('2026-12-01', 'Alder & Finch', 'Income', 2000, { kind: 'movement', type: 'Faster payment' }),
    payment('2026-11-20', 'City Rail', 'Transport', -30),
  ]);
  const byMonth = await call('summarize_spending', { group_by: 'month' });
  assert.deepEqual([byMonth.income, byMonth.spending], [2000, 90.75]);
  assert.deepEqual(
    byMonth.months.map(({ month, spending }: { month: string; spending: number }) => [month, spending]).sort(),
    [
      ['2026-11', 30],
      ['2026-12', 60.75],
    ],
  );
  const { categories } = await call('summarize_spending', { group_by: 'category' });
  assert.deepEqual(categories, [
    { name: 'Groceries', spending: 60.75 },
    { name: 'Transport', spending: 30 },
  ]);
  const december = await call('summarize_spending', { group_by: 'merchant', from: '2026-12-01', to: '2026-12-31' });
  assert.equal(december.spending, 60.75);
  assert.deepEqual(
    december.merchants.map(({ name, spending }: { name: string; spending: number }) => [name, spending]),
    [['Corner Market', 60.75]],
  );
  const { thisMonth } = await call('get_overview');
  assert.deepEqual([thisMonth.month, thisMonth.income, thisMonth.spending], ['2026-12', 2000, 60.75]);
});

test('lists what still repeats, and what has stopped only when asked', async t => {
  const months = ['12', '11', '10', '09', '08', '07', '06', '05', '04', '03'];
  const { call } = demo(t, [], false, [
    ...months.map(month => payment(`2026-${month}-03`, 'Tempo Music', 'Entertainment', -10.99)),
    ...months.slice(5).map(month => payment(`2026-${month}-02`, 'Stitch Box', 'Entertainment', -15)),
  ]);
  const names = async (args: object) =>
    (await call('list_recurring_payments', args)).payments.map(({ name }: { name: string }) => name).sort();
  const { payments } = await call('list_recurring_payments');
  assert.deepEqual([payments[0].amount, payments[0].nextDue], [10.99, '2027-01-03']);
  assert.deepEqual(await names({}), ['Tempo Music']);
  assert.deepEqual(await names({ include_ended: true }), ['Stitch Box', 'Tempo Music']);
});

test('searches in pages, up to a limit', async t => {
  const { call, refused, data } = demo(t);
  const first = await call('search_transactions', { limit: 3 });
  assert.equal(first.transactions.length, 3);
  assert.equal(first.nextOffset, 3);
  const second = await call('search_transactions', { limit: 3, offset: 3 });
  assert.ok(!first.transactions.some(({ id }: { id: string }) => id === second.transactions[0].id));
  assert.equal((await call('search_transactions')).transactions.length, 50);
  const last = await call('search_transactions', { offset: first.matches - 1 });
  assert.equal(last.transactions.length, 1);
  assert.ok(!('nextOffset' in last));
  assert.ok(first.matches <= data.transactions.length);

  const gym = await call('search_transactions', { search: 'riverside gym', from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual([gym.matches, gym.total], [1, -24]);
  const large = await call('search_transactions', { direction: 'out', min_amount: 100, sort: 'largest', limit: 200 });
  const amounts = large.transactions.map(({ amount }: { amount: number }) => amount);
  assert.ok(amounts.every((amount: number) => amount <= -100));
  assert.deepEqual(
    amounts,
    amounts.toSorted((a: number, b: number) => a - b),
  );
  await refused('search_transactions', { limit: 201 }, /limit/);
  await refused('search_transactions', { from: '2026-02-30' }, /date that exists/);
  await refused('search_transactions', { account: 'savings' }, /Accounts: Personal, Joint, Flex/);
  await refused('search_transactions', { category: 'nothing' }, /Categories: /);
});

test('hidden accounts stay hidden', async t => {
  const { call, refused } = demo(t, [{ section: 'hiddenAccounts', key: 'joint', value: true }]);
  const overview = await call('get_overview');
  assert.ok(overview.accounts.every(({ id }: { id: string }) => id !== 'joint'));
  await refused('search_transactions', { account: 'joint' }, /No account/);
  const { transactions } = await call('search_transactions', { limit: 200 });
  assert.ok(transactions.every(({ account }: { account: string }) => account !== 'Joint'));
});

test('adds, changes and deletes a budget as Settings does', async t => {
  const { call, refused, settings, store } = demo(t);
  const added = await call('set_budget', { amount: 300, categories: ['groceries'], carry_over: true });
  const [{ id }] = added.budgets;
  assert.deepEqual(settings().budgets[id], {
    name: '',
    amountPence: 30000,
    covers: 'only',
    categories: ['Groceries'],
    carry: { from: '2026-12-01', pence: 0 },
  });

  // What was carried over before a change is kept, though the new amount says nothing about earlier months.
  store.save([
    {
      section: 'budgets',
      key: id,
      value: { ...settings().budgets[id], amountPence: 100_000, carry: { from: '2026-11-01', pence: 0 } },
    },
  ]);
  const { carriedOver } = (await call('list_budgets')).budgets[0];
  assert.ok(carriedOver > 0);
  await call('set_budget', { id, amount: 50 });
  assert.deepEqual(settings().budgets[id].carry, { from: '2026-12-01', pence: Math.round(carriedOver * 100) });
  assert.deepEqual(settings().budgets[id].categories, ['Groceries']);

  await call('set_budget', { id, period: 'year', carry_over: false, name: 'Food' });
  assert.deepEqual(settings().budgets[id], {
    name: 'Food',
    amountPence: 5000,
    covers: 'only',
    categories: ['Groceries'],
    period: 'year',
  });

  // Every account is the same as not choosing any.
  const [joint] = (await call('set_budget', { id, accounts: ['Joint'] })).budgets;
  assert.deepEqual([joint.accounts, settings().budgets[id].accounts], ['Joint', ['joint']]);
  await call('set_budget', { id, amount: 60 });
  assert.deepEqual(settings().budgets[id].accounts, ['joint']);
  const [every] = (await call('set_budget', { id, accounts: [] })).budgets;
  assert.deepEqual([every.accounts, settings().budgets[id].accounts], ['All accounts', undefined]);
  await refused('set_budget', { id, accounts: ['Nope'] }, /No account is called/);

  await refused('set_budget', { amount: 10, categories: ['Nope'] }, /No category is called/);
  await refused('set_budget', { amount: 10 }, /needs an amount and its categories/);
  await refused('set_budget', { amount: 0.001, categories: ['Groceries'] }, /not allowed/);
  await refused('set_budget', { id: 'constructor', amount: 10 }, /No budget has that ID/);
  await refused('delete_budget', { id: 'nope' }, /No budget has that ID/);
  assert.deepEqual((await call('delete_budget', { id })).budgets, []);
  assert.deepEqual(settings().budgets, {});
});

test('changes the other choices that Settings offers', async t => {
  const { call, refused, settings } = demo(t);
  const { customCategories } = await call('get_settings');
  await call('rename_category', { category: customCategories[0].id, name: 'Hobbies' });
  assert.deepEqual(settings().categoryNames, { [customCategories[0].id]: 'Hobbies' });
  await call('rename_category', { category: 'hobbies', name: '' });
  assert.deepEqual(settings().categoryNames, {});
  await refused('rename_category', { category: 'Groceries', name: 'Food' }, /No custom category/);

  await call('set_recurring_payment', { payee: 'riverside gym', frequency: 'never' });
  assert.deepEqual(
    Object.values(settings().recurring).map(({ name, frequency }) => [name, frequency]),
    [['Riverside Gym', 'never']],
  );
  await call('set_recurring_payment', { payee: 'Riverside Gym', frequency: 'automatic' });
  assert.deepEqual(settings().recurring, {});

  await call('set_recurring_categories', { categories: ['Bills'] });
  assert.deepEqual(settings().recurringCategories, { Bills: true });

  const { payments } = await call('list_recurring_payments');
  const { id } = payments.find(({ name }: { name: string }) => name === 'Council Tax');
  await call('mark_recurring_payment', { id, status: 'paused', until: '2027-02-01' });
  assert.deepEqual(Object.values(settings().holds), [{ kind: 'paused', until: '2027-02-01' }]);
  await refused('mark_recurring_payment', { id, status: 'paused', until: '2026-12-24' }, /after today/);
  await call('mark_recurring_payment', { id, status: 'active' });
  assert.deepEqual(settings().holds, {});

  await call('set_pay_source', { payer: 'alder & finch', frequency: 'Monthly', late_pay_counts_next_month: true });
  assert.deepEqual(
    Object.values(settings().pay).map(({ name, countsTowards }) => [name, countsTowards]),
    [['Alder & Finch', 'next']],
  );
  await refused('set_pay_source', { payer: 'Nobody', frequency: 'Monthly' }, /No income/);

  const { savedOrMovedPayees } = await call('get_settings');
  assert.ok(savedOrMovedPayees.includes('Rainy Day Savings'));
  await call('set_moved_payee', { payee: 'Rainy Day Savings', saved_or_moved: false });
  assert.ok(!(await call('get_settings')).savedOrMovedPayees.includes('Rainy Day Savings'));
});

test('adds a widget to a page, and replaces it where it is', async t => {
  const page = { name: 'Food', icon: 'food', items: [] };
  const { call, refused, settings } = demo(t, [{ section: 'pages', key: 'food', value: page }]);
  const widget = { measure: 'spending', categories: ['groceries'], period: 'this-month', show: 'figure' };
  const { id } = await call('set_widget', { ...widget, page: 'food', width: 'full', accounts: ['Joint'] });
  const rule = {
    name: '',
    measure: 'spending',
    covers: 'only',
    categories: ['Groceries'],
    period: 'this-month',
    show: 'figure',
  };
  assert.deepEqual(settings().widgets[id], { ...rule, accounts: ['joint'] });
  assert.deepEqual(settings().pages.food, { ...page, items: [{ id, width: 'full' }] });

  await call('set_widget', { id, ...widget, name: 'Food shops' });
  assert.deepEqual(settings().widgets[id], { ...rule, name: 'Food shops', accounts: ['joint'] });
  await call('set_widget', { id, ...widget, accounts: [] });
  assert.deepEqual(settings().widgets[id], rule);
  assert.equal(settings().pages.food.items.length, 1);

  // The Overview keeps its own widgets.
  const second = await call('set_widget', widget);
  const { pages, madeByOwner } = await call('list_widgets');
  const overview = pages.find(({ name }: { name: string }) => name === 'Overview').widgets;
  assert.equal(overview.at(-1).id, second.id);
  assert.ok(overview.some((item: { id: string }) => item.id === 'balance'));
  assert.equal(madeByOwner.length, 2);

  await refused('set_widget', { ...widget, page: 'Trains' }, /Pages: Overview, Food/);
  await refused('set_widget', { ...widget, categories: ['Nope'] }, /No category is called .*Nope/);
  await refused('set_widget', { ...widget, accounts: ['Nope'] }, /No account is called/);
  await refused('set_widget', { ...widget, id: 'constructor' }, /No widget of this kind/);
  await refused('set_widget', { ...widget, id: 'balance' }, /No widget of this kind/);
});

test('adds a SQL widget, and checks its filters', async t => {
  const widget = {
    name: 'Shops',
    queries: [{ sql: 'SELECT name, count(*) AS visits FROM transactions WHERE category = $kind GROUP BY name' }],
    filters: [{ name: 'kind', label: 'Kind', kind: 'column', column: 'category', value: 'Groceries' }],
    show: 'list',
  };
  const { call, refused, settings } = demo(t);
  assert.match((await call('get_widget_guide')).guide, /all_transactions/);
  const { id } = await call('set_sql_widget', widget);
  assert.deepEqual(settings().sqlWidgets[id], { ...widget, queries: [{ name: '', ...widget.queries[0] }] });
  assert.ok(settings().pages.overview.items.some(item => item.id === id));
  assert.deepEqual((await call('list_widgets', { id })).widget, settings().sqlWidgets[id]);
  await refused('set_sql_widget', { ...widget, filters: [] }, /No filter gives a value to \$kind/);
  await refused('set_widget', { id, measure: 'kept', period: 'all', show: 'figure' }, /No widget of this kind/);
});

test('a request to wait for updates ends at once, because there are none', async t => {
  const { store } = demo(t);
  const version = '2026-07-28';
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const method = 'subscriptions/listen';
  const body = message(method, { notifications: { toolsListChanged: true }, _meta });
  const request = new Request('https://store/mcp', {
    method: 'POST',
    headers: { ...headers, 'MCP-Protocol-Version': version, 'Mcp-Method': method },
    body,
  });
  // This would never finish if the stream stayed open.
  assert.match(await (await answerAssistant(request, store)).text(), /"error"/);
});

const origin = 'https://dashboard.example.com';
const issuer = 'https://unit-test.cloudflareaccess.com';
const audience = 'a1'.repeat(32);
const mcpAudience = 'c3'.repeat(32);
const email = 'owner@example.com';
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = Object.assign(await exportJWK(publicKey), { kid: 'test-key', alg: 'RS256', use: 'sig' });

interface Claims {
  audience?: string;
  email?: string;
  sub?: string;
  issuer?: string;
  type?: string;
  expires?: string;
}

const sign = (claims: Claims = {}) =>
  new SignJWT({ email: claims.email ?? email, type: claims.type ?? 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(claims.issuer ?? issuer)
    .setAudience(claims.audience ?? mcpAudience)
    .setSubject(claims.sub ?? 'owner-id')
    .setIssuedAt()
    .setExpirationTime(claims.expires ?? '5m')
    .sign(privateKey);

/** The Worker with real stores. */
function worker(t: TestContext, changes: Partial<Env> = {}) {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  const settings = {
    MONZO_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64'),
    ACCESS_MCP_AUD: mcpAudience,
    ...changes,
  };
  const stores = new Map<string, MonzoStore>();
  const forwarded: Headers[] = [];
  const env = {
    ACCESS_ISSUER: issuer,
    ACCESS_AUD: audience,
    ACCESS_ALLOWED_EMAIL: email,
    ...settings,
    MONZO_STORE: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async (url: string, options?: RequestInit) => {
          if (url.endsWith('/mcp')) forwarded.push(new Headers(options?.headers));
          if (!stores.has(name)) stores.set(name, new MonzoStore({ storage: memoryStorage(t).storage }, settings));
          return stores.get(name)!.fetch(new Request(url, options));
        },
      }),
    },
    ASSETS: { fetch: async () => new Response('private dashboard') },
    ...changes,
  } as unknown as Env;
  const send = async (path: string, token: string | null, options: RequestInit = {}) => {
    const waiting: Promise<unknown>[] = [];
    const context = { waitUntil: (task: Promise<unknown>) => waiting.push(task) } as unknown as ExecutionContext;
    const sent = new Headers({ ...headers, ...(options.headers as object) });
    if (token) sent.set('Cf-Access-Jwt-Assertion', token);
    const response = await production.fetch(new Request(origin + path, { ...options, headers: sent }), env, context);
    await Promise.all(waiting);
    return response;
  };
  const ask = async (claims?: Claims, method = 'tools/list', params?: object, extra?: HeadersInit) =>
    send('/mcp', await sign(claims), { method: 'POST', body: message(method, params), headers: extra });
  return { send, ask, forwarded };
}

// The Worker remembers the owner between requests, so these run in order.
test('an assistant that connects before the owner opens the dashboard is told so', async t => {
  const { ask } = worker(t);
  const response = await ask();
  assert.equal(response.status, 409);
  assert.match(await response.text(), /open the dashboard once/);
});

test('the dashboard and assistants cannot use each other’s sign-in', async t => {
  const { send, ask, forwarded } = worker(t);
  assert.equal((await send('/', await sign({ audience }))).status, 200);
  const allowed = await ask();
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('Cache-Control'), 'private, no-store');
  assert.ok((await resultOf(allowed)).tools.length > 0);
  assert.ok(!forwarded[0].has('Cf-Access-Jwt-Assertion'));

  for (const claims of [
    { audience },
    { audience: 'b2'.repeat(32) },
    { issuer: 'https://wrong.cloudflareaccess.com' },
    { type: 'org' },
    { expires: '0s' },
  ]) {
    assert.equal((await ask(claims)).status, 401);
  }
  assert.equal((await send('/mcp', null, { method: 'POST', body: message('tools/list') })).status, 401);
  assert.equal((await ask({ email: 'other@example.com', sub: 'other-id' })).status, 403);
  assert.equal((await ask({}, 'tools/list', {}, { Origin: 'https://evil.example.com' })).status, 403);
  assert.equal((await send('/mcp', await sign())).status, 405);

  // An assistant's sign-in opens nothing else.
  const token = await sign();
  for (const path of ['/', '/api/transactions', '/mcp/', '/mcp/other', '/api/release']) {
    assert.equal((await send(path, token)).status, 403, path);
  }
  for (const path of ['/api/settings', '/api/monzo/disconnect', '/api/monzo/sync']) {
    const response = await send(path, token, { method: 'POST', body: '[]', headers: { Origin: origin } });
    assert.equal(response.status, 403, path);
  }

  // Access can give the same person another ID here. The data is still the owner's.
  const choice = JSON.stringify([{ section: 'recurringCategories', key: 'Shopping', value: true }]);
  const saving = { method: 'POST', body: choice, headers: { Origin: origin } };
  assert.equal((await send('/api/settings', await sign({ audience }), saving)).status, 200);
  const settings = { name: 'get_settings', arguments: {} };
  const seen = await resultOf(await ask({ sub: 'another-id' }, 'tools/call', settings));
  assert.ok(JSON.parse(seen.content[0].text).recurringCategories.includes('Shopping'));
});

test('a change in Settings applies to the next message', async t => {
  const { send, ask } = worker(t);
  const token = await sign({ audience });
  await send('/', token);
  const choose = async (value: string | null) => {
    const body = JSON.stringify([{ section: 'assistant', key: 'access', value }]);
    assert.equal(
      (await send('/api/settings', token, { method: 'POST', body, headers: { Origin: origin } })).status,
      200,
    );
  };
  const edit = { name: 'set_recurring_categories', arguments: { categories: ['Bills'] } };
  await choose('write');
  assert.ok(!(await resultOf(await ask({}, 'tools/call', edit))).isError);
  await choose(null);
  const text = await (await ask({}, 'tools/call', edit)).text();
  assert.match(text, /not found/i);
  await choose('off');
  const off = await ask();
  assert.equal(off.status, 403);
  assert.match(await off.text(), /turned AI assistants off/);
});

test('without its own Access application there is no address for assistants', async t => {
  const isSetUp = async ({ send }: ReturnType<typeof worker>) =>
    (await (await send('/api/transactions', await sign({ audience }))).json<MonzoSnapshot>()).setup.mcp;
  const without = worker(t, { ACCESS_MCP_AUD: undefined });
  // An unset audience must not let any application's token in.
  for (const claims of [{}, { audience }]) assert.equal((await without.ask(claims)).status, 404);
  const invalid = worker(t, { ACCESS_MCP_AUD: ' ' });
  assert.equal((await invalid.ask()).status, 404);
  // Settings offers the address only where there is one.
  assert.deepEqual([await isSetUp(worker(t)), await isSetUp(without), await isSetUp(invalid)], [true, false, false]);
});
