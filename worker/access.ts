import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Env, MonzoEnv } from './env.ts';

let signingKeys: JWTVerifyGetKey;
let signingIssuer: string | undefined;

// An issuer elsewhere could sign its own tokens, so only a Cloudflare Access team is accepted.
const formats = {
  ACCESS_ISSUER: /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/,
  ACCESS_AUD: /^[0-9a-f]{64}$/,
  ACCESS_ALLOWED_EMAIL: /^[^\s@,*]+@[^\s@,*]+$/,
};

/** Whether AI assistants can be signed in. */
export const hasAssistantAccess = ({ ACCESS_MCP_AUD }: Pick<MonzoEnv, 'ACCESS_MCP_AUD'>) =>
  formats.ACCESS_AUD.test(ACCESS_MCP_AUD?.trim() ?? '');

export type AccessSetting = keyof typeof formats;

const readSetting = (env: Env, name: AccessSetting) => env[name]?.trim() ?? '';

/** The names of the Access settings that are missing or malformed. Without all of them nobody can be let in. */
export function missingAccessSettings(env: Env) {
  return (Object.keys(formats) as AccessSetting[]).filter(name => !formats[name].test(readSetting(env, name)));
}

/** Whether the Worker may answer on this hostname. Every hostname is allowed unless one is set. */
export function isAllowedHostname(hostname: string, env: Env) {
  return env.ACCESS_HOSTNAME === undefined || env.ACCESS_HOSTNAME.trim().toLowerCase() === hostname;
}

export interface Visitor {
  /** The ID that Access gives this person. */
  id: string;
  /** Says only whose ID the data is stored under. Everyone can do the same things. */
  isOwner: boolean;
}

/**
 * The signed-in person, or null without proof that Access let them into this application. Access alone decides who may
 * come in. The token is the only proof: a request can reach the Worker on an address that Access does not cover, so
 * nothing else about it, such as its hostname, cookies or email header, is trusted. A token for the dashboard is not
 * one for assistants, or the other way round.
 */
export async function authorisedVisitor(
  request: Request,
  env: Env,
  application: 'ACCESS_AUD' | 'ACCESS_MCP_AUD' = 'ACCESS_AUD',
): Promise<Visitor | null> {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || missingAccessSettings(env).length > 0) return null;
  const issuer = readSetting(env, 'ACCESS_ISSUER');
  const audience = env[application]?.trim();
  // Without one, any application's token would do.
  if (!audience) return null;

  if (signingIssuer !== issuer) {
    signingKeys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    signingIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, signingKeys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'email'],
    });
    if (payload.type !== 'app' || typeof payload.email !== 'string' || !payload.email) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    const isOwner = payload.email.toLowerCase() === readSetting(env, 'ACCESS_ALLOWED_EMAIL').toLowerCase();
    return { id: payload.sub, isOwner };
  } catch {
    return null;
  }
}
