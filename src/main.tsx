import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { monzoAction } from '@/components/MonzoConnection';
import StartScreen from '@/components/StartScreen';
import { shouldSync } from './auto-sync.ts';
import Dashboard from './Dashboard.tsx';
import type { MonzoStatus, Snapshot } from '../shared/snapshot.ts';
import './styles.css';

async function readStatus(signal?: AbortSignal): Promise<MonzoStatus> {
  const response = await fetch('/api/monzo/status', { cache: 'no-store', redirect: 'manual', signal });
  if (!response.ok) throw new Error('Monzo status unavailable');
  return response.json();
}

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; reauth?: boolean } | null>(null);
  const pending = useRef<AbortController>(null);
  const lastSyncAttempt = useRef(0);

  const readSnapshot = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/transactions', {
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
        setError({ message: 'Your session expired. Reload to sign in again.', reauth: true });
        setSnapshot(null);
        return;
      }
      if (!response.ok) throw new Error();
      setSnapshot(await response.json());
    } catch {
      if (!controller.signal.aborted) {
        setError({ message: 'Could not load transactions. Try refreshing.' });
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    readSnapshot();
    return () => pending.current?.abort();
  }, [readSnapshot]);

  const syncStatus = snapshot?.sync?.status;
  useEffect(() => {
    if (snapshot?.source !== 'monzo') return;
    const { status, issue } = snapshot.sync;
    if (status !== 'syncing' && status !== 'awaiting_approval') return;

    // Poll progress only. Transactions are reloaded when the sync changes state.
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const progress = await readStatus(controller.signal);
          if (progress.sync.status === status && progress.sync.issue === issue)
            setSnapshot({ ...snapshot, ...progress });
          else await readSnapshot();
        } catch {
          // A full read reports expired sessions and connection errors.
          if (!controller.signal.aborted) await readSnapshot();
        }
      },
      status === 'syncing' ? 2000 : 5000,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [snapshot, readSnapshot]);

  // Opening the dashboard, or coming back to it, brings old data up to date.
  useEffect(() => {
    async function syncOldData() {
      if (document.visibilityState !== 'visible' || !shouldSync(snapshot, lastSyncAttempt.current, Date.now())) return;
      lastSyncAttempt.current = Date.now();
      try {
        await monzoAction('sync?quick');
        const progress = await readStatus();
        setSnapshot(current => (current?.source === 'monzo' ? { ...current, ...progress } : current));
      } catch {
        // Nobody asked for this sync, so the page stays as it is. The Refresh button reports problems.
      }
    }
    syncOldData();
    document.addEventListener('visibilitychange', syncOldData);
    return () => document.removeEventListener('visibilitychange', syncOldData);
  }, [snapshot]);

  async function refresh() {
    if (syncStatus === 'ready' || syncStatus === 'stale') {
      lastSyncAttempt.current = Date.now();
      try {
        await monzoAction('sync');
      } catch {
        setError({ message: 'Could not start Monzo sync. Try refreshing again.' });
        return;
      }
    }
    await readSnapshot();
  }

  const failure = error && (
    <Alert
      variant="destructive"
      className={snapshot ? 'load-state' : 'flex flex-wrap items-center justify-between gap-4'}
    >
      <AlertDescription>{error.message}</AlertDescription>
      <Button type="button" variant="outline" onClick={error.reauth ? () => window.location.reload() : refresh}>
        {error.reauth ? 'Reload and sign in' : 'Try again'}
      </Button>
    </Alert>
  );

  if (!snapshot) return <StartScreen>{failure}</StartScreen>;
  return (
    <>
      {failure}
      <Dashboard
        snapshot={snapshot}
        refreshing={loading || syncStatus === 'syncing'}
        onRefresh={refresh}
        onConnectionChange={readSnapshot}
      />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
