import type { Env } from './env.ts';
import { monzoStore } from './monzo/routes.ts';

// The data is stored under the ID that Access gives the owner, which only the owner's sign-in contains. Another
// instance of the same store remembers that ID, so everyone else can be shown the same data.

/** Access IDs contain no spaces, so this is never someone's own store. */
const directoryName = 'owner directory';
const address = 'https://monzo.internal/owner';
/** The owner's ID can change, such as when the Access user is deleted and made again. */
const maxAge = 60_000;

let recorded: string | undefined;
let found: { owner: string; until: number } | undefined;

/** Remembers the owner for everyone else. Call it only for a request verified as the owner's. */
export async function recordOwner(env: Env, owner: string) {
  if (recorded === owner) return;
  // Set first, so the many requests of one page load write once.
  recorded = owner;
  try {
    const response = await monzoStore(env, directoryName).fetch(address, {
      method: 'POST',
      body: JSON.stringify({ owner }),
    });
    if (!response.ok) throw new Error('Owner not recorded');
  } catch (error) {
    // The owner does not need this, so their request carries on.
    recorded = undefined;
    console.error('owner_record_failed', error instanceof Error ? error.name : typeof error);
  }
}

/** The owner's ID, or null when they have not opened the dashboard yet. */
export async function findOwner(env: Env): Promise<string | null> {
  if (found && found.until > Date.now()) return found.owner;
  const response = await monzoStore(env, directoryName).fetch(address);
  if (!response.ok) throw new Error('Owner unavailable');
  const { owner } = await response.json<{ owner: string | null }>();
  found = owner ? { owner, until: Date.now() + maxAge } : undefined;
  return owner;
}
