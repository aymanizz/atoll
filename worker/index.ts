import { authorisedVisitor, isAllowedHostname, missingAccessSettings } from './access.ts';
import { findOwner, recordOwner } from './directory.ts';
import type { Env } from './env.ts';
import { privateResponse, serveDashboard } from './http.ts';
import { releasePath, serveRelease } from './release.ts';
import { serveSettings, settingsPath } from './settings.ts';
import { ownerNeeded, serveSetup, signInRequired } from './setup.ts';
import { mcpPath, serveMcp } from './mcp/route.ts';
import { isHook, serveHook } from './monzo/hook.ts';
import { monzoStore, serveMonzoRoute } from './monzo/routes.ts';

export { MonzoStore } from './monzo/store.ts';

/** Sends a page visit to the same address over HTTPS. Anything else is refused, as it has already been sent in the clear. */
function requireHttps({ method }: Request, url: URL) {
  if (method !== 'GET' && method !== 'HEAD') {
    return privateResponse(new Response('HTTPS is required.', { status: 403 }));
  }
  const secure = new URL(url);
  secure.protocol = 'https:';
  return privateResponse(new Response(null, { status: 307, headers: { Location: secure.href } }));
}

export default {
  async fetch(request: Request, env: Env, context?: ExecutionContext) {
    const url = new URL(request.url);
    if (!isAllowedHostname(url.hostname, env)) {
      return privateResponse(new Response('The dashboard is not available at this address.', { status: 403 }));
    }
    if (url.protocol !== 'https:') return requireHttps(request, url);
    const missing = missingAccessSettings(env);
    if (missing.length > 0) return serveSetup(request, env, missing);
    if (await isHook(url, env)) return serveHook(request, env);
    if (url.pathname === mcpPath) return serveMcp(request, env);
    const visitor = await authorisedVisitor(request, env);
    if (!visitor) return signInRequired(request);
    if (visitor.isOwner) context?.waitUntil(recordOwner(env, visitor.id));
    // Everyone shares one dashboard, which is stored under the owner's ID.
    const owner = visitor.isOwner ? visitor.id : await findOwner(env).catch(() => undefined);
    if (owner === undefined) {
      return privateResponse(new Response('The dashboard could not be read. Try again.', { status: 502 }));
    }
    if (owner === null) return ownerNeeded(request);

    if (url.pathname.startsWith('/api/monzo/')) {
      try {
        return await serveMonzoRoute(request, env, owner);
      } catch {
        if (url.pathname === '/api/monzo/callback') {
          return privateResponse(new Response(null, { status: 303, headers: { Location: '/?monzo=failed' } }));
        }
        return privateResponse(Response.json({ error: 'Unable to update the Monzo connection.' }, { status: 502 }));
      }
    }
    if (url.pathname === releasePath) return serveRelease(request, env);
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
