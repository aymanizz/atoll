// The ways to sign in. Cloudflare keeps them for the whole Zero Trust team, and each dashboard accepts some of them.

/** A login method that the team already has. */
export interface Provider {
  id: string;
  name?: string;
  type?: string;
}

export interface LoginMethod {
  /** The type for the methods below, which may not exist yet. The ID for any other. */
  key: string;
  label: string;
  /** Whether the dashboard accepts it. */
  on: boolean;
}

/** What the installer can add to a team. */
export const addable: Record<string, { label: string; name: string; config: Record<string, unknown> }> = {
  onetimepin: { label: 'A code sent by email', name: 'One-time PIN', config: {} },
  passkeys: { label: 'A passkey', name: 'Passkeys', config: { login_page_auto_prompt: false } },
  // Open to every Cloudflare user, it would trust whatever email address someone's Cloudflare account has.
  cloudflare: { label: 'Cloudflare account', name: 'Cloudflare', config: { restrict_to_account_members: true } },
};

const keyOf = (provider: Provider, providers: Provider[]) => {
  const { type = '' } = provider;
  const isFirst = providers.find(candidate => candidate.type === type) === provider;
  return Object.hasOwn(addable, type) && isFirst ? type : provider.id;
};

/** Every method to offer. Without a list of accepted IDs, a dashboard accepts all that the team has. */
export function loginMethods(providers: Provider[], accepted: string[] = []): LoginMethod[] {
  const existing = providers.map(provider => {
    const key = keyOf(provider, providers);
    const label = addable[key]?.label ?? provider.name ?? provider.type ?? 'Unnamed';
    return { key, label, on: !accepted.length || accepted.includes(provider.id) };
  });
  const find = (key: string) => existing.find(method => method.key === key);
  return [
    ...Object.entries(addable).map(([key, { label }]) => find(key) ?? { key, label, on: false }),
    ...existing.filter(({ key }) => !Object.hasOwn(addable, key)),
  ];
}

export const findProvider = (providers: Provider[], key: string) =>
  providers.find(provider => keyOf(provider, providers) === key);

export const chosen = (methods: LoginMethod[]) => methods.filter(({ on }) => on).map(({ key }) => key);

/**
 * Whether someone outside the Cloudflare account could sign in. They cannot use Cloudflare. To set up a passkey they first
 * prove who they are with another method, and Cloudflare emails a code for that only when passkeys are the only method.
 */
export const worksForOthers = (keys: string[]) =>
  keys.some(key => key !== 'cloudflare' && key !== 'passkeys') || (keys.length === 1 && keys[0] === 'passkeys');
