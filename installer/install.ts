// Installs the dashboard in someone's own Cloudflare account, using access they approved.
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { signedOutView } from '../scripts/access.ts';
import { isNewer, parseRelease, type Release } from '../shared/release.ts';
import type { Asset, Bundle } from './bundle.ts';
import { changeApp } from './access-app.ts';
import {
  assistantHostname,
  assistantSetting,
  openAssistants,
  type Assistants,
  type OAuthSettings,
} from './assistants.ts';
import { addable, findProvider, loginMethods, type LoginMethod, type Provider } from './login.ts';

const api = 'https://api.cloudflare.com/client/v4';

/** The step shown after another one fails. */
export const undoing = 'Undoing the installation';

export class CloudflareError extends Error {
  readonly status: number;
  readonly codes: number[];
  constructor(what: string, status: number, errors: { code?: number; message?: string }[]) {
    const reasons = errors.map(({ code, message }) => `${message} (${code})`).join(', ');
    super(`${what}: ${reasons || 'no reason given'} [HTTP ${status}]`);
    this.status = status;
    this.codes = errors.flatMap(({ code }) => code ?? []);
  }
}

type Request = typeof fetch;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const checkDomain = (domain: string) =>
  `Check that ${domain} belongs to a domain that is active in this Cloudflare account, and that nothing else uses that address.`;

/** Calls Cloudflare's API. The description is for error messages, which never include the token. */
export function cloudflare(token: string, request: Request = fetch) {
  return async function call<Result>(
    what: string,
    path: string,
    init: { method?: string; json?: unknown; form?: FormData; token?: string } = {},
  ): Promise<Result> {
    const response = await request(`${api}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${init.token ?? token}`,
        ...(init.json !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.form,
    });
    const body = (await response.json().catch(() => null)) as {
      success?: boolean;
      result?: Result;
      errors?: { code?: number; message?: string }[];
    } | null;
    if (!response.ok || !body?.success) throw new CloudflareError(what, response.status, body?.errors ?? []);
    return body.result as Result;
  };
}

export type Call = ReturnType<typeof cloudflare>;

export interface Account {
  id: string;
  name: string;
}

export const listAccounts = (call: Call) => call<Account[]>('Read your accounts', '/accounts?per_page=50');

/** The sign-in address of the account's Zero Trust team, which is created if there is none. */
async function zeroTrustTeam(call: Call, account: string): Promise<string> {
  const path = `/accounts/${account}/access/organizations`;
  let team: { auth_domain?: string } | null = null;
  try {
    team = await call('Read the Zero Trust team', path);
  } catch (error) {
    // Being refused is not the same as having no team.
    const isMissing = error instanceof CloudflareError && (error.status === 404 || /not.enabled/i.test(error.message));
    if (!isMissing) throw error;
  }
  team = team?.auth_domain ? team : await call('Create the Zero Trust team', path, { method: 'POST', json: {} });
  if (!team?.auth_domain || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team.auth_domain))
    throw new Error('Cloudflare did not give a sign-in address for the Zero Trust team.');
  return team.auth_domain;
}

const readProviders = async (call: Call, account: string) =>
  (await call<Provider[] | null>('Read the login methods', `/accounts/${account}/access/identity_providers`)) ?? [];

/** The IDs of the chosen login methods. Adds the ones that the team does not have. */
async function provideLogin(call: Call, account: string, keys: string[], existing?: Provider[]): Promise<string[]> {
  const providers = existing ?? (await readProviders(call, account));
  const ids: string[] = [];
  for (const key of keys) {
    const provider = findProvider(providers, key);
    const kind = Object.hasOwn(addable, key) && addable[key];
    if (!provider && !kind) throw new Error('One of the login methods no longer exists. Start again.');
    const { id } =
      provider ??
      (await call<{ id: string }>('Add the login method', `/accounts/${account}/access/identity_providers`, {
        method: 'POST',
        json: { name: addable[key].name, type: key, config: addable[key].config },
      }));
    ids.push(id);
  }
  return ids;
}

/** The account's part of its workers.dev addresses, which is registered if there is none. */
async function workersSubdomain(call: Call, account: string): Promise<string> {
  const path = `/accounts/${account}/workers/subdomain`;
  try {
    const existing = await call<{ subdomain?: string } | null>('Read the workers.dev address', path);
    if (existing?.subdomain) return existing.subdomain;
  } catch (error) {
    if (!(error instanceof CloudflareError && error.status === 404)) throw error;
  }
  // Random, because the address is public and should not name anyone.
  const subdomain = `atoll-${randomBytes(4).toString('hex')}`;
  await call('Register a workers.dev address', path, { method: 'PUT', json: { subdomain } });
  return subdomain;
}

async function uploadAssets(call: Call, account: string, name: string, assets: Asset[]): Promise<string> {
  const session = await call<{ jwt: string; buckets?: string[][] }>(
    'Prepare the files',
    `/accounts/${account}/workers/scripts/${name}/assets-upload-session`,
    {
      method: 'POST',
      json: {
        manifest: Object.fromEntries(assets.map(({ path, hash, size }) => [path, { hash, size }])),
      },
    },
  );
  const buckets = (session.buckets ?? []).filter(bucket => bucket.length);
  // Cloudflare already has every file, so the first token is the final one.
  if (!buckets.length) return session.jwt;
  let finished = '';
  for (const bucket of buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const asset = assets.find(candidate => candidate.hash === hash);
      if (!asset) throw new Error('Cloudflare asked for a file that is not part of the dashboard.');
      form.append(hash, new File([asset.base64], hash, { type: asset.type }), hash);
    }
    const result = await call<{ jwt?: string } | null>(
      'Upload the files',
      `/accounts/${account}/workers/assets/upload?base64=true`,
      { method: 'POST', form, token: session.jwt },
    );
    finished = result?.jwt ?? finished;
  }
  if (!finished) throw new Error('Cloudflare did not confirm that the files were uploaded.');
  return finished;
}

type Binding = { type: string; name: string; text?: string };

/** The storage changes a dashboard still needs. An empty tag means that none has been applied yet. */
function missingMigrations({ migrations }: Bundle, appliedTag: string) {
  const applied = migrations.findIndex(({ tag }) => tag === appliedTag);
  if (appliedTag && applied < 0) throw new Error('This dashboard is newer than the installer, so it was not changed.');
  return migrations.slice(applied + 1);
}

/** Marks the Workers that are dashboards. Cloudflare returns it with the list of Workers, so any name can be found. */
const dashboardTag = 'atoll';

interface Upload {
  bundle: Bundle;
  assetsToken: string;
  bindings: Binding[];
  updateUrl: string;
  /** The last storage migration that was applied. Empty for a new dashboard. */
  appliedTag?: string;
  /** The Worker's own tags, which an upload would otherwise remove. */
  tags?: string[];
}

function workerForm({ bundle, assetsToken, bindings, updateUrl, appliedTag = '', tags = [] }: Upload) {
  const steps = missingMigrations(bundle, appliedTag);
  const own = [
    { type: 'assets', name: 'ASSETS' },
    ...bundle.durableObjects.map(object => ({ type: 'durable_object_namespace', ...object })),
    { type: 'plain_text', name: 'RELEASE', text: JSON.stringify(bundle.release) },
    { type: 'plain_text', name: 'UPDATE_URL', text: updateUrl },
  ];
  const form = new FormData();
  form.set(
    'metadata',
    JSON.stringify({
      main_module: 'index.js',
      compatibility_date: bundle.compatibilityDate,
      observability: bundle.observability,
      tags: [...new Set([...tags, dashboardTag])],
      assets: { jwt: assetsToken, config: bundle.assetsConfig },
      bindings: [...own, ...bindings.filter(({ name }) => own.every(binding => binding.name !== name))],
      ...(steps.length && {
        migrations: {
          ...(appliedTag && { old_tag: appliedTag }),
          new_tag: steps.at(-1)!.tag,
          steps: steps.map(({ tag: _tag, ...changes }) => changes),
        },
      }),
    }),
  );
  form.set('index.js', new File([bundle.script], 'index.js', { type: 'application/javascript+module' }));
  return form;
}

interface Target {
  account: Account;
  /** The Worker's name, which is also the start of its workers.dev address. */
  name: string;
}

export interface Installation extends Target {
  email: string;
  bundle: Bundle;
  /** Where the dashboard looks for updates. */
  updateUrl: string;
  /** The person's own address for it. Without one, it gets a workers.dev address. */
  domain?: string;
  /** The keys of the login methods it accepts. */
  methods: string[];
  /** Where AI assistants may return to after sign-in. Without it, none can connect. */
  assistants?: string[];
}

export interface Installed {
  hostname: string;
  /** The Access application that guards it. */
  appId: string;
  /** Why the address was not ready when the installer stopped waiting. */
  notReady?: string;
}

/** A dashboard that is already in the account. */
export interface Existing extends Omit<Installed, 'notReady'> {
  name: string;
  /** Null for copies that were deployed from a terminal, which does not record it. */
  release: Release | null;
  /** Empty when its sign-in rules were not made by the installer, which then leaves the dashboard alone. */
  owner: string;
  /** Who else can open it. */
  others: string[];
  /** The last storage migration that Cloudflare applied. */
  migrationTag: string;
  /** The names of its settings, without their values. */
  settings: string[];
  tags: string[];
  methods: LoginMethod[];
  /** Access policies that let in anyone else, because they were added or changed in Cloudflare. */
  otherPolicies: string[];
  /** The IDs of the login methods it accepts. Empty for every one that the team has. */
  providers: string[];
  /** Null when AI assistants have no address. */
  assistants: Assistants | null;
}

/** Enough to choose between dashboards. */
export type Summary = Pick<Existing, 'name' | 'hostname'>;

interface App {
  id: string;
  domain?: string;
  destinations?: { uri?: string }[] | null;
  allowed_idps?: string[] | null;
  oauth_configuration?: OAuthSettings | null;
  policies?: { name?: string; decision?: string; reusable?: boolean; include?: { email?: { email?: string } }[] }[];
}

interface Script {
  id: string;
  migration_tag?: string;
  tags?: string[] | null;
}

const covers = (app: App, hostname: string) =>
  [app.domain, ...(app.destinations ?? []).map(({ uri }) => uri)].includes(hostname);

const readApps = (call: Call, account: Account) =>
  call<App[]>('Read your Access applications', `/accounts/${account.id}/access/apps?per_page=1000`);

const readWorkers = (call: Call, account: Account) =>
  call<Script[]>('Read your Workers', `/accounts/${account.id}/workers/scripts`);

const readBindings = async (call: Call, { account, name }: Target) =>
  (
    await call<{ bindings?: Binding[] }>(
      'Read the dashboard’s settings',
      `/accounts/${account.id}/workers/scripts/${name}/settings`,
    )
  ).bindings ?? [];

/** The dashboard's own list of other people, from before it left that to Access. */
const retiredSetting = 'ACCESS_OTHER_EMAILS';

const ownerPolicy = (name: string) => `${name} owner`;
/** The rule that lets in people besides the owner. It is separate, so changing it can never lock the owner out. */
const othersPolicy = (name: string) => `${name} others`;

/** Lets Monzo report changes to one secret address without signing in. Every other address still needs sign-in. */
async function openHook(call: Call, { account, name }: Target, hostname: string) {
  const key = randomBytes(32).toString('hex');
  const path = `/accounts/${account.id}/access/apps`;
  const { id } = await call<{ id: string }>('Create the address for Monzo’s updates', path, {
    method: 'POST',
    json: {
      name: `${name} updates from Monzo`,
      type: 'self_hosted',
      domain: `${hostname}/hook/${key}`,
      app_launcher_visible: false,
      policies: [{ name: 'Everyone', decision: 'bypass', precedence: 1, include: [{ everyone: {} }] }],
    },
  });
  return { key, close: () => call('Remove the address for Monzo’s updates', `${path}/${id}`, { method: 'DELETE' }) };
}

function readRelease(text = '') {
  try {
    return parseRelease(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The address of a dashboard, or undefined when the Worker is not one that sign-in could be checked for. */
const dashboardHostname = (bindings: Binding[]) =>
  bindings.some(({ name }) => name === 'MONZO_STORE')
    ? bindings.find(({ name }) => name === 'ACCESS_HOSTNAME')?.text
    : undefined;

/** Each dashboard takes a request to read, and one visit to the installer may make only 50. */
const maxDashboards = 20;

/** Finds every dashboard in an account, and the names that its Workers use. Changes nothing. */
export async function findDashboards(
  call: Call,
  account: Account,
): Promise<{ dashboards: Summary[]; taken: string[] }> {
  const workers = await readWorkers(call, account);
  // Copies from before the tag are recognised by the name of their storage migration.
  const likely = workers
    .filter(({ tags, migration_tag }) => tags?.includes(dashboardTag) || /^monzo-v\d+$/.test(migration_tag ?? ''))
    .slice(0, maxDashboards);
  const apps = likely.length ? await readApps(call, account) : [];
  const dashboards: Summary[] = [];
  for (const { id: name } of likely) {
    const hostname = dashboardHostname(await readBindings(call, { account, name }));
    if (hostname && apps.some(app => covers(app, hostname))) dashboards.push({ name, hostname });
  }
  return { dashboards, taken: workers.map(({ id }) => id) };
}

/** The login methods to offer for a new dashboard. */
export async function newLoginMethods(call: Call, account: Account): Promise<LoginMethod[]> {
  // An account without a team has none yet, and Cloudflare refuses the question.
  const providers = await readProviders(call, account.id).catch(error => {
    if (error instanceof CloudflareError && (error.status === 404 || /not.enabled/i.test(error.message))) return [];
    throw error;
  });
  return loginMethods(providers).map(method => (method.key === 'onetimepin' ? { ...method, on: true } : method));
}

/** Reads one dashboard, without changing anything. */
export async function inspect(call: Call, target: Target): Promise<Existing | null> {
  const { account, name } = target;
  const worker = (await readWorkers(call, account)).find(({ id }) => id === name);
  if (!worker) return null;
  const bindings = await readBindings(call, target);
  const text = (wanted: string) => bindings.find(({ name }) => name === wanted)?.text;
  const hostname = dashboardHostname(bindings);
  const apps = hostname ? await readApps(call, account) : [];
  const app = hostname && apps.find(app => covers(app, hostname));
  if (!app)
    throw new Error(
      `${account.name} already has a Worker called ${name} that was not installed from here. Nothing was changed.`,
    );
  // Terraform makes reusable rules, which the installer must not change.
  const emails = (policy: string) =>
    (app.policies?.find(({ name, reusable }) => name === policy && !reusable)?.include ?? []).flatMap(
      ({ email }) => email?.email ?? [],
    );
  // The dashboard relies on Access alone, so a rule that lets in more than the people listed is worth pointing out.
  const isExpected = ({ name: policy, decision, include = [] }: NonNullable<App['policies']>[number]) =>
    decision === 'deny' ||
    (include.every(({ email }) => email?.email) &&
      ((policy === ownerPolicy(name) && include.length === 1) || policy === othersPolicy(name)));
  const settings = bindings.map(({ name }) => name);
  const entrance = apps.find(app => covers(app, assistantHostname(hostname)));
  return {
    name,
    hostname,
    appId: app.id,
    release: readRelease(text('RELEASE')),
    owner: emails(ownerPolicy(name))[0] ?? '',
    others: emails(othersPolicy(name)),
    migrationTag: worker.migration_tag ?? '',
    settings,
    tags: worker.tags ?? [],
    otherPolicies: (app.policies ?? []).filter(policy => !isExpected(policy)).map(policy => policy.name ?? 'Unnamed'),
    methods: loginMethods(await readProviders(call, account.id), app.allowed_idps ?? []),
    providers: app.allowed_idps ?? [],
    assistants: entrance
      ? {
          appId: entrance.id,
          addresses: entrance.oauth_configuration?.dynamic_client_registration?.allowed_uris ?? [],
          on: settings.includes(assistantSetting),
        }
      : null,
  };
}

interface Options {
  request?: Request;
  /** Looks at the new address as a signed-out visitor. */
  visit: Request;
  /** Notes for the log, which the person does not see. */
  log?: (note: string) => void;
  report?: (step: string) => void;
  wait?: (milliseconds: number) => Promise<unknown>;
}

const reasons: Record<number, string> = {
  403: 'the dashboard answered, but Cloudflare did not ask for sign-in',
  404: 'the dashboard has not arrived',
};

/** A new account's address can take several minutes. Few visits, because the free plan allows 50 requests in all. */
const pauses = [2_000, ...Array(6).fill(5_000), ...Array(18).fill(30_000)];

/** Waits until signed-out visitors are asked to sign in. Gives the reason if that takes too long. */
async function waitForSignIn(
  hostname: string,
  { visit, wait, log }: Required<Pick<Options, 'visit' | 'wait' | 'log'>>,
) {
  let seen = '';
  for (const pause of pauses) {
    await wait(pause);
    let reason = '';
    const view = await signedOutView(hostname, (async (input: string, init?: RequestInit) => {
      const response = await visit(input, init);
      reason = reasons[response.status] ?? `HTTP ${response.status}`;
      return response;
    }) as Request).catch(error => {
      reason = error instanceof Error ? error.message : String(error);
      return 'not ready';
    });
    if (view === 'public') throw new Error('The dashboard answered without asking for sign-in.');
    if (view === 'sign-in') return undefined;
    if (reason !== seen) log(`${hostname}: ${reason}`);
    seen = reason;
  }
  return seen;
}

/** Installs a new dashboard. If a step fails, it removes what it made, and nothing else. */
export async function install(
  token: string,
  { account, name, email, bundle, updateUrl, domain, methods, assistants }: Installation,
  { request = fetch, visit, report = () => {}, log = () => {}, wait = delay }: Options,
): Promise<Installed> {
  const call = cloudflare(token, request);
  const root = `/accounts/${account.id}`;

  report('Checking your account');
  if ((await readWorkers(call, account)).some(({ id }) => id === name))
    throw new Error(`${account.name} already has a Worker called ${name}. Nothing was changed.`);
  const team = await zeroTrustTeam(call, account.id);
  const hostname = domain ?? `${name}.${await workersSubdomain(call, account.id)}.workers.dev`;
  if ((await readApps(call, account)).some(app => covers(app, hostname)))
    throw new Error(`${account.name} already has an Access application for ${hostname}. Nothing was changed.`);
  const domains = `${root}/workers/domains`;
  if (domain) {
    const [used] =
      (await call<{ service?: string }[] | null>('Read your domains', `${domains}?hostname=${domain}`)) ?? [];
    if (used) throw new Error(`${domain} already belongs to the Worker ${used.service}. Nothing was changed.`);
  }
  const providers = await provideLogin(call, account.id, methods);

  const undo: (() => Promise<unknown>)[] = [];
  try {
    // Sign-in comes first, so the dashboard is never online without it.
    report('Setting up your private sign-in');
    const app = await call<{ id: string; aud: string }>('Create the Access application', `${root}/access/apps`, {
      method: 'POST',
      json: {
        name,
        type: 'self_hosted',
        domain: hostname,
        session_duration: '30m',
        enable_binding_cookie: true,
        http_only_cookie_attribute: true,
        app_launcher_visible: true,
        allowed_idps: providers,
        policies: [{ name: ownerPolicy(name), decision: 'allow', precedence: 1, include: [{ email: { email } }] }],
      },
    }).catch(error => {
      throw domain ? new Error(`${message(error)}. ${checkDomain(domain)}`) : error;
    });
    undo.push(() => call('Remove the Access application', `${root}/access/apps/${app.id}`, { method: 'DELETE' }));

    const hook = await openHook(call, { account, name }, hostname);
    undo.push(hook.close);

    const entrance =
      assistants && (await openAssistants(call, { account, name, hostname, owner: email, providers }, assistants));
    if (entrance) undo.push(entrance.close);

    report('Uploading the dashboard');
    const assetsToken = await uploadAssets(call, account.id, name, bundle.assets);
    const secrets = {
      ACCESS_ISSUER: `https://${team}`,
      ACCESS_AUD: app.aud,
      ACCESS_ALLOWED_EMAIL: email,
      MONZO_TOKEN_KEY: randomBytes(32).toString('base64'),
      WEBHOOK_KEY: hook.key,
      ...(entrance && { [assistantSetting]: entrance.audience }),
    };
    const bindings = [
      { type: 'plain_text', name: 'ACCESS_HOSTNAME', text: hostname },
      ...Object.entries(secrets).map(([name, text]) => ({ type: 'secret_text', name, text })),
    ];
    const script = `${root}/workers/scripts/${name}`;
    await call('Create the Worker', script, {
      method: 'PUT',
      form: workerForm({ bundle, assetsToken, bindings, updateUrl }),
    });
    undo.push(() => call('Remove the Worker', `${script}?force=true`, { method: 'DELETE' }));

    report('Turning on its address');
    await call(domain ? 'Turn off the other address' : 'Turn on the address', `${script}/subdomain`, {
      method: 'POST',
      json: { enabled: !domain, previews_enabled: false },
    });
    if (domain) {
      // Cloudflare adds the DNS record and certificate. It refuses an address that is in use, unless told to replace it.
      const { id } = await call<{ id: string }>('Connect your domain', domains, {
        method: 'PUT',
        json: { hostname: domain, service: name },
      }).catch(error => {
        throw new Error(`${message(error)}. ${checkDomain(domain)}`);
      });
      undo.push(() => call('Disconnect your domain', `${domains}/${id}`, { method: 'DELETE' }));
    }

    report('Checking that it is private');
    // Slow is not unsafe, so the installation stays. The dashboard itself refuses anyone Access has not signed in.
    const notReady = await waitForSignIn(hostname, { visit, wait, log });
    if (notReady) return { hostname, appId: app.id, notReady };
    // Sign-in can work before the dashboard behind it has reached all of Cloudflare, which cannot be seen from here.
    report('Waiting for the dashboard to reach Cloudflare’s network');
    await wait(30_000);
    return { hostname, appId: app.id };
  } catch (error) {
    report(undoing);
    const left: string[] = [];
    for (const step of undo.reverse()) await step().catch(problem => left.push(message(problem)));
    const reason = message(error);
    throw new Error(left.length ? `${reason} Not everything could be removed. ${left.join(' ')}` : reason);
  }
}

/** Replaces the code of a dashboard. Its data, secrets and address stay, and a failed upload leaves the old copy. */
export async function update(
  token: string,
  { account, name, bundle, updateUrl }: Omit<Installation, 'email' | 'domain' | 'methods' | 'assistants'>,
  { request = fetch, visit, report = () => {}, log = () => {}, wait = delay }: Options,
): Promise<Installed> {
  const call = cloudflare(token, request);

  report('Checking your dashboard');
  const existing = await inspect(call, { account, name });
  if (!existing) throw new Error(`${account.name} no longer has a dashboard called ${name}.`);
  if (!existing.owner) throw new Error('This dashboard was deployed another way, so it was not changed.');
  // Without this tag, Cloudflare could be asked to create the storage again.
  if (!existing.migrationTag)
    throw new Error('Cloudflare did not say which storage the dashboard uses. Nothing was changed.');
  // Refuses a dashboard that is too new before anything is created.
  missingMigrations(bundle, existing.migrationTag);
  if (existing.release && isNewer(existing.release, bundle.release))
    throw new Error('This dashboard is newer than the installer, so it was not changed.');
  // Cloudflare copies each value from the current version, so secrets are never read.
  const bindings: Binding[] = existing.settings
    .filter(name => name !== retiredSetting)
    .map(name => ({ type: 'inherit', name }));
  if (!existing.methods.some(({ on }) => on)) await provideLogin(call, account.id, ['onetimepin']);

  report('Uploading the new version');
  const assetsToken = await uploadAssets(call, account.id, name, bundle.assets);
  // Copies from before live updates do not have a key yet.
  const hook = existing.settings.includes('WEBHOOK_KEY')
    ? null
    : await openHook(call, { account, name }, existing.hostname);
  if (hook) bindings.push({ type: 'secret_text', name: 'WEBHOOK_KEY', text: hook.key });
  try {
    await call('Update the Worker', `/accounts/${account.id}/workers/scripts/${name}`, {
      method: 'PUT',
      form: workerForm({
        bundle,
        assetsToken,
        bindings,
        updateUrl,
        appliedTag: existing.migrationTag,
        tags: existing.tags,
      }),
    });
  } catch (error) {
    // The old copy does not know the key, so the address leads nowhere if this fails too.
    await hook?.close().catch(() => {});
    throw error;
  }

  report('Checking that it is private');
  const { hostname, appId } = existing;
  const notReady = await waitForSignIn(hostname, { visit, wait, log });
  return { hostname, appId, ...(notReady && { notReady }) };
}

/** Sets who can open the dashboard besides its owner. Access alone decides this. */
export async function setOthers(
  call: Call,
  { account, name, appId }: Target & { appId: string },
  others: string[],
  /** Whether anyone loses access, whose session would otherwise last until it runs out. */
  endSessions: boolean,
) {
  const app = `/accounts/${account.id}/access/apps/${appId}`;
  const policies = `${app}/policies`;
  const current = (await call<{ id: string; name?: string }[]>('Read who can sign in', policies)).find(
    policy => policy.name === othersPolicy(name),
  );
  if (others.length) {
    await call('Change who can sign in', current ? `${policies}/${current.id}` : policies, {
      method: current ? 'PUT' : 'POST',
      json: {
        name: othersPolicy(name),
        decision: 'allow',
        precedence: 2,
        include: others.map(email => ({ email: { email } })),
      },
    });
  } else if (current) await call('Change who can sign in', `${policies}/${current.id}`, { method: 'DELETE' });
  // After the rules have changed, so that nobody removed can start a new session.
  if (endSessions) await call('End the current sessions', `${app}/revoke_tokens`, { method: 'POST' });
}

/** Sets how people sign in to one dashboard, whose applications all accept the same. A method that is turned off stays in the team, where other apps may use it. */
export async function setLogin(call: Call, account: Account, appIds: string[], keys: string[]) {
  const allowed_idps = await provideLogin(call, account.id, keys);
  for (const appId of appIds) await changeApp(call, 'Change how you sign in', account, appId, () => ({ allowed_idps }));
}
