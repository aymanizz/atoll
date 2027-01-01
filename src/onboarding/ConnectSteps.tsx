import { Check, Timer } from 'lucide-react';
import { connectingLabel, connectionFailed, describeLeftOut, useConnect } from '@/components/MonzoConnection';
import Caution from '@/components/Caution';
import Panel from '@/components/Panel';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { MonzoAccountStatus, MonzoSnapshot } from '../../shared/snapshot.ts';
import StepFrame from './StepFrame.tsx';

export function Welcome({ onNext }: { onNext: () => void }) {
  return (
    <StepFrame
      title="Welcome to your dashboard"
      intro="It runs in your own Cloudflare account, and only you can sign in. Connect Monzo to see where your money goes."
      onNext={onNext}
      nextLabel="Start"
    >
      <Panel title="Before you start">
        <ul className="list-disc space-y-2 pl-5 marker:text-muted-foreground">
          <li>Have your phone nearby, with the Monzo app signed in.</li>
          <li>Be able to open your Monzo account’s email inbox on this device.</li>
          <li>Allow about ten minutes. You can stop and carry on later, on any device.</li>
        </ul>
        <p className="mt-4 text-muted-foreground">
          The dashboard reads your transactions, balances and pots. It never moves money.
        </p>
      </Panel>
    </StepFrame>
  );
}

/** A caution, because missing the short window leaves older history out. */
function ApprovalPanel({ waiting = false }: { waiting?: boolean }) {
  return (
    <Caution icon={Timer} title="Approve within five minutes">
      <p className="font-medium">
        Monzo shares your full history only for the first five minutes. After that it shares the last 90 days.{' '}
        {!waiting && 'Start when you can finish without a break.'}
      </p>
      <p className="mt-3">
        Don’t worry if you run out of time. You can reconnect whenever you like, and the import carries on from where it
        stopped.
      </p>
    </Caution>
  );
}

export function ConnectStep({ canEditClient, onBack }: { canEditClient: boolean; onBack: () => void }) {
  const { connect, connecting, problem } = useConnect();
  return (
    <StepFrame
      title="Connect Monzo"
      intro="You sign in on Monzo’s own site, then approve the connection in the Monzo app."
      onBack={onBack}
      onNext={connect}
      nextLabel={connecting ? connectingLabel : 'Connect Monzo'}
      nextDisabled={connecting}
      notice={problem}
    >
      {connectionFailed && (
        <Alert variant="destructive">
          <AlertDescription>
            <p>
              The connection was not completed. This happens if you refuse it, take more than ten minutes, or open
              Monzo’s email in a different browser.
            </p>
            {canEditClient && (
              <p>
                If it keeps failing, go back and enter the client ID and secret again. On Monzo’s site, check that
                Redirect URLs in the client’s details is exactly {window.location.origin}/api/monzo/callback.
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}
      <ApprovalPanel />
      <Panel title="What happens next">
        <ol className="list-decimal space-y-3 pl-5 marker:text-muted-foreground">
          <li>Enter your Monzo email address on Monzo’s page.</li>
          <li>Open the email from Monzo in this same browser. Its link brings you back here.</li>
          <li>Open the Monzo app and approve the connection.</li>
        </ol>
      </Panel>
    </StepFrame>
  );
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'Europe/London' });

function accountProgress({ status, complete, coverage }: MonzoAccountStatus) {
  if (status === 'unavailable') return 'Monzo did not share its transactions';
  if (complete) return 'Full history';
  return coverage.length > 0 ? `Back to ${longDate(coverage[0][0])}` : 'Waiting to start';
}

/** What the import is doing, in a heading and a sentence. */
function describeImport({ sync, transactions }: MonzoSnapshot, anyAccounts: boolean): [title: string, intro: string] {
  if (sync.issue === 'sync_retry')
    return [
      'Monzo is not answering',
      'The import tries again by itself, waiting longer each time. Everything read so far is kept.',
    ];
  if (sync.status === 'syncing')
    return [
      'Importing your transactions',
      'This takes a few minutes. You can continue while it runs in the background, or close the page. The dashboard tells you if Monzo needs your approval again.',
    ];
  if (!anyAccounts) return ['No accounts to import', 'Monzo did not share any open accounts for this login.'];
  const count = transactions.length;
  if (count === 0) return ['Monzo is connected', 'There are no transactions yet. New ones are added every day.'];
  return [
    'Your transactions are here',
    `${count.toLocaleString('en-GB')} ${count === 1 ? 'transaction' : 'transactions'} imported. New ones are added every day.`,
  ];
}

/** Follows the approval and the first import, which the app checks every few seconds. */
export function ImportStep({ snapshot, onNext }: { snapshot: MonzoSnapshot; onNext: () => void }) {
  const { connect, connecting, problem } = useConnect();
  const { status, issue } = snapshot.sync;

  if (status === 'awaiting_approval' && issue !== 'sync_retry') {
    return (
      <StepFrame
        title="Approve it in the Monzo app"
        intro="Open Monzo on your phone and allow access to your data. This page moves on by itself."
        notice={problem}
      >
        <ApprovalPanel waiting />
        <Panel title="No request in the app?">
          <p>Close the Monzo app and open it again. If the request still does not appear, connect again.</p>
          <Button type="button" variant="outline" className="mt-4 self-start" disabled={connecting} onClick={connect}>
            {connecting ? connectingLabel : 'Connect again'}
          </Button>
        </Panel>
      </StepFrame>
    );
  }

  if (status === 'reconnect') {
    return (
      <StepFrame
        title="Monzo needs your approval again"
        intro="The request was not approved in time, or the connection has ended. Connect again, then approve it in the Monzo app."
        onNext={connect}
        nextLabel={connecting ? connectingLabel : 'Connect again'}
        nextDisabled={connecting}
        notice={problem}
      >
        <ApprovalPanel />
      </StepFrame>
    );
  }

  const accounts = snapshot.accounts.filter(account => account.available);
  const finished = status === 'ready' || status === 'stale';
  const partial = finished && accounts.some(account => account.cutShort);
  const [title, intro] = describeImport(snapshot, accounts.length > 0);
  const leftOut = describeLeftOut(snapshot);
  const importing = status === 'syncing';
  const canGoOn = finished || importing || (issue === 'sync_retry' && snapshot.transactions.length > 0);

  return (
    <StepFrame
      title={title}
      intro={intro}
      onNext={canGoOn ? onNext : undefined}
      nextLabel={importing ? 'Continue while it imports' : undefined}
      notice={problem}
    >
      {accounts.length > 0 && (
        <Panel title="Accounts">
          <ul className="-my-2.5 divide-y divide-border">
            {accounts.map(account => (
              <li key={account.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="font-medium">{account.label}</span>
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  {account.complete && <Check aria-hidden="true" className="size-4 text-positive" />}
                  {accountProgress(account)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {leftOut.map(line => (
        <p key={line} className="text-muted-foreground">
          {line}
        </p>
      ))}
      {(partial || (finished && accounts.length === 0)) && (
        <Panel title={partial ? 'Some older history is missing' : 'Expected to see one?'}>
          <p>
            {partial
              ? 'Monzo stopped sharing it before the import finished. Carry on with what is here, or connect again and approve quickly. The import continues from where it stopped.'
              : 'Check that you signed in to Monzo with the right email address, then connect again.'}
          </p>
          <Button type="button" variant="outline" className="mt-4 self-start" disabled={connecting} onClick={connect}>
            {connecting ? connectingLabel : 'Connect again'}
          </Button>
        </Panel>
      )}
    </StepFrame>
  );
}
