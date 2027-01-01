import type { Env } from '../env.ts';
import { isSameOrigin, privateResponse } from '../http.ts';
import { environmentClient, readClient } from './client.ts';

const callbackPath = '/api/monzo/callback';
const cookie = '__Host-fin-monzo';
const validState = /^[a-f0-9]{64}$/;
const methods = new Map([
  ['connect', 'POST'],
  ['callback', 'GET'],
  ['status', 'GET'],
  ['sync', 'POST'],
  ['refetch', 'POST'],
  ['disconnect', 'POST'],
  ['client', 'POST'],
  ['forget-client', 'POST'],
]);

export function monzoStore(env: Env, owner: string) {
  return env.MONZO_STORE!.get(env.MONZO_STORE!.idFromName(owner));
}

function internal(store: DurableObjectStub, action: string, args = {}) {
  return store.fetch(`https://monzo.internal/${action}`, {
    method: 'POST',
    body: JSON.stringify(args),
  });
}

function redirectHome(result: 'pending' | 'failed') {
  return privateResponse(
    new Response(null, {
      status: 303,
      headers: {
        Location: `/?monzo=${result}`,
        'Set-Cookie': `${cookie}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`,
      },
    }),
  );
}

export async function serveMonzoRoute(request: Request, env: Env, owner: string) {
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/monzo/'.length);
  const method = methods.get(action);
  if (!method) return privateResponse(new Response(null, { status: 404 }));
  if (request.method !== method) {
    return privateResponse(new Response(null, { status: 405, headers: { Allow: method } }));
  }
  if (method === 'POST' && !isSameOrigin(request)) {
    return privateResponse(new Response(null, { status: 403 }));
  }
  if (!env.MONZO_STORE || !env.MONZO_TOKEN_KEY) {
    return privateResponse(Response.json({ error: 'Monzo connection is not configured.' }, { status: 503 }));
  }

  const store = monzoStore(env, owner);
  // Monzo accepts only the address registered for the client, so this must match it exactly.
  const redirectUri = url.origin + callbackPath;
  if (action === 'status') return privateResponse(await store.fetch('https://monzo.internal/status'));
  if (action === 'client') {
    const client = await readClient(request);
    if (!client) return privateResponse(new Response(null, { status: 400 }));
    return privateResponse(await internal(store, action, client));
  }
  if (action === 'refetch') {
    // The dashboard's ID for a transaction is the account, then Monzo's own ID.
    const body = await request.json<{ id?: unknown }>().catch(() => null);
    const [, kind, id] = /^([\w-]{1,60}):([\w-]{1,100})$/.exec(String(body?.id)) ?? [];
    if (!id) return privateResponse(new Response(null, { status: 400 }));
    return privateResponse(await internal(store, action, { kind, id }));
  }
  if (action === 'connect') {
    const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const started = await internal(store, 'start', { state, owner });
    if (started.status === 409)
      return privateResponse(Response.json({ error: 'No Monzo client has been entered.' }, { status: 409 }));
    if (!started.ok) return privateResponse(new Response(null, { status: 502 }));
    const clientId = environmentClient(env)?.id ?? (await started.json<{ clientId: string }>()).clientId;
    const authorizationURL = new URL('https://auth.monzo.com/');
    authorizationURL.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
    }).toString();
    return privateResponse(
      Response.json(
        { authorizationURL: authorizationURL.href },
        {
          headers: { 'Set-Cookie': `${cookie}=${state}; Path=/; Max-Age=600; Secure; HttpOnly; SameSite=Lax` },
        },
      ),
    );
  }

  if (action === 'callback') {
    const state = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    const browserState = request.headers
      .get('Cookie')
      ?.split(/;\s*/)
      .find(value => value.startsWith(`${cookie}=`))
      ?.slice(cookie.length + 1);
    if (
      !validState.test(state ?? '') ||
      state !== browserState ||
      url.searchParams.getAll('state').length !== 1 ||
      url.searchParams.getAll('code').length > 1 ||
      (code?.length ?? 0) > 2048
    )
      return redirectHome('failed');
    const result = await internal(store, 'callback', {
      state,
      owner,
      redirectUri,
      code: url.searchParams.has('error') ? null : code,
    });
    return redirectHome(result.ok ? 'pending' : 'failed');
  }

  return privateResponse(await internal(store, action, { quick: url.searchParams.has('quick') }));
}
