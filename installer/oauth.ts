// "Sign in with Cloudflare", using PKCE in place of a client secret.
import { createHash, randomBytes } from 'node:crypto';

const base = 'https://dash.cloudflare.com/oauth2';

export const scopes = [
  'account-settings.read',
  'workers-scripts.write',
  'access-org.write',
  'access-idp.write',
  'access-app.write',
  'access-policy.write',
];

export interface Client {
  id: string;
  redirectUri: string;
}

/** A new sign-in. The state proves that the answer belongs to it, and the verifier that it came back to us. */
export function beginSignIn({ id, redirectUri }: Client) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(`${base}/auth`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: id,
    redirect_uri: redirectUri,
    scope: scopes.join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  return { url: url.href, state, verifier };
}

export async function exchangeCode(client: Client, code: string, verifier: string, request = fetch): Promise<string> {
  const response = await request(`${base}/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: client.id,
      redirect_uri: client.redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: unknown; error?: unknown };
  if (!response.ok || typeof body.access_token !== 'string')
    throw new Error(`Cloudflare did not complete the sign-in (HTTP ${response.status}, ${body.error ?? 'no reason'}).`);
  return body.access_token;
}

/** Ends the access that was approved. */
export async function revoke(client: Client, token: string, request = fetch) {
  const response = await request(`${base}/revoke`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: client.id, token }),
  });
  if (!response.ok) throw new Error(`Cloudflare did not end the access (HTTP ${response.status}).`);
}
