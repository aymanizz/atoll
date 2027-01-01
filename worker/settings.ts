import { isSettingsChange, type SettingsChange } from '../shared/settings.ts';
import { isSameOrigin, privateResponse } from './http.ts';

export const settingsPath = '/api/settings';
const maxBody = 500_000;

/** Checks the changes sent by the dashboard before they are saved. The caller has already checked who sent them. */
export async function serveSettings(
  request: Request,
  save: (changes: SettingsChange[]) => Response | Promise<Response>,
) {
  if (request.method !== 'POST')
    return privateResponse(new Response(null, { status: 405, headers: { Allow: 'POST' } }));
  if (!isSameOrigin(request)) {
    return privateResponse(new Response(null, { status: 403 }));
  }
  const body = await request.text();
  if (body.length > maxBody) return privateResponse(new Response(null, { status: 413 }));
  let changes: unknown;
  try {
    changes = JSON.parse(body);
  } catch {
    changes = null;
  }
  if (!Array.isArray(changes) || !changes.every(isSettingsChange)) {
    return privateResponse(new Response(null, { status: 400 }));
  }
  try {
    return privateResponse(await save(changes));
  } catch {
    return privateResponse(new Response(null, { status: 502 }));
  }
}
