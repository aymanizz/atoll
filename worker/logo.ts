import { privateResponse } from './http.ts';

/** Leaves out SVG, which can contain scripts. */
const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/**
 * Passes on the image of a merchant or account, so that the browser never contacts the site it is kept on.
 * Only the dashboard's own pages can ask, or any other site could use this to load images.
 */
export async function serveLogo(request: Request) {
  if (request.method !== 'GET') return privateResponse(new Response(null, { status: 405, headers: { Allow: 'GET' } }));
  if (request.headers.get('Sec-Fetch-Site') !== 'same-origin') {
    return privateResponse(new Response(null, { status: 403 }));
  }
  const address = new URL(request.url).searchParams.get('url') ?? '';
  if (!URL.canParse(address) || new URL(address).protocol !== 'https:') {
    return privateResponse(new Response(null, { status: 400 }));
  }
  try {
    const logo = await fetch(address, { signal: AbortSignal.timeout(8000) });
    const type = logo.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
    if (!logo.ok || !imageTypes.includes(type)) {
      await logo.body?.cancel();
      return privateResponse(new Response(null, { status: 404 }));
    }
    const response = privateResponse(new Response(logo.body, { headers: { 'Content-Type': type } }));
    response.headers.set('Cache-Control', 'private, max-age=2592000');
    return response;
  } catch {
    return privateResponse(new Response(null, { status: 502 }));
  }
}
