import { findOwner } from '../directory.ts';
import type { Env, MonzoEnv } from '../env.ts';
import { privateResponse } from '../http.ts';
import { monzoStore } from './routes.ts';

// Monzo calls this address when a transaction changes. It cannot sign in and does not sign its messages, so the
// address contains a secret key, and only the transaction's ID is used from the message.

const prefix = '/hook/';
const maxBody = 65_536;

/** Every address of ours that Monzo may have been given, whatever the key was. */
export const hookBase = ({ ACCESS_HOSTNAME }: MonzoEnv) => `https://${ACCESS_HOSTNAME?.trim().toLowerCase()}${prefix}`;

/** The address to give Monzo. Null when the hook is not set up. */
export function hookAddress(env: MonzoEnv) {
  const key = env.WEBHOOK_KEY?.trim() ?? '';
  return env.ACCESS_HOSTNAME && /^[0-9a-f]{64}$/.test(key) ? hookBase(env) + key : null;
}

async function digest(text: string) {
  return String(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/** Whether the address has the right key. Digests are compared, so the time taken says nothing about the key. */
export async function isHook({ pathname, origin }: URL, env: Env) {
  const address = pathname.startsWith(prefix) && hookAddress(env as MonzoEnv);
  return Boolean(address) && (await digest(origin + pathname)) === (await digest(address as string));
}

async function readChange(request: Request) {
  if (Number(request.headers.get('Content-Length')) > maxBody) return null;
  const body = await request.text();
  if (body.length > maxBody) return null;
  try {
    const { type, data } = JSON.parse(body);
    const usable = /^transaction\.\w{1,40}$/.test(type) && /^tx_\w{1,80}$/.test(data.id);
    return usable ? { type: type as string, id: data.id as string, accountId: String(data.account_id) } : null;
  } catch {
    return null;
  }
}

/** Reads the transaction from Monzo again. Nothing about it is ever returned. */
export async function serveHook(request: Request, env: Env) {
  const answer = (status: number) => privateResponse(new Response(null, { status }));
  if (request.method !== 'POST') return answer(405);
  const change = await readChange(request);
  if (!change) return answer(400);
  try {
    const owner = await findOwner(env);
    if (!owner) return answer(503);
    const { type, ...transaction } = change;
    const { status } = await monzoStore(env, owner).fetch('https://monzo.internal/refetch', {
      method: 'POST',
      body: JSON.stringify({ ...transaction, hook: true }),
    });
    console.log('monzo_hook', type, status);
    // Monzo tries again after an error, which is no use when there is nothing to read.
    return answer(status < 400 || status === 404 || status === 409 ? 204 : 503);
  } catch {
    return answer(503);
  }
}
