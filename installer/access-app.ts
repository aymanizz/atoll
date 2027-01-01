// Changes to an Access application that is already there.
import type { Account, Call } from './install.ts';

type FullApp = Record<string, unknown> & {
  aud?: string;
  policies?: (Record<string, unknown> & { reusable?: boolean })[];
};

/** Changes parts of an application. Cloudflare replaces all of it, so everything else is sent back as it was. */
export async function changeApp(
  call: Call,
  what: string,
  account: Account,
  appId: string,
  changes: (app: Record<string, unknown>) => Record<string, unknown>,
) {
  const path = `/accounts/${account.id}/access/apps/${appId}`;
  const {
    id: _id,
    uid: _uid,
    aud,
    created_at: _created,
    updated_at: _updated,
    policies = [],
    ...app
  } = await call<FullApp>('Read the Access application', path);
  const kept = policies.map(({ created_at: _created, updated_at: _updated, reusable, ...policy }) =>
    reusable ? { id: policy.id, precedence: policy.precedence } : policy,
  );
  const changed = await call<FullApp>(what, path, {
    method: 'PUT',
    json: { ...app, policies: kept, ...changes(app) },
  });
  if (changed.aud !== aud || changed.policies?.length !== policies.length)
    throw new Error(
      'Cloudflare did not keep the sign-in rules as they were. Check the Access application in Cloudflare.',
    );
}
