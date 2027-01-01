import { demoTransactions } from './demo.ts';
import type { Env } from './env.ts';
import { applyChanges, noSettings } from '../shared/settings.ts';
import { privateResponse, serveDashboard } from './http.ts';
import { serveSettings, settingsPath } from './settings.ts';

/** Kept until the local Worker restarts. */
let settings = noSettings;

export default {
  fetch(request: Request, env: Env) {
    if (new URL(request.url).hostname !== '127.0.0.1') {
      return privateResponse(new Response('Use the loopback address.', { status: 403 }));
    }
    if (new URL(request.url).pathname === settingsPath) {
      return serveSettings(request, changes => {
        settings = { revision: settings.revision + 1, settings: applyChanges(settings.settings, changes) };
        return Response.json(settings);
      });
    }
    return serveDashboard(request, env, () => Response.json({ ...demoTransactions(), settings }));
  },
} satisfies ExportedHandler<Env>;
