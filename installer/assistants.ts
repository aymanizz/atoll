// Lets AI assistants connect to a dashboard. They sign in with OAuth, which Cloudflare Access handles, at an address
// with an Access application of its own. What they are given there opens nothing else.
import { changeApp } from './access-app.ts';
import type { Account, Call, Existing } from './install.ts';

export const maxAddresses = 10;

/** The Worker's setting that turns its address for assistants on. */
export const assistantSetting = 'ACCESS_MCP_AUD';

export const assistantHostname = (hostname: string) => `${hostname}/mcp`;

/** How a dashboard's assistants are set up. */
export interface Assistants {
  appId: string;
  /** Where assistants may return to after sign-in, besides this computer. */
  addresses: string[];
  /** Whether the dashboard answers them. False when setting it up was cut short. */
  on: boolean;
}

export interface OAuthSettings {
  dynamic_client_registration?: { allowed_uris?: string[] | null } | null;
}

/** Schemes that a browser could run or that anyone on the network could read. */
const unsafeSchemes = ['http:', 'javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:'];

/** Whether an assistant may return to this address. Apps on the same computer need no entry. */
export function isReturnAddress(text: string) {
  if (text.length > 300 || !/^[a-z][a-z0-9+.-]*:\/\/[^\s*#\\]+$/i.test(text) || !URL.canParse(text)) return false;
  const { protocol, username, password } = new URL(text);
  return !unsafeSchemes.includes(protocol) && !username && !password;
}

const registration = (addresses: string[]) => ({
  enabled: true,
  allow_any_on_localhost: true,
  allow_any_on_loopback: true,
  allowed_uris: addresses,
});

interface Dashboard {
  account: Account;
  name: string;
  hostname: string;
  owner: string;
  /** The IDs of the login methods it accepts. Empty for every one that the team has. */
  providers: string[];
}

/** Creates the address for assistants, which only the owner can sign in to. */
export async function openAssistants(
  call: Call,
  { account, name, hostname, owner, providers }: Dashboard,
  addresses: string[],
) {
  const path = `/accounts/${account.id}/access/apps`;
  const { id, aud } = await call<{ id: string; aud: string }>('Create the address for AI assistants', path, {
    method: 'POST',
    json: {
      name: `${name} assistants`,
      type: 'self_hosted',
      domain: assistantHostname(hostname),
      session_duration: '30m',
      app_launcher_visible: false,
      allowed_idps: providers,
      policies: [{ name: `${name} owner`, decision: 'allow', precedence: 1, include: [{ email: { email: owner } }] }],
      oauth_configuration: {
        enabled: true,
        dynamic_client_registration: registration(addresses),
        grant: { access_token_lifetime: '15m', session_duration: '336h' },
      },
    },
  });
  return {
    audience: aud,
    close: () => call('Remove the address for AI assistants', `${path}/${id}`, { method: 'DELETE' }),
  };
}

type Target = { account: Account; existing: Existing };

const secrets = ({ account, existing }: Target) => `/accounts/${account.id}/workers/scripts/${existing.name}/secrets`;
const application = ({ account }: Target, { appId }: Assistants) => `/accounts/${account.id}/access/apps/${appId}`;

/** Lets assistants connect, or changes which ones can. */
export async function allowAssistants(call: Call, target: Target, addresses: string[]) {
  const { account, existing } = target;
  const { assistants } = existing;
  if (assistants?.on) {
    await changeApp(call, 'Change which assistants can connect', account, assistants.appId, app => {
      const current = (app.oauth_configuration ?? {}) as Record<string, unknown>;
      const rules = (current.dynamic_client_registration ?? {}) as Record<string, unknown>;
      return {
        oauth_configuration: {
          ...current,
          enabled: true,
          dynamic_client_registration: { ...rules, ...registration(addresses) },
        },
      };
    });
    return;
  }
  // Left by an attempt that was cut short. The dashboard never knew its audience.
  if (assistants)
    await call('Remove the address for AI assistants', application(target, assistants), { method: 'DELETE' });
  const { name, hostname, owner, providers } = existing;
  const opened = await openAssistants(call, { account, name, hostname, owner, providers }, addresses);
  try {
    await call('Turn on AI assistants', secrets(target), {
      method: 'PUT',
      json: { name: assistantSetting, text: opened.audience, type: 'secret_text' },
    });
  } catch (error) {
    // Without the setting the address leads nowhere, so it is safe even if this fails too.
    await opened.close().catch(() => {});
    throw error;
  }
}

/** Stops every assistant and removes their address. */
export async function removeAssistants(call: Call, target: Target) {
  const { settings, assistants } = target.existing;
  // First, so that the dashboard stops answering even if the rest fails.
  if (settings.includes(assistantSetting))
    await call('Turn off AI assistants', `${secrets(target)}/${assistantSetting}`, { method: 'DELETE' });
  if (assistants)
    await call('Remove the address for AI assistants', application(target, assistants), { method: 'DELETE' });
}

/** Makes every assistant ask the owner to sign in again. */
export const signOutAssistants = (call: Call, target: Target, assistants: Assistants) =>
  call('Sign out AI assistants', `${application(target, assistants)}/revoke_tokens`, { method: 'POST' });
