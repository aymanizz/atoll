import { isNewer, parseRelease, type Release } from '../shared/release.ts';
import type { ReleaseCheck } from '../shared/snapshot.ts';

const day = 86_400_000;

/** The last check made in this browser. */
export interface SavedCheck extends ReleaseCheck {
  checkedAt: number;
  /** The version that asked. Once this copy is updated, it asks again. */
  version: string;
}

export type Update =
  | { state: 'unknown' }
  | { state: 'current'; updateUrl: string; checkedAt: number }
  | { state: 'available'; latest: Release; updateUrl: string };

/** A check that someone asked for, on top of the daily one. */
export interface ManualCheck {
  state: 'ready' | 'checking' | 'failed' | 'not-set-up';
  start: () => void;
}

/** What to say when a check that someone asked for has no release to compare. Null when it has one. */
export function manualProblem({ latest, updateUrl }: ReleaseCheck): 'failed' | 'not-set-up' | null {
  if (!updateUrl) return 'not-set-up';
  return latest ? null : 'failed';
}

/** Reads an answer from the Worker or from storage. The address is used in a link, so only https is kept. */
export function parseCheck(value: unknown): ReleaseCheck {
  const { latest, updateUrl } = (value ?? {}) as Partial<Record<keyof ReleaseCheck, unknown>>;
  return {
    latest: parseRelease(latest),
    updateUrl: typeof updateUrl === 'string' && updateUrl.startsWith('https://') ? updateUrl : null,
  };
}

/** The last check, or null when it is missing, damaged or was made by another version. */
export function readSavedCheck(text: string | null, { version }: Release): SavedCheck | null {
  try {
    const saved = JSON.parse(text ?? 'null');
    if (typeof saved?.checkedAt !== 'number' || saved.version !== version) return null;
    return { ...parseCheck(saved), checkedAt: saved.checkedAt, version };
  } catch {
    return null;
  }
}

/** Once a day is enough. A time in the future means that the clock was wrong. */
export const isCheckDue = (saved: SavedCheck | null, now: number) =>
  !saved || saved.checkedAt > now || now - saved.checkedAt >= day;

export function findUpdate(
  current: Release,
  check: Pick<SavedCheck, 'latest' | 'updateUrl' | 'checkedAt'> | null,
): Update {
  if (!check?.latest || !check.updateUrl) return { state: 'unknown' };
  // The installer can also be behind, when this copy was deployed from newer code.
  if (!isNewer(check.latest, current))
    return { state: 'current', updateUrl: check.updateUrl, checkedAt: check.checkedAt };
  return { state: 'available', latest: check.latest, updateUrl: check.updateUrl };
}
