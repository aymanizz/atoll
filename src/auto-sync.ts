import type { Snapshot } from '../shared/snapshot.ts';

/** How old the data can be before opening the dashboard syncs it. */
const maxAge = 5 * 60_000;

/** Whether to sync without being asked. Attempts count too, because a sync that fails leaves the data as old as it was. */
export function shouldSync(snapshot: Snapshot | null, lastAttempt: number, now: number) {
  if (snapshot?.source !== 'monzo') return false;
  const { status } = snapshot.sync;
  const updated = snapshot.fetchedAt ? Date.parse(snapshot.fetchedAt) : 0;
  return (status === 'ready' || status === 'stale') && now - Math.max(updated, lastAttempt) > maxAge;
}
