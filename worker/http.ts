import type { Env } from './env.ts';
import { logoPath } from '../shared/logo.ts';
import { serveLogo } from './logo.ts';
import { viewAt } from '../shared/views.ts';
import { sqlEngineAsset, sqlWorkerPolicy } from '../shared/sql-policy.ts';

const securityHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function privateResponse(
  response: Response,
  contentPolicy?: string | null,
  encodeBody?: ResponseInit['encodeBody'],
) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
  if (contentPolicy) headers.set('Content-Security-Policy', contentPolicy);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers, encodeBody });
}

/** Whether the dashboard itself sent the request, not another site open in the same browser. */
export function isSameOrigin(request: Request) {
  return request.headers.get('Origin') === new URL(request.url).origin;
}

const iconPath = '/brand/mark.svg';

/** The colours asked for in an icon's address, as rrggbb. */
function iconColors({ pathname, searchParams }: URL) {
  const [fill, ink] = ['fill', 'ink'].map(name => searchParams.get(name) ?? '');
  const isHex = (color: string) => /^[0-9a-f]{6}$/.test(color);
  return pathname === iconPath && isHex(fill) && isHex(ink) ? { fill, ink } : null;
}

export async function serveDashboard(request: Request, env: Env, readSnapshot: () => Response | Promise<Response>) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/api/transactions' && request.method === 'GET') {
    try {
      // Passed on unread, because unpacking a long history would use up the Worker's processing time.
      const snapshot = await readSnapshot();
      if (!snapshot.ok) throw new Error('Snapshot unavailable');
      return privateResponse(snapshot);
    } catch (error) {
      // Log only the error type. Messages could contain account data.
      console.error('transaction_read_failed', error instanceof Error ? error.name : typeof error);
      return privateResponse(Response.json({ error: 'The Monzo snapshot could not be read.' }, { status: 502 }));
    }
  }

  if (pathname === logoPath) return serveLogo(request);
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (pathname === '/api/transactions') {
      return privateResponse(new Response(null, { status: 405, headers: { Allow: 'GET' } }));
    }
    return privateResponse(new Response('Not found', { status: 404 }));
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return privateResponse(new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } }));
  }
  const compressedPath = sqlEngineAsset(pathname);
  if (compressedPath) {
    const compressed = await env.ASSETS.fetch(new Request(new URL(compressedPath, url), { method: request.method }));
    if (!compressed.ok) return privateResponse(new Response('SQL engine unavailable.', { status: compressed.status }));
    const module = new Response(compressed.body, {
      headers: { 'Content-Type': 'application/wasm', 'Content-Encoding': 'gzip' },
    });
    const response = privateResponse(module, undefined, 'manual');
    // The address changes with the engine, which has nothing private in it. Pages with SQL widgets need it each time.
    response.headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    return response;
  }
  const colors = request.method === 'GET' && iconColors(url);
  if (colors) {
    const icon = await env.ASSETS.fetch(new Request(new URL(iconPath, url)));
    if (!icon.ok) return privateResponse(icon);
    const svg = (await icon.text())
      .replace('fill="#1d4936"', `fill="#${colors.fill}"`)
      .replace('stroke="#fff"', `stroke="#${colors.ink}"`);
    return privateResponse(new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } }));
  }
  // Every page is the same document, which reads the address itself.
  const asset = viewAt(pathname) ? new Request(new URL('/', url), request) : request;
  return privateResponse(await env.ASSETS.fetch(asset), sqlWorkerPolicy(url));
}
