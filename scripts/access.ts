// Checks that Cloudflare Access keeps a hostname private.

interface Policy {
  name?: string;
  decision?: string;
  include?: Record<string, unknown>[];
}

export interface AccessApp {
  name?: string;
  type?: string;
  domain?: string;
  self_hosted_domains?: string[];
  destinations?: { type?: string; uri?: string; overrides?: unknown[] }[];
  policies?: Policy[];
}

/** Dashboards read this to notice updates. It holds only a version and a commit ID, so it may be public. */
const versionFile = '/install/version.json';

/** Monzo calls this to report changes. The key is a secret, and the Worker returns nothing from here. */
const hook = /^\/hook\/[0-9a-f]{64}$/;

const mayBePublic = (path: string) => path === versionFile || hook.test(path);

function addresses(app: AccessApp): string[] {
  const uris = app.destinations?.filter(({ type }) => type === 'public').map(({ uri }) => uri) ?? [];
  return [app.domain, ...(app.self_hosted_domains ?? []), ...uris]
    .filter(uri => uri !== undefined)
    .map(uri => uri.toLowerCase().replace(/^https?:\/\//, ''));
}

// Only policies that name exact people count as private. Anything unfamiliar is refused.
function namesPeople(policy: Policy): boolean {
  if (policy.decision === 'deny') return true;
  return (
    policy.decision === 'allow' &&
    Array.isArray(policy.include) &&
    policy.include.length > 0 &&
    policy.include.every(rule => Object.keys(rule).length > 0 && Object.keys(rule).every(key => key === 'email'))
  );
}

export function privacyProblems(apps: AccessApp[], hostname: string): string[] {
  // Applications for single paths take precedence over the whole hostname, so they are checked too.
  const matching = apps
    .filter(app => addresses(app).some(address => address.split('/')[0] === hostname))
    .filter(app =>
      addresses(app).some(address => !(address.startsWith(hostname) && mayBePublic(address.slice(hostname.length)))),
    );
  const coversAll = matching.some(
    app => app.type === 'self_hosted' && addresses(app).some(address => address.replace(/\/\*?$/, '') === hostname),
  );
  const problems = coversAll ? [] : [`No Access application covers all of ${hostname}.`];
  for (const app of matching) {
    const name = app.name ?? 'Unnamed application';
    if (!app.policies?.length) problems.push(`${name} has no policies.`);
    for (const policy of app.policies ?? []) {
      if (!namesPeople(policy))
        problems.push(
          `${name}: the policy ${policy.name ?? 'without a name'} does not allow only named email addresses.`,
        );
    }
    if (app.destinations?.some(destination => destination.overrides?.length))
      problems.push(`${name} makes some paths public.`);
  }
  return problems;
}

export async function readAccessApps(accountId: string, token: string, request = fetch): Promise<AccessApp[]> {
  const apps: AccessApp[] = [];
  for (let page = 1; ; page++) {
    const response = await request(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/access/apps?per_page=50&page=${page}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) throw new Error(`Cloudflare did not return the Access applications (HTTP ${response.status}).`);
    const body = (await response.json()) as { result?: AccessApp[] | null; result_info?: { total_pages?: number } };
    if (!Array.isArray(body.result)) throw new Error('Cloudflare did not return the Access applications.');
    apps.push(...body.result);
    if (page >= (body.result_info?.total_pages ?? 1)) return apps;
  }
}

export type SignedOutView = 'sign-in' | 'public' | 'not ready';

// A signed-out visitor must be sent to the Access sign-in page.
export async function signedOutView(hostname: string, request = fetch): Promise<SignedOutView> {
  const response = await request(`https://${hostname}/`, { redirect: 'manual' });
  if (response.ok) return 'public';
  const location = response.headers.get('location');
  return location && URL.canParse(location) && new URL(location).hostname.endsWith('.cloudflareaccess.com')
    ? 'sign-in'
    : 'not ready';
}
