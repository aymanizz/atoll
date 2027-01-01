import { useEffect, useState } from 'react';
import type { ReleaseCheck } from '../shared/snapshot.ts';
import {
  findUpdate,
  isCheckDue,
  manualProblem,
  parseCheck,
  readSavedCheck,
  type ManualCheck,
  type SavedCheck,
} from './update-check.ts';

const storageKey = 'atoll-release';

function loadCheck() {
  try {
    return readSavedCheck(localStorage.getItem(storageKey), atollRelease);
  } catch {
    return null;
  }
}

function storeCheck(answer: ReleaseCheck): SavedCheck {
  const next = { ...answer, checkedAt: Date.now(), version: atollRelease.version };
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // It asks again on the next visit.
  }
  return next;
}

/** A fresh answer skips the copy that the Worker keeps for an hour. */
async function askWorker(fresh = false): Promise<ReleaseCheck> {
  const response = await fetch(`/api/release${fresh ? '?fresh' : ''}`, { cache: 'no-store', redirect: 'manual' });
  if (!response.ok) throw new Error('Release unavailable');
  return parseCheck(await response.json());
}

/** Looks for a newer copy of the dashboard, at most once a day in each browser, and whenever someone asks. */
export function useUpdateCheck(enabled: boolean) {
  const [check, setCheck] = useState<SavedCheck | null>(() => (enabled ? loadCheck() : null));
  const [state, setState] = useState<ManualCheck['state']>('ready');

  useEffect(() => {
    if (!enabled) return;
    const saved = loadCheck();
    if (!isCheckDue(saved, Date.now())) return;
    const store = (answer: ReleaseCheck) => setCheck(storeCheck(answer));
    // Nobody asked for this, so a failure only keeps what was known and waits for another day.
    askWorker().then(store, () => store(saved ?? { latest: null, updateUrl: null }));
  }, [enabled]);

  async function start() {
    setState('checking');
    try {
      const answer = await askWorker(true);
      const problem = manualProblem(answer);
      // What was known before is still the best answer when this one has none.
      if (!problem) setCheck(storeCheck(answer));
      setState(problem ?? 'ready');
    } catch {
      setState('failed');
    }
  }

  const manualCheck: ManualCheck | null = enabled ? { state, start } : null;
  return { update: findUpdate(atollRelease, check), manualCheck };
}
