import { authorisedVisitor, hasAssistantAccess } from '../access.ts';
import { findOwner } from '../directory.ts';
import type { Env } from '../env.ts';
import { isSameOrigin, privateResponse } from '../http.ts';
import { monzoStore } from '../monzo/routes.ts';

/** Where AI assistants connect. It has its own Access application, which signs them in with OAuth. */
export const mcpPath = '/mcp';
const maxBody = 200_000;

const refuse = (status: number, error: string, headers?: HeadersInit) =>
  privateResponse(Response.json({ error }, { status, headers }));

/** Checks who is asking, then passes the message to the owner's store, which has the time to read a long history. */
export async function serveMcp(request: Request, env: Env) {
  if (!hasAssistantAccess(env)) return refuse(404, 'AI assistants are not set up for this dashboard.');
  // Assistants are not web pages, so a page on another site must not reach this through the owner's browser.
  if (request.headers.has('Origin') && !isSameOrigin(request)) return refuse(403, 'Other sites cannot connect.');
  const visitor = await authorisedVisitor(request, env, 'ACCESS_MCP_AUD');
  if (!visitor) return refuse(401, 'Sign in through Cloudflare Access.');
  if (!visitor.isOwner) return refuse(403, 'Only the owner can connect an assistant.');
  if (request.method !== 'POST') return refuse(405, 'Send a POST request.', { Allow: 'POST' });
  const body = await request.text();
  if (body.length > maxBody) return refuse(413, 'The message is too long.');
  try {
    // Access may give the same person another ID here, so the one from their dashboard visit decides which data it is.
    const owner = await findOwner(env);
    if (owner === null) return refuse(409, 'The owner has to open the dashboard once first.');
    // Leaves out the sign-in token, which the store does not need.
    const headers = [...request.headers].filter(([name]) => /^(accept|content-type|mcp-.+)$/i.test(name));
    return privateResponse(
      await monzoStore(env, owner).fetch('https://monzo.internal/mcp', { method: 'POST', headers, body }),
    );
  } catch (error) {
    console.error('assistant_failed', error instanceof Error ? error.name : typeof error);
    return refuse(502, 'The dashboard could not be read. Try again.');
  }
}
