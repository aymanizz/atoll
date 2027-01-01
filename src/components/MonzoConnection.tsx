import { useState } from 'react';
import Panel from '@/components/Panel';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatTime } from '../format.ts';
import { useStoredPreference } from '../stored-preference.ts';
import ClientForm from '../onboarding/ClientForm.tsx';
import type { MonzoAccountStatus, MonzoSnapshot, Snapshot, SyncPhase } from '../../shared/snapshot.ts';

/** A quick sync rereads only the last few days. */
type MonzoAction = 'connect' | 'sync' | 'sync?quick' | 'disconnect' | 'forget-client';

export async function monzoAction(action: MonzoAction) {
  const response = await fetch(`/api/monzo/${action}`, {
    method: 'POST',
    cache: 'no-store',
    redirect: 'manual',
  });
  if (!response.ok) throw new Error('Monzo action failed');
  return response;
}

export const connectingLabel = 'Opening Monzo…';

/** Starts the sign-in at Monzo, which leaves this page. */
export function useConnect() {
  const [connecting, setConnecting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function connect() {
    setConnecting(true);
    setFailed(false);
    try {
      const { authorizationURL } = await (await monzoAction('connect')).json();
      window.location.assign(authorizationURL);
    } catch {
      setConnecting(false);
      setFailed(true);
    }
  }

  return { connect, connecting, problem: failed && 'Could not start the connection. Try again in a moment.' };
}

/** Reads one transaction from Monzo again, and says whether anything about it changed. */
export async function refetchTransaction(id: string): Promise<boolean> {
  const response = await fetch('/api/monzo/refetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    cache: 'no-store',
    redirect: 'manual',
  });
  if (!response.ok) throw new Error('Refetch failed');
  return (await response.json()).changed;
}

const messages: Record<SyncPhase, string> = {
  disconnected: 'Connect Monzo to import your accounts.',
  awaiting_approval: 'Approve access in the Monzo app. The first import starts automatically.',
  syncing: 'Syncing Monzo transactions…',
  reconnect: 'Monzo needs your approval again. Your last imported transactions are still available.',
  stale: 'Some Monzo data could not be refreshed. The last imported transactions are still available.',
  ready: 'Monzo is connected.',
};

const labels: Record<SyncPhase, string> = {
  disconnected: 'Not connected',
  awaiting_approval: 'Waiting for approval',
  syncing: 'Syncing…',
  reconnect: 'Approval needed',
  stale: 'Partly out of date',
  ready: 'Monzo connected',
};

function hasPartialHistory({ accounts }: MonzoSnapshot) {
  return accounts.some(account => account.cutShort);
}

/** A few words on the connection. */
function connectionLabel(snapshot: MonzoSnapshot) {
  const { status, issue } = snapshot.sync;
  if (issue === 'sync_retry') return 'Sync will retry';
  return status === 'ready' && hasPartialHistory(snapshot) ? 'Partial history' : labels[status];
}

function coverageText(account: MonzoAccountStatus) {
  if (!account.available || account.status === 'unavailable') return 'Unavailable';
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', {
      dateStyle: 'medium',
      timeZone: 'Europe/London',
    });
  const lastSync = account.lastSync ? `Synced ${date(account.lastSync)}` : 'First sync pending';
  if (account.complete) return `${lastSync} · Full history`;
  if (!account.coverage.length) return lastSync;
  const ranges = account.coverage.map(([start, end]) => `${date(start)} to ${date(end)}`).join(', ');
  return `${lastSync} · Imported ${ranges}`;
}

/** Open accounts that Monzo does not let the app read. */
export function describeLeftOut({ accountsLeftOut }: MonzoSnapshot) {
  return accountsLeftOut?.length ? [`Not imported: ${accountsLeftOut.join(', ')}.`] : [];
}

/** Nothing has a time until the first import finishes, even when some transactions are already in. */
const isFirstImport = ({ sync, fetchedAt }: MonzoSnapshot) => sync.status === 'syncing' && fetchedAt === null;

/** Monzo sends the user back with this when the connection was not completed. Read once, as opening a page drops it. */
export const connectionFailed = new URL(window.location.href).searchParams.get('monzo') === 'failed';
const failedMessage = 'The Monzo connection could not be completed. Try connecting again.';

function describeConnection(snapshot: MonzoSnapshot) {
  const { sync } = snapshot;
  if (sync.issue === 'sync_retry') return 'Monzo sync will retry automatically. Showing transactions imported so far.';
  if (sync.issue === 'accounts_unavailable')
    return 'Monzo did not return all of your accounts. If you have closed one, reconnect to carry on without it.';
  if (isFirstImport(snapshot)) return 'Your transactions are still importing. The rest appear here when it finishes.';
  return messages[sync.status];
}

/** Appears on every page while the connection needs attention. */
export function ConnectionNotice({
  snapshot,
  onOpenSettings,
  onOpenSetup,
}: {
  snapshot: MonzoSnapshot;
  onOpenSettings: () => void;
  onOpenSetup: () => void;
}) {
  const failed = connectionFailed && snapshot.sync.status !== 'ready';
  const working = snapshot.sync.status === 'ready' || snapshot.sync.status === 'syncing';
  const disconnected = snapshot.sync.status === 'disconnected';
  if (working && !failed && !isFirstImport(snapshot)) return <MissingHistoryNotice snapshot={snapshot} />;
  return (
    <Alert className="mb-5" role="group" aria-label="Monzo connection">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <p role="status">{failed ? failedMessage : describeConnection(snapshot)}</p>
        <Button type="button" size="sm" variant="outline" onClick={disconnected ? onOpenSetup : onOpenSettings}>
          {disconnected ? 'Set up Monzo' : 'Connection settings'}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Appears until Monzo is connected again, or until the reader decides to do without the older history. */
function MissingHistoryNotice({ snapshot }: { snapshot: MonzoSnapshot }) {
  const { connect, connecting, problem } = useConnect();
  // Asked again if another attempt also stops early, because it stops somewhere else.
  const missing = snapshot.accounts
    .filter(account => account.cutShort)
    .map(({ id, coverage }) => `${id} ${coverage[0][0]}`)
    .join();
  const [hidden, hide] = useStoredPreference('atoll-missing-history', [missing], '');
  if (!missing || hidden === missing) return null;
  return (
    <Alert className="mb-5" role="group" aria-label="Missing history">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <p className="font-medium text-foreground">Some older transactions are missing</p>
          <p>
            Monzo stopped sharing them before the import finished. Reconnect to carry on from where it stopped, and
            approve it in the Monzo app straight away.
          </p>
          {problem && <p role="status">{problem}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={connecting} onClick={connect}>
            {connecting ? connectingLabel : 'Reconnect Monzo'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => hide(missing)}>
            Not now
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

/** Where the data comes from, when it was updated and the controls for both. */
export default function MonzoConnection({
  snapshot,
  refreshing,
  onRefresh,
  onChange,
  onOpenSetup,
}: {
  snapshot: Snapshot;
  refreshing: boolean;
  onRefresh: () => void;
  onChange: () => Promise<void>;
  /** Opens the guided setup, for when the connection needs something first. */
  onOpenSetup: () => void;
}) {
  return (
    <Panel
      title="Monzo connection"
      action={
        <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </Button>
      }
    >
      <p className="font-medium">{snapshot.source === 'monzo' ? connectionLabel(snapshot) : 'Demo data'}</p>
      {snapshot.fetchedAt && (
        <p aria-live="polite" className="text-muted-foreground">
          Updated {formatTime(snapshot.fetchedAt)}
        </p>
      )}
      {snapshot.source === 'monzo' && (
        <ConnectionControls snapshot={snapshot} onChange={onChange} onOpenSetup={onOpenSetup} />
      )}
    </Panel>
  );
}

function ConnectionControls({
  snapshot,
  onChange,
  onOpenSetup,
}: {
  snapshot: MonzoSnapshot;
  onChange: () => Promise<void>;
  onOpenSetup: () => void;
}) {
  const [notice, setNotice] = useState(connectionFailed ? failedMessage : null);
  const [pending, setPending] = useState(false);
  const { status } = snapshot.sync;
  const active = status !== 'disconnected';
  const { client, tokenKey } = snapshot.setup;
  const needsSetup = !client || !tokenKey;
  const canConnect = !active || status === 'reconnect' || status === 'ready' || status === 'stale';

  async function update(action: MonzoAction) {
    if (
      action === 'disconnect' &&
      !window.confirm(
        'Disconnect Monzo and remove its imported transactions from this dashboard? Your settings are kept.',
      )
    )
      return;
    if (action === 'forget-client' && !window.confirm('Remove the saved Monzo client ID and secret?')) return;
    setPending(true);
    setNotice(null);
    try {
      const response = await monzoAction(action);
      if (action === 'connect') {
        const { authorizationURL } = await response.json();
        window.location.assign(authorizationURL);
      } else {
        const { revoked } = await response.json();
        if (action === 'disconnect' && !revoked)
          setNotice('Local Monzo data was removed. You can revoke the connection in the Monzo app.');
        await onChange();
      }
    } catch {
      setNotice('Could not update the Monzo connection. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {(notice !== null || status !== 'ready') && (
        <p role="status" className="mt-2">
          {notice ?? describeConnection(snapshot)}
        </p>
      )}
      {active && (
        <ul className="mt-3 space-y-1 text-muted-foreground">
          {snapshot.accounts.map(account => (
            <li key={account.id}>
              <strong className="font-medium text-foreground">{account.label}</strong> {coverageText(account)}
            </li>
          ))}
          {snapshot.liveUpdates.on && (
            <li>
              <strong className="font-medium text-foreground">Live updates</strong>{' '}
              {snapshot.liveUpdates.last
                ? `Last change from Monzo ${formatTime(snapshot.liveUpdates.last)}`
                : 'On · No changes from Monzo yet'}
            </li>
          )}
          {describeLeftOut(snapshot).map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {canConnect && !needsSetup && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => update('connect')}>
            {active ? 'Reconnect Monzo' : 'Connect Monzo'}
          </Button>
        )}
        {needsSetup && (
          <Button type="button" size="sm" onClick={onOpenSetup}>
            Set up Monzo
          </Button>
        )}
        {active && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => update('disconnect')}>
            Disconnect Monzo
          </Button>
        )}
      </div>
      {client === 'saved' && tokenKey && (
        <SavedClient
          connected={active}
          pending={pending}
          onReplaced={onChange}
          onRemove={() => update('forget-client')}
        />
      )}
    </>
  );
}

/** Replaces or removes the client entered in the dashboard. Neither shows what is saved. */
function SavedClient({
  connected,
  pending,
  onReplaced,
  onRemove,
}: {
  connected: boolean;
  pending: boolean;
  onReplaced: () => Promise<void>;
  onRemove: () => void;
}) {
  const [replacing, setReplacing] = useState(false);
  return (
    <div className="mt-5 border-t border-border pt-4">
      <h3 className="font-medium">Monzo client</h3>
      <p className="mt-1 mb-3 text-muted-foreground">
        {connected
          ? 'Your client ID and secret are saved. A different client needs a new approval in the Monzo app. Disconnect Monzo to remove them.'
          : 'Your client ID and secret are saved.'}
      </p>
      {replacing ? (
        <ClientForm
          submitLabel="Replace client"
          onSaved={async () => {
            await onReplaced();
            setReplacing(false);
          }}
          onCancel={() => setReplacing(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)}>
            Replace client
          </Button>
          {!connected && (
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onRemove}>
              Remove client
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
