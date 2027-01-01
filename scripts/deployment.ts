import { existsSync, readFileSync } from 'node:fs';

export type Target = 'dashboard' | 'demo' | 'site';

export interface Settings {
  accountId?: string;
  /** workerName keeps an earlier deployment on its own Worker, which holds its data. */
  dashboard?: { hostname: string; workerName?: string };
  demo?: { hostname: string; public?: boolean };
  site?: { hostname: string; public?: boolean; repoUrl?: string; installUrl?: string; supportUrl?: string };
}

const allowedKeys = {
  dashboard: ['hostname', 'workerName'],
  demo: ['hostname', 'public'],
  site: ['hostname', 'public', 'repoUrl', 'installUrl', 'supportUrl'],
};

function fail(message: string): never {
  throw new Error(`deployment.json: ${message}`);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

export function parseSettings(value: unknown): Settings {
  const settings = record(value, 'the file');
  for (const key of Object.keys(settings)) {
    if (key !== 'accountId' && !(key in allowedKeys)) fail(`${key} is not a setting.`);
  }
  if (
    settings.accountId !== undefined &&
    !(typeof settings.accountId === 'string' && /^[0-9a-f]{32}$/.test(settings.accountId))
  )
    fail('accountId must be 32 lowercase hexadecimal characters.');

  const hostnames = new Set<string>();
  for (const [target, keys] of Object.entries(allowedKeys)) {
    if (settings[target] === undefined) continue;
    const section = record(settings[target], target);
    for (const [key, setting] of Object.entries(section)) {
      if (!keys.includes(key)) fail(`${target}.${key} is not a setting.`);
      if (key === 'public' && typeof setting !== 'boolean') fail(`${target}.public must be true or false.`);
      if (key.endsWith('Url') && !(typeof setting === 'string' && /^https:\/\/\S+$/.test(setting)))
        fail(`${target}.${key} must be an https:// address.`);
    }
    if (
      section.workerName !== undefined &&
      !(typeof section.workerName === 'string' && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(section.workerName))
    )
      fail(`${target}.workerName must be the name of a Worker.`);
    const { hostname } = section;
    if (typeof hostname !== 'string' || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(hostname))
      fail(`${target}.hostname must be a lowercase hostname, such as fin.example.com.`);
    if (hostnames.has(hostname)) fail(`${hostname} is used twice.`);
    hostnames.add(hostname);
  }
  return settings as Settings;
}

export function readSettings(path: string): Settings {
  if (!existsSync(path)) return {};
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    fail('the file is not valid JSON.');
  }
  return parseSettings(value);
}

// Serves the Worker only on the chosen hostname.
export function configFor(
  target: Target,
  base: Record<string, unknown>,
  hostname: string,
  workerName?: string,
): Record<string, unknown> {
  const { route: _route, routes: _routes, ...config } = base;
  if (workerName) config.name = workerName;
  // The dashboard's Worker also refuses any other address that reaches it. The other two have no Worker script.
  if (target === 'dashboard') config.vars = { ...(config.vars as object | undefined), ACCESS_HOSTNAME: hostname };
  if (!hostname.endsWith('.workers.dev')) {
    return {
      ...config,
      workers_dev: false,
      preview_urls: false,
      routes: [{ pattern: hostname, custom_domain: true }],
    };
  }
  if (hostname.split('.')[0] !== config.name)
    throw new Error(`The workers.dev address must start with the Worker name, ${config.name}.`);
  return { ...config, workers_dev: true, preview_urls: false };
}

export function buildEnvironment(settings: Settings): Record<string, string> {
  const values = {
    DEMO_SITE_URL: settings.site && `https://${settings.site.hostname}`,
    SITE_DEMO_URL: settings.demo && `https://${settings.demo.hostname}`,
    SITE_REPO_URL: settings.site?.repoUrl,
    SITE_INSTALL_URL: settings.site?.installUrl,
    SITE_SUPPORT_URL: settings.site?.supportUrl,
    SITE_PUBLIC: settings.site?.public && 'true',
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1])));
}
