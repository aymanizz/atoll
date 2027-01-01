import assert from 'node:assert/strict';
import test from 'node:test';
import { views } from '../shared/views.ts';
import { initialNavigation, navigationUrl, readNavigation, type NavigationState } from '../src/navigation.ts';
import type { Env } from '../worker/env.ts';
import { serveDashboard } from '../worker/http.ts';

const latest = '2027-12-24';
const read = (path: string, previous = initialNavigation) =>
  readNavigation(previous, new URL(path, 'https://fin.example'), latest);

const filtered: NavigationState = {
  view: 'overview',
  page: 'food',
  account: 'joint',
  month: '2026-03',
  trends: {
    period: '2026-01-01..2027-02-28',
    compareWith: 'none',
    measure: 'income',
    category: 'Eating out',
    chartCategories: ['Bills', 'Food & drink'],
  },
  merchants: { period: '2026-01-01..2026-02-28', compareWith: 'last-year' },
  ledger: {
    search: 'tea & cake',
    category: 'Eating out',
    type: 'Card payment',
    period: 'last-90-days',
    sortField: 'amount',
    sortAsc: true,
    subscription: 'gym|999',
    budget: 'food',
    widget: 'shops',
    month: null,
    page: 3,
  },
};

test('leaves default filters out of the address', () => {
  assert.deepEqual(
    views.map(view => navigationUrl({ ...initialNavigation, view })),
    ['/', '/month', '/trends', '/recurring', '/merchants', '/transactions', '/page', '/sql', '/settings'],
  );
});

test('restores every page and its filters from its address', () => {
  for (const view of views) {
    const url = navigationUrl({ ...filtered, view });
    const restored = read(url);
    assert.equal(restored.view, view);
    assert.equal(navigationUrl(restored), url);
  }
  assert.deepEqual(read(navigationUrl({ ...filtered, view: 'transactions' })).ledger, filtered.ledger);
  assert.deepEqual(read(navigationUrl({ ...filtered, view: 'trends' })).trends, filtered.trends);
  assert.deepEqual(read(navigationUrl({ ...filtered, view: 'merchants' })).merchants, filtered.merchants);
  assert.equal(read('/page?id=food&account=joint').page, 'food');
  assert.equal(read('/page').page, null);
  assert.deepEqual(read('/merchants?period=next-3-months&compare=x').merchants, initialNavigation.merchants);
  assert.equal(read('/transactions?month=2026-03&period=all').ledger.month, '2026-03');
  assert.equal(read('/transactions?sort=-name').ledger.sortAsc, false);
});

test("resets the page's missing filters and keeps those of other pages", () => {
  const next = read('/transactions', filtered);
  assert.deepEqual(next.ledger, initialNavigation.ledger);
  assert.equal(next.account, 'all');
  assert.equal(next.trends, filtered.trends);
  assert.equal(read('/settings', filtered).account, 'joint');
});

test('ignores filters it cannot read', () => {
  assert.deepEqual(
    read('/transactions?month=2026-13&period=next-3-months&sort=id&page=0').ledger,
    initialNavigation.ledger,
  );
  assert.equal(read('/month?month=soon').month, null);
  assert.equal(read('/trends?period=next-3-months').trends.period, 'next-3-months');
  for (const period of [
    '2026-02-30..2026-03-01',
    '2026-03-02..2026-03-01',
    '2026-01-01..2028-01-01',
    '0001-01-01..2026-01-01',
  ]) {
    assert.deepEqual(read(`/trends?period=${period}&compare=x&show=x`).trends, initialNavigation.trends);
  }
});

test('the Worker serves the dashboard at the address of every page', async () => {
  const requested: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        requested.push(new URL(request.url).pathname);
        return new Response('asset');
      },
    },
  } as unknown as Env;
  for (const path of ['/', '/month?month=2026-03', '/page?id=food', '/transactions?q=tea', '/theme.js', '/missing']) {
    await serveDashboard(new Request(`https://fin.example${path}`), env, () => assert.fail('read transactions'));
  }
  assert.deepEqual(requested, ['/', '/', '/', '/', '/theme.js', '/missing']);
});
