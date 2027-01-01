import type { MonzoEnv } from '../env.ts';

/** The Monzo API client that the owner registered. Its secret never leaves the Worker. */
export interface MonzoClient {
  id: string;
  secret: string;
}

const maxBody = 4096;
const printable = /^[\x21-\x7e]+$/;

/** The client set on the Worker, which is used instead of one saved from the dashboard. */
export function environmentClient(env: Partial<MonzoEnv>): MonzoClient | null {
  return env.MONZO_CLIENT_ID && env.MONZO_CLIENT_SECRET
    ? { id: env.MONZO_CLIENT_ID, secret: env.MONZO_CLIENT_SECRET }
    : null;
}

/** Whether the key that encrypts tokens is 32 bytes in base64. */
export function isTokenKey(key: string | undefined) {
  try {
    return atob(key ?? '').length === 32;
  } catch {
    return false;
  }
}

/** Reads a client sent by the dashboard. Null when it is not usable. */
export async function readClient(request: Request): Promise<MonzoClient | null> {
  if (Number(request.headers.get('Content-Length')) > maxBody) return null;
  const body = await request.text();
  if (body.length > maxBody) return null;
  try {
    const { id, secret } = JSON.parse(body);
    const usable = (value: unknown, max: number): value is string =>
      typeof value === 'string' && value.length <= max && printable.test(value);
    return usable(id, 200) && usable(secret, 1000) ? { id, secret } : null;
  } catch {
    return null;
  }
}
