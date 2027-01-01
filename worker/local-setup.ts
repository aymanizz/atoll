import { isPotTransfer } from '../shared/pots.ts';
import type { Transaction } from '../shared/snapshot.ts';
import { demoTransactions } from './demo.ts';
import type { Env } from './env.ts';
import { privateResponse, serveDashboard } from './http.ts';
import type { MonzoTransaction } from './monzo/api.ts';
import { monzoStore, serveMonzoRoute } from './monzo/routes.ts';
import { MonzoStore as RealStore } from './monzo/store.ts';
import { serveSettings, settingsPath } from './settings.ts';
import { serveSetup, signInRequired } from './setup.ts';

// Runs the guided setup on this computer. The connection, import and storage are the real ones. Only Monzo is made up.
// Only wrangler.setup.jsonc starts this file. The deployed Worker does not include it.

const day = 86_400_000;
const signInPath = '/fake-monzo';

/** How the made-up Monzo behaves, chosen on its sign-in page. */
const scenarios = {
  all: 'Approve in 10 seconds, with every account',
  personal: 'Approve in 10 seconds, with only a Personal account',
  recent: 'Approve, but too late for the full history',
  unsteady: 'Approve, then stop answering for a while',
  waiting: 'Sign in, but never approve in the app',
};
type Scenario = keyof typeof scenarios;

/** Made when asked for, because a Worker has no clock while it starts. */
const fakeTransactions = () =>
  demoTransactions().transactions.map((row): MonzoTransaction & { accountId: string } => ({
    // Monzo's own IDs have no colon.
    id: row.id.replaceAll(':', '_'),
    accountId: row.accountId,
    amount: row.amountPence,
    // Both sides of a transfer need the same time. Everything else must not look like one.
    created: `${row.dateStr}T09:${row.internalTransfer ? '00' : String(10 + (Math.abs(row.amountPence) % 49))}:00Z`,
    currency: 'GBP',
    category: categoryKey(row.category),
    categories: row.split
      ? Object.fromEntries(Object.entries(row.split).map(([category, pence]) => [categoryKey(category), pence]))
      : { [categoryKey(row.category)]: row.amountPence },
    local_amount: row.localAmount ?? row.amountPence,
    local_currency: row.localCurrency ?? 'GBP',
    metadata: { ...recurringMetadata(row), ...(row.cardCheck && { is_active_card_check: 'true' }) },
    ...payment(row),
  }));

function categoryKey(category: string) {
  return category
    .toLowerCase()
    .replaceAll(' ', '_')
    .replace('category_0000demohobbies01', 'category_0000DemoHobbies01');
}

function recurringMetadata({ recurringId }: Transaction): Record<string, string> {
  if (!recurringId) return {};
  return recurringId.startsWith('ddi_')
    ? { bacs_direct_debit_instruction_id: recurringId }
    : { subscription_id: recurringId };
}

/** Monzo's names for how each type of payment is made. */
const schemes: Record<string, string> = {
  'Direct Debit': 'bacs',
  'Monzo plan': 'monzo_paid',
  'Pot transfer': 'uk_retail_pot',
};

function payment({ kind, type, name, desc, merchantGroup }: Transaction): Partial<MonzoTransaction> {
  if (isPotTransfer({ desc })) return { scheme: schemes[type], description: desc };
  if (kind === 'repayment') return { scheme: 'monzo_flex', description: 'Flex' };
  if (kind === 'refund' || type === 'Card payment') {
    return { scheme: 'mastercard', merchant: { name, group_id: merchantGroup } };
  }
  return {
    description: name,
    counterparty: { name },
    scheme: schemes[type] ?? 'payport_faster_payments',
  };
}

/** The scenario and the time of sign-in travel in the access token, so there is nothing else to keep. */
function answer(url: URL, authorization: string | null, body: URLSearchParams | null): Response {
  if (url.pathname === '/oauth2/token') {
    const token = body?.get('refresh_token') ?? `${body?.get('code')}.${Date.now()}`;
    return Response.json({ access_token: token, refresh_token: token, user_id: 'user', expires_in: 21600 });
  }
  if (url.pathname === '/oauth2/logout') return new Response(null, { status: 204 });
  const [scenario, signedIn] = authorization!.replace('Bearer ', '').split('.') as [Scenario, string];
  const waited = Date.now() - Number(signedIn);
  if (scenario === 'waiting' || waited < 10_000) return new Response(null, { status: 403 });

  const kinds = scenario === 'personal' ? ['personal'] : ['personal', 'joint', 'flex'];
  const accountId = url.searchParams.get('account_id') ?? url.searchParams.get('current_account_id');
  if (url.pathname === '/accounts') {
    const types = { personal: 'uk_retail', joint: 'uk_retail_joint', flex: 'uk_monzo_flex' };
    const created = new Date(Date.now() - 729 * day).toISOString();
    return Response.json({
      accounts: Object.entries(types)
        .filter(([kind]) => kinds.includes(kind))
        .map(([id, type]) => ({ id, type, created })),
    });
  }
  const balance = demoTransactions().accounts.find(({ id }) => id === accountId)?.balance;
  if (url.pathname === '/balance') {
    return Response.json({ balance: balance?.availablePence, total_balance: balance?.totalPence, currency: 'GBP' });
  }
  if (url.pathname === '/pots') {
    return Response.json({
      pots: balance?.pots.map(({ id, name, balancePence, goalPence }) => ({
        id,
        name,
        balance: balancePence,
        currency: 'GBP',
        deleted: false,
        goal_amount: goalPence,
      })),
    });
  }
  const [, single] = /^\/transactions\/(.+)$/.exec(url.pathname) ?? [];
  if (single) {
    const found = fakeTransactions().find(({ id }) => id === single);
    if (!found) return new Response(null, { status: 404 });
    // A new note shows that the transaction was read again.
    const notes = `Updated at ${new Date().toISOString().slice(11, 19)}`;
    return Response.json({ transaction: { ...found, account_id: found.accountId, notes } });
  }
  const since = Date.parse(url.searchParams.get('since')!);
  const before = Date.parse(url.searchParams.get('before')!);
  if (scenario === 'recent' && since < Date.now() - 90 * day) return new Response(null, { status: 403 });
  if (scenario === 'unsteady' && waited > 18_000 && waited < 50_000) return new Response(null, { status: 503 });
  return Response.json({
    transactions: fakeTransactions().filter(
      row => row.accountId === accountId && Date.parse(row.created) > since && Date.parse(row.created) < before,
    ),
  });
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, options?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== 'https://api.monzo.com') return realFetch(input as RequestInfo, options);
  const body = options?.body instanceof URLSearchParams ? options.body : null;
  return answer(url, new Headers(options?.headers).get('Authorization'), body);
};

export class MonzoStore extends RealStore {}

/** Stands in for Monzo's own sign-in page. */
function signInPage({ searchParams }: URL) {
  const state = searchParams.get('state') ?? '';
  if (!/^[a-f0-9]{64}$/.test(state)) return new Response('Start from the dashboard.', { status: 400 });
  const link = (query: string, label: string) =>
    `<li><a href="/api/monzo/callback?state=${state}&amp;${query}">${label}</a></li>`;
  const links = Object.entries(scenarios).map(([scenario, label]) => link(`code=${scenario}`, label));
  return new Response(
    `<!doctype html><html lang="en-GB"><meta name="viewport" content="width=device-width"><title>Made-up Monzo</title>
<h1>Made-up Monzo</h1><p>Nothing here is real. Choose what Monzo does next.</p>
<ul>${links.join('')}${link('error=access_denied', 'Refuse the connection')}</ul></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.hostname !== '127.0.0.1') return new Response('Use the loopback address.', { status: 403 });
    // The two pages from before sign-in, as someone would first see them.
    if (url.pathname === '/setup-page')
      return serveSetup(request, {} as Env, ['ACCESS_ISSUER', 'ACCESS_AUD', 'ACCESS_ALLOWED_EMAIL']);
    if (url.pathname === '/sign-in-page') return signInRequired(request);
    if (url.pathname === signInPath) return privateResponse(signInPage(url));

    const owner = 'local';
    if (url.pathname === '/api/monzo/connect') {
      const response = await serveMonzoRoute(request, env, owner);
      if (!response.ok) return response;
      const { authorizationURL } = await response.json<{ authorizationURL: string }>();
      const { search } = new URL(authorizationURL);
      return Response.json({ authorizationURL: url.origin + signInPath + search }, response);
    }
    if (url.pathname.startsWith('/api/monzo/')) return serveMonzoRoute(request, env, owner);
    if (url.pathname === settingsPath) {
      return serveSettings(request, changes =>
        monzoStore(env, owner).fetch('https://monzo.internal/settings', {
          method: 'POST',
          body: JSON.stringify(changes),
        }),
      );
    }
    return serveDashboard(request, env, () => monzoStore(env, owner).fetch('https://monzo.internal/snapshot'));
  },
} satisfies ExportedHandler<Env>;
