import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { MonzoTransaction } from '../worker/monzo/api.ts';
import { MonzoStore } from '../worker/monzo/store.ts';
import { memoryStorage } from './memory-storage.ts';

const day = 86_400_000;
const redirectUri = 'https://dashboard.example.com/api/monzo/callback';
const client = {
  MONZO_CLIENT_ID: 'test-client',
  MONZO_CLIENT_SECRET: 'test-secret',
  MONZO_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64'),
};
const personal = { id: 'acc_personal', type: 'uk_retail', created: '2025-01-01T00:00:00Z' };
const flex = { id: 'acc_flex', is_flex: true, type: 'uk_monzo_flex', created: '2025-01-01T00:00:00Z' };
const created = '2026-06-01T23:15:00Z';

function raw(
  id: string,
  account: { id: string },
  amount: number,
  fields: Partial<MonzoTransaction> = {},
): MonzoTransaction {
  return { id, account_id: account.id, amount, created, currency: 'GBP', ...fields };
}

const start = Date.parse('2026-06-03T00:00:00Z');
const forbidden = () => new Response(null, { status: 403 });
const noTransactions = () => Response.json({ transactions: [] });

/** A store that has just completed OAuth, with a clock that follows its alarms. */
async function connectedStore(
  t: TestContext,
  api: {
    accounts?: () => Response;
    transactions?: (query: URLSearchParams) => Response;
    balance?: (query: URLSearchParams) => Response;
    pots?: (query: URLSearchParams) => Response;
    renewal?: () => Response;
  },
) {
  const { storage, alarm } = memoryStorage(t);
  let now = start;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (input: string, options: { body?: URLSearchParams }) => {
    const url = new URL(input);
    if (url.pathname === '/oauth2/token') {
      if (api.renewal && options.body?.get('grant_type') === 'refresh_token') return api.renewal();
      return Response.json({
        access_token: 'access',
        refresh_token: 'refresh',
        expires_in: 21600,
        user_id: 'monzo-owner',
      });
    }
    if (url.pathname === '/accounts') return api.accounts?.() ?? Response.json({ accounts: [personal, flex] });
    if (url.pathname === '/balance') return (api.balance ?? forbidden)(url.searchParams);
    if (url.pathname === '/pots') return (api.pots ?? forbidden)(url.searchParams);
    assert.equal(url.pathname, '/transactions');
    return (api.transactions ?? noTransactions)(url.searchParams);
  });
  const store = new MonzoStore({ storage }, client);
  const post = (name: string, args = {}) =>
    store.fetch(new Request(`https://store/${name}`, { method: 'POST', body: JSON.stringify(args) }));
  const state = 'a'.repeat(64);
  await post('start', { state, owner: 'owner' });
  assert.equal((await post('callback', { state, owner: 'owner', redirectUri, code: 'code' })).status, 204);
  const step = async () => {
    now = alarm()!;
    await store.alarm();
  };
  const finish = async (steps = 80) => {
    for (let i = 0; i < steps; i++) {
      await step();
      const { status } = store.snapshot().sync;
      if (status !== 'syncing' && status !== 'awaiting_approval') return store.snapshot();
    }
    return assert.fail('sync did not finish');
  };
  return { store, alarm, post, step, finish, now: () => now };
}

test('resumes sync state stored without the newer fields', async t => {
  const { store, finish } = await connectedStore(t, {});
  const { phase, accounts, lastSync } = await finish().then(() => store.state());
  store.put('sync', { phase, accounts, lastSync });
  assert.deepEqual(store.snapshot().sync, { status: 'ready', issue: null });
  await store.alarm();
  assert.equal(store.snapshot().sync.status, 'syncing');
  assert.equal((await finish()).sync.status, 'ready');
});

test('Durable Object exchanges once, resumes a failed window, rotates tokens and clears stored history on disconnect', async t => {
  const { storage, alarm } = memoryStorage(t);
  let now = start;
  t.mock.method(Date, 'now', () => now);
  let refreshes = 0;
  let exchanges = 0;
  let failures = 0;
  let revoked = false;
  let split = false;
  t.mock.method(
    globalThis,
    'fetch',
    async (input: string, options: { redirect: string; body: URLSearchParams; headers: Record<string, string> }) => {
      const url = new URL(input);
      assert.equal(url.origin, 'https://api.monzo.com');
      assert.equal(options.redirect, 'manual');
      if (url.pathname === '/oauth2/token') {
        assert.equal(options.body.get('client_secret'), 'test-secret');
        if (options.body.get('grant_type') === 'refresh_token') {
          assert.equal(options.body.get('refresh_token'), `refresh-${refreshes}`);
          refreshes++;
        } else {
          assert.equal(options.body.get('redirect_uri'), redirectUri);
          exchanges++;
        }
        return Response.json({
          access_token: `access-${refreshes}`,
          refresh_token: `refresh-${refreshes}`,
          expires_in: 21600,
          user_id: 'monzo-owner',
        });
      }
      assert.equal(options.headers.Authorization, `Bearer access-${refreshes}`);
      if (url.pathname === '/oauth2/logout') {
        revoked = true;
        return new Response(null, { status: 204 });
      }
      if (url.pathname === '/accounts') return Response.json({ accounts: [personal, flex] });
      if (url.pathname === '/balance') {
        return Response.json({ balance: 5000, total_balance: 6000, currency: 'GBP' });
      }
      if (url.pathname === '/pots') return Response.json({ pots: [] });
      assert.equal(url.pathname, '/transactions');
      assert.equal(url.searchParams.get('limit'), '100');
      if (failures++ === 0) return new Response(null, { status: 429, headers: { 'Retry-After': '20' } });
      const since = Date.parse(url.searchParams.get('since')!);
      const before = Date.parse(url.searchParams.get('before')!);
      if (!split) {
        split = true;
        return Response.json({ transactions: Array.from({ length: 100 }, () => ({})) });
      }
      const account = url.searchParams.get('account_id') === personal.id ? personal : flex;
      const transactions =
        Date.parse(created) > since && Date.parse(created) < before
          ? [raw('same-id', account, -12000, { merchant: { name: 'Example' } })]
          : [];
      return Response.json({ transactions });
    },
  );

  let store = new MonzoStore({ storage }, client);
  const action = (name: string, args = {}) =>
    store.fetch(new Request(`https://store/${name}`, { method: 'POST', body: JSON.stringify(args) }));
  const state = 'a'.repeat(64);
  await action('start', { state, owner: 'owner' });
  assert.equal((await action('callback', { state, owner: 'wrong-owner', code: 'code' })).status, 400);
  assert.equal((await action('callback', { state, owner: 'owner', redirectUri, code: 'code' })).status, 204);
  assert.equal((await action('callback', { state, owner: 'owner', redirectUri, code: 'code' })).status, 400);
  assert.equal(exchanges, 1);
  assert.doesNotMatch(JSON.stringify(store.get('token')), /access-0|refresh-0/);
  await store.alarm();
  const { source, transactions, settings, ...progress } = store.snapshot();
  assert.deepEqual(await (await store.fetch(new Request('https://store/status'))).json(), progress);
  assert.equal(alarm(), now + 20_000);
  assert.equal(store.snapshot().transactions.length, 0);
  assert.ok(store.snapshot().accounts.every(account => account.coverage.length === 0));

  // An eviction between alarms must preserve the token and job.
  store = new MonzoStore({ storage }, client);
  for (let i = 0; i < 80 && store.snapshot().sync.status !== 'ready'; i++) {
    now = alarm()!;
    await store.alarm();
  }
  assert.equal(store.snapshot().sync.status, 'ready');
  assert.ok(store.snapshot().accounts.every(account => account.complete));
  assert.deepEqual(
    store
      .snapshot()
      .transactions.map(row => row.id)
      .sort(),
    ['flex:same-id', 'personal:same-id'],
  );
  const choices = [{ section: 'movedPayees', key: 'landlord', value: false }];
  assert.equal((await action('settings', choices)).status, 200);
  now = alarm()!;
  await Promise.all([store.alarm(), action('sync')]);
  assert.equal(refreshes, 1);
  await action('disconnect');
  assert.ok(revoked);
  assert.equal(alarm(), null);
  assert.equal(store.snapshot().transactions.length, 0);
  assert.equal(store.get('token'), null);
  // Settings are the user's own work, so they outlast the connection.
  assert.deepEqual(store.snapshot().settings.settings.movedPayees, { landlord: false });
  assert.ok(store.snapshot().accounts.every(account => account.balance === null));
});

test('reads balances and open pots at the end of each sync', async t => {
  let working = true;
  const { store, finish, now } = await connectedStore(t, {
    balance: query => {
      if (!working) return new Response(null, { status: 500 });
      return query.get('account_id') === personal.id
        ? Response.json({ balance: 5000, total_balance: 8000, currency: 'GBP', spend_today: 0 })
        : Response.json({ balance: -6000, total_balance: -6000, currency: 'GBP', spend_today: 0 });
    },
    pots: () =>
      Response.json({
        pots: [
          { name: 'Small', balance: 1000, currency: 'GBP', deleted: false },
          { name: 'Closed', balance: 0, currency: 'GBP', deleted: true },
          { name: 'Large', balance: 2000, currency: 'GBP', deleted: false },
        ],
      }),
  });
  const first = await finish();
  const asOf = new Date(now()).toISOString();
  const balances = [
    {
      availablePence: 5000,
      totalPence: 8000,
      pots: [
        { name: 'Large', balancePence: 2000 },
        { name: 'Small', balancePence: 1000 },
      ],
      asOf,
    },
    { availablePence: -6000, totalPence: -6000, pots: [], asOf },
  ];
  assert.deepEqual(first.sync, { status: 'ready', issue: null });
  assert.deepEqual(
    first.accounts.map(account => account.balance),
    balances,
  );

  // A failed read keeps the last balances and their time, and the sync still succeeds.
  working = false;
  await store.alarm();
  const second = await finish();
  assert.ok(now() > Date.parse(asOf));
  assert.deepEqual(second.sync, { status: 'ready', issue: null });
  assert.deepEqual(
    second.accounts.map(account => account.balance),
    balances,
  );
});

test('reads pot goals, and keeps pots and images when a later sync cannot read them', async t => {
  const image = 'https://images.example.com/pot.webp';
  let working = true;
  let available = 5000;
  const pot = { currency: 'GBP', deleted: false };
  const { store, finish } = await connectedStore(t, {
    accounts: () => Response.json({ accounts: [personal] }),
    balance: () => Response.json({ balance: available, total_balance: 9000, currency: 'GBP' }),
    pots: () =>
      working
        ? Response.json({
            pots: [
              { ...pot, id: 'pot_1', name: 'Goal', balance: 3000, goal_amount: 10000, cover_image_url: image },
              {
                ...pot,
                id: 'pot_2',
                name: 'Zero',
                balance: 1000,
                goal_amount: 0,
                cover_image_url: 'http://a.example.com',
              },
              {
                ...pot,
                id: 'pot_3',
                name: 'Closed',
                balance: 0,
                goal_amount: 500,
                cover_image_url: image,
                deleted: true,
              },
            ],
          })
        : forbidden(),
  });
  const read = async () => {
    const [{ balance, potImages }] = (await finish()).accounts;
    return { pots: balance?.pots, available: balance?.availablePence, potImages };
  };
  const pots = [
    { id: 'pot_1', name: 'Goal', balancePence: 3000, goalPence: 10000, image },
    { id: 'pot_2', name: 'Zero', balancePence: 1000 },
  ];
  const potImages = { pot_1: image, pot_3: image };
  assert.deepEqual(await read(), { pots, available: 5000, potImages });

  working = false;
  await store.alarm();
  assert.deepEqual(await read(), { pots, available: 5000, potImages });

  // The amount in pots changed, so the last pots no longer hold.
  available = 6000;
  await store.alarm();
  assert.deepEqual(await read(), { pots: [], available: 6000, potImages });
});

test('imports a joint account with its own pots', async t => {
  const joint = { id: 'acc_joint', type: 'uk_retail_joint', created: '2025-01-01T00:00:00Z' };
  const { finish } = await connectedStore(t, {
    accounts: () => Response.json({ accounts: [personal, joint, flex] }),
    balance: () => Response.json({ balance: 5000, total_balance: 8000, currency: 'GBP' }),
    pots: query =>
      Response.json({
        pots: [{ name: query.get('current_account_id'), balance: 3000, currency: 'GBP', deleted: false }],
      }),
  });
  const { accounts, sync } = await finish();
  assert.deepEqual(sync, { status: 'ready', issue: null });
  assert.deepEqual(
    accounts.map(({ id, balance }) => [id, balance?.pots.map(pot => pot.name)]),
    [
      ['personal', ['acc_personal']],
      ['joint', ['acc_joint']],
      ['flex', []],
    ],
  );
});

test('imports several joint accounts and leaves out a kind that Monzo does not let the app read', async t => {
  const joint = { id: 'acc_joint', type: 'uk_retail_joint', created: '2025-01-01T00:00:00Z' };
  const second = { ...joint, id: 'acc_joint_2', created: '2025-02-01T00:00:00Z' };
  const rewards = { ...joint, id: 'acc_rewards', type: 'uk_rewards' };
  const { store, post, finish } = await connectedStore(t, {
    accounts: () => Response.json({ accounts: [rewards, second, joint, personal] }),
    transactions: query => (query.get('account_id') === rewards.id ? forbidden() : noTransactions()),
  });
  // Again on the next sync, which must not report it as lost.
  for (let sync = 0; sync < 2; sync++) {
    const snapshot = await finish();
    assert.deepEqual(snapshot.sync, { status: 'ready', issue: null });
    assert.deepEqual(
      snapshot.accounts.map(({ id, label, complete }) => [id, label, complete]),
      [
        ['personal', 'Personal', true],
        ['joint', 'Joint', true],
        ['joint-2', 'Joint 2', true],
      ],
    );
    assert.deepEqual(snapshot.accountsLeftOut, ['Rewards']);
    await post('sync');
  }
  assert.equal(store.state().accounts.length, 3);
});

test('someone with only a Personal account has nothing missing', async t => {
  const { finish } = await connectedStore(t, { accounts: () => Response.json({ accounts: [personal] }) });
  const { sync, accounts } = await finish();
  assert.deepEqual(sync, { status: 'ready', issue: null });
  assert.deepEqual(
    accounts.map(({ id }) => id),
    ['personal'],
  );
});

test('reports an account that Monzo stops returning until access is approved again', async t => {
  let returned = [personal, flex];
  const { post, finish } = await connectedStore(t, { accounts: () => Response.json({ accounts: returned }) });
  assert.equal((await finish()).sync.status, 'ready');

  returned = [personal];
  // It stays reported on later syncs too.
  for (let sync = 0; sync < 2; sync++) {
    await post('sync');
    const lost = await finish();
    assert.deepEqual(lost.sync, { status: 'stale', issue: 'accounts_unavailable' });
    assert.deepEqual(
      lost.accounts.map(({ id, available }) => [id, available]),
      [
        ['personal', true],
        ['flex', false],
      ],
    );
  }

  const state = 'b'.repeat(64);
  await post('start', { state, owner: 'owner' });
  await post('callback', { state, owner: 'owner', redirectUri, code: 'code' });
  const { sync, accounts } = await finish();
  assert.deepEqual(sync, { status: 'ready', issue: null });
  assert.equal(accounts.length, 1);
});

test('reads the whole history again after approval when rows come from an older import', async t => {
  const oldest = () => Math.min(...reads);
  let reads: number[] = [];
  const { store, post, finish } = await connectedStore(t, {
    transactions: query => {
      reads.push(Date.parse(query.get('since')!));
      return noTransactions();
    },
  });
  await finish();
  const reconnect = async () => {
    reads = [];
    const state = 'b'.repeat(64);
    await post('start', { state, owner: 'owner' });
    assert.equal((await post('callback', { state, owner: 'owner', redirectUri, code: 'code' })).status, 204);
    return finish();
  };
  const opened = Date.parse(personal.created);

  // Rows from this version only need the recent window.
  await reconnect();
  assert.ok(oldest() > opened + 100 * day);

  store.put('sync', { ...store.state(), rowVersion: 1 });
  const { accounts, accountsLeftOut } = await reconnect();
  assert.ok(oldest() <= opened);
  assert.ok(accounts.every(account => account.complete));
  assert.deepEqual(accountsLeftOut, []);
});

test('keeps the balance without pots and ignores balances it cannot use', async t => {
  await t.test('pots unavailable', async t => {
    const { finish } = await connectedStore(t, {
      balance: () => Response.json({ balance: 5000, total_balance: 8000, currency: 'GBP' }),
    });
    const [{ balance }] = (await finish()).accounts;
    assert.deepEqual([balance?.totalPence, balance?.pots], [8000, []]);
  });
  await t.test('unusable balances', async t => {
    const { finish } = await connectedStore(t, {
      balance: query =>
        query.get('account_id') === personal.id
          ? Response.json({ balance: 5000, total_balance: 8000, currency: 'EUR' })
          : forbidden(),
    });
    const { accounts, sync } = await finish();
    assert.equal(sync.status, 'ready');
    assert.ok(accounts.every(account => account.balance === null));
  });
});

test('waits for in-app approval, then asks to reconnect after ten minutes without it', async t => {
  const { store, alarm, step, now } = await connectedStore(t, { accounts: forbidden });
  await step();
  assert.equal(store.snapshot().sync.status, 'awaiting_approval');
  assert.equal(alarm(), now() + 3000);
  while (alarm() !== null) await step();
  assert.ok(now() >= start + 10 * 60_000);
  assert.deepEqual(store.snapshot().sync, { status: 'reconnect', issue: 'consent' });
});

test('imports after approval arrives while waiting', async t => {
  let approved = false;
  const { step, finish } = await connectedStore(t, {
    transactions: () => (approved ? noTransactions() : forbidden()),
  });
  await step();
  approved = true;
  const snapshot = await finish();
  assert.deepEqual(snapshot.sync, { status: 'ready', issue: null });
  assert.ok(snapshot.accounts.every(account => account.complete));
});

test('keeps syncing the other account when one becomes unavailable', async t => {
  let reads = 0;
  const { alarm, finish, now } = await connectedStore(t, {
    transactions: query => (reads++ > 0 && query.get('account_id') === flex.id ? forbidden() : noTransactions()),
  });
  const { sync, accounts } = await finish();
  assert.deepEqual(sync, { status: 'stale', issue: 'account_read_failed' });
  assert.deepEqual(
    accounts.map(account => [account.id, account.status, account.complete]),
    [
      ['personal', 'stale', true],
      ['flex', 'unavailable', false],
    ],
  );
  assert.equal(alarm(), now() + day);
});

test('asks to reconnect when consent expires for every account or the token is rejected', async t => {
  for (const status of [403, 401]) {
    await t.test(String(status), async t => {
      let reads = 0;
      const { alarm, post, finish } = await connectedStore(t, {
        transactions: () => (reads++ > 0 ? new Response(null, { status }) : noTransactions()),
      });
      assert.deepEqual((await finish()).sync, { status: 'reconnect', issue: 'consent' });
      assert.equal(alarm(), null);
      assert.equal((await post('sync')).status, 409);
    });
  }
});

test('falls back to the recent window when Monzo closes full history early', async t => {
  const recent = start - 90 * day;
  for (const status of [400, 403]) {
    await t.test(String(status), async t => {
      const { finish } = await connectedStore(t, {
        transactions: query =>
          Date.parse(query.get('since')!) < recent ? new Response(null, { status }) : noTransactions(),
      });
      const { sync, accounts } = await finish();
      assert.deepEqual(sync, { status: 'ready', issue: null });
      assert.ok(accounts.every(account => !account.complete && account.coverage.length === 1));
      assert.ok(accounts.every(account => Date.parse(account.coverage[0][0]) >= recent));
    });
  }
});

test('asks to reconnect when Monzo refuses to renew the token', async t => {
  const { alarm, finish } = await connectedStore(t, { renewal: () => new Response(null, { status: 400 }) });
  assert.equal((await finish()).sync.status, 'ready');
  // The token has expired by the next daily sync.
  assert.deepEqual((await finish()).sync, { status: 'reconnect', issue: 'consent' });
  assert.equal(alarm(), null);
});

test('recovers at the next sync after Monzo refuses to read recent transactions', async t => {
  let refused = false;
  const { alarm, finish, now } = await connectedStore(t, {
    transactions: () => (refused ? new Response(null, { status: 400 }) : noTransactions()),
  });
  await finish();
  refused = true;
  assert.deepEqual((await finish()).sync, { status: 'stale', issue: 'account_read_failed' });
  assert.equal(alarm(), now() + day);
  refused = false;
  assert.deepEqual((await finish()).sync, { status: 'ready', issue: null });
});

test('retries later when Monzo returns no usable accounts or is unreachable', async t => {
  await t.test('no accounts', async t => {
    const { alarm, finish, now } = await connectedStore(t, { accounts: () => Response.json({ accounts: [] }) });
    assert.deepEqual((await finish()).sync, { status: 'stale', issue: 'accounts_unavailable' });
    assert.equal(alarm(), now() + day);
  });
  await t.test('network failure backs off', async t => {
    const { store, alarm, step, now } = await connectedStore(t, {
      accounts: () => {
        throw new TypeError('offline');
      },
    });
    for (const delay of [15_000, 30_000, 60_000]) {
      await step();
      assert.equal(store.snapshot().sync.issue, 'sync_retry');
      assert.equal(alarm(), now() + delay);
    }
  });
});

test('a quick sync rereads the last week, and does not put off the full one', async t => {
  const windows: { since: number; before: number }[] = [];
  const { store, alarm, post, finish, now } = await connectedStore(t, {
    transactions: query => {
      windows.push({ since: Date.parse(query.get('since')!) + 1, before: Date.parse(query.get('before')!) });
      return noTransactions();
    },
  });
  await finish();
  // The approval window has closed.
  store.put('sync', { ...store.state(), approvedUntil: 0 });
  const full = store.state().lastFull;
  assert.equal(alarm(), full + day);

  const { lastSync } = store.state().accounts[0];
  windows.length = 0;
  assert.equal((await post('sync', { quick: true })).status, 202);
  assert.equal((await finish()).sync.status, 'ready');
  assert.equal(windows.length, 2);
  for (const { since, before } of windows) {
    assert.ok(since <= lastSync! - 6 * day && since >= lastSync! - 8 * day);
    assert.ok(before > lastSync!);
  }
  assert.ok(store.snapshot().accounts.every(account => account.complete));
  // The daily job keeps its time, and rereads everything that Monzo still shows.
  assert.equal(alarm(), full + day);
  windows.length = 0;
  await finish();
  assert.ok(Math.min(...windows.map(({ since }) => since)) <= now() - 88 * day);
  assert.ok(store.state().lastFull >= full + day);

  // Pressing Refresh is not quick.
  windows.length = 0;
  await post('sync');
  await finish();
  assert.ok(Math.min(...windows.map(({ since }) => since)) <= now() - 88 * day);
});

test('a sync is never quick when that would leave a gap', async t => {
  let oldest = Number.POSITIVE_INFINITY;
  const { store, post, finish, now } = await connectedStore(t, {
    transactions: query => {
      oldest = Math.min(oldest, Date.parse(query.get('since')!));
      return noTransactions();
    },
  });
  await finish();
  const recheck = async (changes: Partial<ReturnType<typeof store.state>>) => {
    store.put('sync', { ...store.state(), approvedUntil: 0, ...changes });
    oldest = Number.POSITIVE_INFINITY;
    await post('sync', { quick: true });
    await finish();
    return now() - oldest;
  };
  assert.ok((await recheck({})) < 9 * day);
  // Data stored before quick syncs existed, or a full one that is due.
  assert.ok((await recheck({ lastFull: undefined })) > 88 * day);
  // The whole history is still open after an approval.
  assert.ok((await recheck({ approvedUntil: now() + 200_000 })) > 88 * day);
  // An account that has not synced for three weeks is read from before then.
  const accounts = store.state().accounts.map(account => ({ ...account, lastSync: now() - 21 * day }));
  const reread = await recheck({ accounts });
  assert.ok(reread > 27 * day && reread < 30 * day);
  // A new account has nothing yet.
  const [first, ...others] = store.state().accounts;
  assert.ok((await recheck({ accounts: [{ ...first, lastSync: undefined }, ...others] })) > 88 * day);
});

test('writes only the rows that changed', async t => {
  let amount = -500;
  const { store, post, finish } = await connectedStore(t, {
    accounts: () => Response.json({ accounts: [personal] }),
    transactions: query => {
      const at = Date.parse(created);
      const inside = at > Date.parse(query.get('since')!) && at < Date.parse(query.get('before')!);
      return Response.json({ transactions: inside ? [raw('a', personal, amount), raw('b', personal, -700)] : [] });
    },
  });
  await finish();
  store.sql.exec('CREATE TABLE written (id TEXT)');
  for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
    const row = event === 'DELETE' ? 'OLD' : 'NEW';
    store.sql.exec(
      `CREATE TRIGGER on_${event} AFTER ${event} ON monzo_rows BEGIN INSERT INTO written VALUES (${row}.id); END`,
    );
  }
  const written = () => store.sql.exec('SELECT id FROM written').toArray();
  await post('sync');
  await finish();
  assert.deepEqual(written(), []);
  amount = -650;
  await post('sync');
  const { transactions } = await finish();
  assert.deepEqual(
    written().map(({ id }) => id),
    ['personal:a'],
  );
  assert.deepEqual(transactions.map(({ amountPence }) => amountPence).sort(), [-650, -700]);
});

test('reads every account at once and finishes in the same step as the last read', async t => {
  let active = 0;
  let most = 0;
  const { store, alarm, post, step, finish, now } = await connectedStore(t, {
    transactions: () => {
      most = Math.max(most, ++active);
      queueMicrotask(() => queueMicrotask(() => active--));
      return noTransactions();
    },
  });
  await finish();
  assert.equal(most, 2);
  store.put('sync', { ...store.state(), approvedUntil: 0 });

  // A Refresh takes three rounds, a second apart, and nothing after them.
  await post('sync');
  const times: number[] = [];
  do {
    await step();
    times.push(now());
  } while (store.snapshot().sync.status === 'syncing');
  assert.deepEqual(
    times.map(time => time - times[0]),
    [0, 1000, 2000],
  );
  await post('sync', { quick: true });
  await step();
  assert.equal(store.snapshot().sync.status, 'ready');
  assert.ok(alarm()! > now() + 60_000);
});

test('keeps what other accounts read when one is rate limited, and asks again only for that one', async t => {
  let limited = false;
  const asked: string[] = [];
  const { store, alarm, post, step, finish, now } = await connectedStore(t, {
    transactions: query => {
      const id = query.get('account_id')!;
      asked.push(id);
      return limited && id === flex.id
        ? new Response(null, { status: 429, headers: { 'Retry-After': '40' } })
        : noTransactions();
    },
  });
  await finish();
  store.put('sync', { ...store.state(), approvedUntil: 0 });
  await post('sync', { quick: true });
  limited = true;
  asked.length = 0;
  await step();
  assert.deepEqual(asked, [personal.id, flex.id]);
  assert.equal(store.snapshot().sync.issue, 'sync_retry');
  assert.equal(alarm(), now() + 40_000);
  // It waits longer each time, even though the other account is doing well.
  await step();
  await step();
  assert.equal(alarm(), now() + 60_000);

  limited = false;
  asked.length = 0;
  assert.deepEqual((await finish()).sync, { status: 'ready', issue: null });
  assert.deepEqual(asked, [flex.id]);
});

test('says when the first import ran out of time, and another approval carries on from there', async t => {
  const reads: number[] = [];
  const { store, post, step, finish } = await connectedStore(t, {
    accounts: () => Response.json({ accounts: [{ ...personal, created: '2020-01-01T00:00:00Z' }, flex] }),
    transactions: query => {
      reads.push(Date.parse(query.get('since')!));
      return noTransactions();
    },
  });
  const cutShort = () => store.snapshot().accounts.map(account => account.cutShort);
  for (let round = 0; round < 10; round++) await step();
  // The import is still going, so nothing is missing yet.
  assert.deepEqual(cutShort(), [false, false]);
  store.put('sync', { ...store.state(), approvedUntil: 1 });
  const stopped = await finish();
  assert.equal(stopped.sync.status, 'ready');
  assert.deepEqual(cutShort(), [true, true]);
  const reached = Date.parse(stopped.accounts[0].coverage[0][0]);

  // Later syncs cannot fill it in, so it is still reported.
  await post('sync');
  await finish();
  assert.deepEqual(cutShort(), [true, true]);

  reads.length = 0;
  const state = 'b'.repeat(64);
  await post('start', { state, owner: 'owner' });
  await post('callback', { state, owner: 'owner', redirectUri, code: 'code' });
  assert.deepEqual(cutShort(), [false, false]);
  const { accounts } = await finish();
  assert.ok(accounts.every(account => account.complete && !account.cutShort));
  // Only the recent window is read twice.
  assert.ok(reads.every(since => since < reached || since > start - 91 * day));
});

test('a long history fits in the time Monzo allows', async t => {
  // Seven transactions a day for six years, which is about 16,000 in each account.
  const every = day / 7;
  const opened = '2020-06-01T00:00:00Z';
  let largest = 0;
  const { store, finish, now } = await connectedStore(t, {
    accounts: () =>
      Response.json({
        accounts: [
          { ...personal, created: opened },
          { ...flex, created: opened },
        ],
      }),
    transactions: query => {
      const place = (name: string) => Math.floor(Date.parse(query.get(name)!) / every);
      const count = Math.min(100, place('before') - place('since'));
      largest = Math.max(largest, count);
      return Response.json({ transactions: Array.from({ length: count }, () => ({})) });
    },
  });
  t.mock.method(store, 'saveRow', () => true);
  await finish(600);
  const seconds = (now() - start) / 1000;
  assert.equal(largest, 100);
  assert.ok(store.snapshot().accounts.every(account => account.complete));
  // The clock here counts only the pauses. Monzo's answers need some of the 270 seconds too.
  assert.ok(seconds < 215, `${seconds} s`);
});
