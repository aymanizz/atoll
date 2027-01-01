import { parseRelease, type Release } from '../shared/release.ts';
import type { ReleaseCheck } from '../shared/snapshot.ts';
import type { Env } from './env.ts';
import { privateResponse } from './http.ts';

export const releasePath = '/api/release';
const maxBody = 4096;

/** The installer's address, or null when it is missing or not usable. */
function updateAddress({ UPDATE_URL }: Env) {
  const address = UPDATE_URL?.trim().replace(/\/+$/, '') ?? '';
  return /^https:\/\/[^\s/?#@\\]+(\/[^\s?#\\]*)?$/.test(address) && URL.canParse(address) ? address : null;
}

/** Asked by the Worker, so the other site sees nothing about the visitor. */
async function readLatest(address: string, fresh: boolean): Promise<Release | null> {
  try {
    const response = await fetch(`${address}/version.json`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      // Someone who asks for a check wants the answer as it is now.
      ...(fresh ? { cache: 'no-store' } : { cf: { cacheTtl: 3600 } }),
    });
    if (!response.ok || !response.body) return null;
    const decoder = new TextDecoder();
    let text = '';
    for await (const chunk of response.body) {
      text += decoder.decode(chunk, { stream: true });
      if (text.length > maxBody) return null;
    }
    return parseRelease(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The newest release that the installer offers. The caller has already checked who is asking. */
export async function serveRelease(request: Request, env: Env) {
  if (request.method !== 'GET') return privateResponse(new Response(null, { status: 405, headers: { Allow: 'GET' } }));
  const updateUrl = updateAddress(env);
  const fresh = new URL(request.url).searchParams.has('fresh');
  const latest = updateUrl && (await readLatest(updateUrl, fresh));
  return privateResponse(Response.json({ latest: latest || null, updateUrl } satisfies ReleaseCheck));
}
