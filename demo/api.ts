import { applyChanges, isSettingsChange, type SavedSettings } from '../shared/settings.ts';
import type { DemoSnapshot } from '../shared/snapshot.ts';
import { demoTransactions } from '../worker/demo.ts';
import { startingSettings } from './food-page.ts';

export const settingsKey = 'atoll-demo-settings';

/** The parts of localStorage that the demo uses. */
export type DemoStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Used when the browser's storage is unavailable, or its contents cannot be read. */
let settings = startingSettings;

function readSettings(storage: DemoStorage): SavedSettings {
  try {
    const saved: Partial<SavedSettings> | null = JSON.parse(storage.getItem(settingsKey) ?? 'null');
    if (typeof saved?.revision !== 'number' || !saved.settings) return settings;
    // Also adds sections that the saved settings lack.
    return { revision: saved.revision, settings: applyChanges(saved.settings, []) };
  } catch {
    return settings;
  }
}

function saveSettings(storage: DemoStorage, body: unknown): Response {
  let changes: unknown;
  try {
    changes = JSON.parse(String(body));
  } catch {
    changes = null;
  }
  if (!Array.isArray(changes) || !changes.every(isSettingsChange)) return new Response(null, { status: 400 });
  const before = readSettings(storage);
  settings = { revision: before.revision + 1, settings: applyChanges(before.settings, changes) };
  try {
    storage.setItem(settingsKey, JSON.stringify(settings));
  } catch {
    // The choices last until the page is reloaded.
  }
  return Response.json(settings);
}

/** Answers what the dashboard asks of the Worker, with made-up transactions and settings kept in this browser. */
export function answer(
  pathname: string,
  { method = 'GET', body }: Pick<RequestInit, 'method' | 'body'>,
  storage: DemoStorage,
  siteUrl?: string,
) {
  if (pathname === '/api/transactions' && method === 'GET') {
    const settings = readSettings(storage);
    return Response.json({ ...demoTransactions(), settings, siteUrl } satisfies DemoSnapshot);
  }
  if (pathname === '/api/settings' && method === 'POST') return saveSettings(storage, body);
  return new Response(null, { status: 404 });
}
